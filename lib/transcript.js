import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { parseJsonText } from './format.js';

const FULL_PARSE_MAX = 1_500_000;
const TAIL_BYTES = 512 * 1024;
const MAX_READ = 768 * 1024;
const MAX_LINE = 1_000_000;
const NON_RESULT = new Set([
  'USER_INPUT',
  'PLANNER_RESPONSE',
  'CONVERSATION_HISTORY',
  'CHECKPOINT',
  'SYSTEM_MESSAGE',
]);

const TOOL_STILL_RUNNING = new Set([
  'RUNNING', 'IN_PROGRESS', 'ACTIVE', 'PENDING', 'QUEUED', 'WAITING',
  'PAUSED', 'BLOCKED',
]);
const TOOL_DONE = new Set([
  'DONE', 'COMPLETED', 'COMPLETE', 'SUCCESS', 'SUCCEEDED', 'FINISHED',
]);
const TOOL_FAILED = new Set([
  'ERROR', 'FAILED', 'FAILURE', 'TIMEOUT', 'TIMED_OUT',
  'CANCELLED', 'CANCELED', 'ABORTED', 'STOPPED',
]);

// Statuses arrive in agy's spelling (`DONE`, `IN_PROGRESS`), but the
// separator and case are not the meaning: `in-progress` used to miss
// the running set and settle the tool as done. Normalize both away,
// and treat a status in none of the sets as unknown rather than as
// success -- an intermediate state this build has never seen
// (`WAITING_FOR_CONFIRMATION`, a paused step, a result record with no
// status at all) must not consume the FIFO pairing, or the real
// result that follows settles the next tool instead and every chip
// after it is off by one.
function normalizeStatus(value) {
  return typeof value === 'string'
    ? value.trim().toUpperCase().replace(/[\s-]+/g, '_')
    : '';
}

function isStillRunning(status) {
  return TOOL_STILL_RUNNING.has(status)
    || status.startsWith('AWAITING_')
    || status.startsWith('WAITING_');
}

const CHECK = /^[ \t]*(?:[-*]|\d+[.)])[ \t]+\[([ xX/~!-])\][ \t]+(.+?)\s*$/gm;

export function emptyTranscript() {
  return { tools: [], todos: { items: [] }, task: { name: '', status: '' }, startedAt: '' };
}

export function parseChecklist(text) {
  if (typeof text !== 'string' || !text.includes('[')) return [];
  const items = [];
  const re = new RegExp(CHECK.source, 'gm');
  let match = re.exec(text);
  while (match) {
    const mark = match[1];
    let status = 'pending';
    if (mark === 'x' || mark === 'X') status = 'done';
    else if (mark === '/' || mark === '~' || mark === '-' || mark === '!') status = 'active';
    const title = match[2].trim().slice(0, 80);
    if (title) items.push({ status, title });
    if (items.length >= 40) break;
    match = re.exec(text);
  }
  return items;
}

function normTitle(title) {
  return title.toLowerCase().replace(/\s+/g, ' ').trim();
}

function mergeItem(items, item) {
  const key = normTitle(item.title);
  const index = items.findIndex((entry) => normTitle(entry.title) === key);
  if (index >= 0) {
    items[index] = { status: item.status, title: item.title };
    return;
  }
  if (items.length < 40) items.push({ status: item.status, title: item.title });
}

function applyPairs(items, oldItems, newItems) {
  if (!newItems.length) return;
  if (!items.length) {
    items.push(...newItems.slice(0, 40));
    return;
  }
  if (oldItems.length && oldItems.length === newItems.length) {
    for (let i = 0; i < newItems.length; i += 1) {
      const key = normTitle(oldItems[i].title);
      const index = items.findIndex((entry) => normTitle(entry.title) === key);
      if (index >= 0) items[index] = { ...newItems[i] };
      else mergeItem(items, newItems[i]);
    }
    return;
  }
  for (const item of newItems) mergeItem(items, item);
}

function asText(value) {
  return typeof value === 'string' ? value : '';
}

function artifactType(args) {
  let meta = args.ArtifactMetadata ?? args.artifactMetadata ?? args.artifact_metadata;
  if (typeof meta === 'string') {
    try {
      meta = parseJsonText(meta);
    } catch {
      return '';
    }
  }
  if (!meta || typeof meta !== 'object') return '';
  const value = meta.ArtifactType ?? meta.artifactType ?? meta.artifact_type ?? meta.type;
  return typeof value === 'string' ? value.toLowerCase() : '';
}

function isTaskPath(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const base = value.replace(/\\/g, '/').split('/').pop();
  return base === 'task.md' || base === 'tasks.md';
}

function isTaskArgs(args) {
  const target = args.TargetFile ?? args.Path ?? args.target_file ?? args.file_path ?? args.path;
  return isTaskPath(target) || artifactType(args) === 'task';
}

function chunkTexts(chunk) {
  if (typeof chunk === 'string') return { oldText: '', newText: chunk };
  if (!chunk || typeof chunk !== 'object') return { oldText: '', newText: '' };
  return {
    oldText: asText(chunk.TargetContent ?? chunk.target_content),
    newText: asText(chunk.ReplacementContent ?? chunk.replacement_content ?? chunk.CodeContent),
  };
}

function absorbFileEdit(state, name, args) {
  if (!args || typeof args !== 'object' || !isTaskArgs(args)) return;
  if (name === 'write_to_file' || name === 'write_file') {
    const content = asText(args.CodeContent ?? args.Content ?? args.code_content ?? args.contents ?? args.Contents);
    state.todos.items = parseChecklist(content).slice(0, 40);
    return;
  }
  const items = state.todos.items;
  applyPairs(
    items,
    parseChecklist(asText(args.TargetContent)),
    parseChecklist(asText(args.ReplacementContent)),
  );
  const chunks = args.ReplacementChunks ?? args.replacement_chunks;
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      const texts = chunkTexts(chunk);
      applyPairs(items, parseChecklist(texts.oldText), parseChecklist(texts.newText));
    }
  }
  if (items.length > 40) items.length = 40;
}

const HIDDEN_TOOLS = new Set(['task_boundary', 'update_steps', 'manage_task', 'manage_subagents']);

export function visibleTools(tools) {
  return (tools || []).filter((tool) => tool && !HIDDEN_TOOLS.has(String(tool.name || '').toLowerCase()));
}

function decodeJsonString(value) {
  if (typeof value !== 'string' || value.length > 100000) return value;
  try {
    return parseJsonText(value);
  } catch {
    return value;
  }
}

function decodeArgs(args) {
  let source = args;
  if (typeof source === 'string') source = decodeJsonString(source);
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
  const decoded = {};
  for (const [key, value] of Object.entries(source)) decoded[key] = decodeJsonString(value);
  return decoded;
}

function absorbUpdateSteps(state, args) {
  let steps = args.steps;
  if (typeof steps === 'string') steps = decodeJsonString(steps);
  if (!Array.isArray(steps) || !steps.length) return;
  const items = [];
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const title = typeof step.title === 'string' ? step.title.trim().slice(0, 80) : '';
    if (!title) continue;
    const raw = normalizeStatus(step.status);
    let status = 'pending';
    if (TOOL_DONE.has(raw)) status = 'done';
    else if (raw === 'IN_PROGRESS' || raw === 'ACTIVE' || raw === 'RUNNING') status = 'active';
    items.push({ status, title });
    if (items.length >= 40) break;
  }
  if (items.length) state.todos.items = items;
}

function shortPath(value) {
  let text = String(value);
  // A query-looking suffix on the last segment is where signed URLs keep
  // their token (`report.pdf?token=...`); the chip only ever needs the
  // name, so drop it. A plain `?`/`#` in a file name stays.
  const tail = text.slice(Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\')) + 1);
  const queryAt = tail.search(/[?#][^?#]*=/);
  if (queryAt > 0) text = text.slice(0, text.length - tail.length + queryAt);
  const base = text.replace(/\\/g, '/').split('/').filter(Boolean).pop() || text;
  return base.slice(0, 36);
}

function urlTarget(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return shortPath(String(value).split(/[?#]/)[0]);
  }
  if (!url.hostname) return shortPath(url.pathname);
  // The host says where the tool went. A last path segment is shown only
  // when it reads as a file name; an opaque segment is as likely to be a
  // share token as a page name, and the query/fragment (signed-URL
  // credentials live there) never shows at all.
  const segment = url.pathname.split('/').filter(Boolean).pop() || '';
  let name = segment;
  try {
    name = decodeURIComponent(segment);
  } catch {
    /* Keep the raw segment. */
  }
  const stem = name.slice(0, name.lastIndexOf('.'));
  const fileLike = /\.[A-Za-z0-9]{1,10}$/.test(name) && !/^[A-Za-z0-9+_=-]{20,}$/.test(stem);
  const slugLike = /^[a-z][a-z0-9-]{0,23}$/.test(name) && !/^[0-9a-f]{12,}$/.test(name);
  if (fileLike || slugLike) return name.slice(0, 36);
  return url.hostname.slice(0, 36);
}

// The program a command runs, skipping leading `VAR=value` assignments:
// `API_KEY=... npm test` used to put the assignment itself on the chip
// (and in the on-disk cache). Quoted values may contain spaces, so the
// split respects quotes instead of taking the first whitespace token.
function commandTarget(command, depth = 0) {
  const tokens = [];
  let i = 0;
  while (i < command.length && tokens.length < 24) {
    while (i < command.length && /\s/.test(command[i])) i += 1;
    if (i >= command.length) break;
    let token = '';
    let quote = '';
    while (i < command.length) {
      const ch = command[i];
      if (quote) {
        if (ch === quote) quote = '';
        else token += ch;
        i += 1;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        i += 1;
      } else if (ch === '\\' && i + 1 < command.length) {
        token += command[i + 1];
        i += 2;
      } else if (/\s/.test(ch)) {
        break;
      } else {
        token += ch;
        i += 1;
      }
    }
    if (token) tokens.push(token);
  }
  // A wrapper is transparent: the chip names the program it runs, not
  // the wrapper. That used to cover only env/command/exec/nohup/time/
  // sudo, so `timeout 30 npm test` read as `timeout`, `bash -c 'npm
  // test'` as `bash`, and `sudo -h host npm` named the host, because
  // only a few flag arguments were skipped. Each wrapper below knows
  // which of its flags take a separate argument and which positional
  // token is not the command (timeout's duration); a shell's `-c`
  // script is parsed again, so an assignment inside it is stripped by
  // the same rules instead of reaching the chip or the cache.
  const wrappers = new Set([
    'env', 'command', 'exec', 'nohup', 'time', 'sudo', 'doas', 'runuser',
    'setsid', 'timeout', 'nice', 'stdbuf', 'ionice', 'watch', 'xargs',
  ]);
  const flagArgs = {
    env: ['-u', '--unset', '-C', '--chdir', '-a', '--argv0'],
    sudo: ['-u', '-g', '-h', '-p', '-C', '-T', '-D', '-R', '-t', '-r', '-U',
      '--user', '--group', '--host', '--prompt', '--chdir', '--command-timeout',
      '--close-from', '--chroot', '--type', '--role', '--other-user'],
    doas: ['-u', '-C'],
    runuser: ['-u', '--user', '-g', '--group', '-G', '--supp-group', '-s', '--shell'],
    exec: ['-a'],
    time: ['-o', '--output', '-f', '--format'],
    timeout: ['-k', '--kill-after', '-s', '--signal'],
    nice: ['-n', '--adjustment'],
    stdbuf: ['-i', '-o', '-e', '--input', '--output', '--error'],
    ionice: ['-c', '-n', '-p', '-P', '-u', '--class', '--classdata', '--pid', '--pgid', '--uid'],
    watch: ['-n', '--interval'],
    xargs: ['-a', '--arg-file', '-d', '--delimiter', '-E', '--eof', '-I', '--replace',
      '-J', '-L', '--max-lines', '-n', '--max-args', '-P', '--max-procs', '-s', '--max-chars'],
  };
  const shells = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'fish', 'pwsh', 'powershell', 'cmd']);
  // `export FOO=bar && npm` / cmd's `set FOO=bar && npm`: the declare word
  // is only a prefix when an assignment actually follows it, so a bare
  // `set -euo pipefail` still names `set`.
  const declareWords = new Set(['export', 'set', 'declare', 'local', 'readonly', 'typeset']);
  // Setup builtins that only prepare the shell for the real command:
  // `cd /repo && npm test` and `source .venv/bin/activate && pytest`
  // are the commonest agent command shapes, and both used to name the
  // setup word. They are skipped only when a `&&`/`;` segment with a
  // following command is present; a bare `cd /repo` still names `cd`,
  // and a pipeline or `||` fallback is not crossed.
  const setupWords = new Set(['cd', 'pushd', 'popd', 'source', '.', 'set', 'umask', 'ulimit']);
  // A redirection may precede the program (`>build.log npm test`,
  // `2> err.log make`); the file it names is not the program. A bare
  // operator takes the next token as its target.
  const bareRedirect = /^(?:&>>?|\d*(?:>>?|<<?|<>|>\|))$/;
  const attachedRedirect = /^(?:&>>?|\d*(?:>>?|<<?|<>|>\|)).+|^\d*>&(?:\d+|-)$|^>&(?:\d+|-)$/;
  const assignment = /^[A-Za-z_][A-Za-z0-9_]*=/;
  // PowerShell/Nushell spell it `$env:FOO=bar` or `$env.FOO = bar`; the
  // POSIX pattern above misses both, so the whole assignment (secret
  // included) used to become the chip and land in the cache.
  const envAssignment = /^\$\{?env[:.][A-Za-z_][A-Za-z0-9_]*\}?=/i;
  const envVariable = /^\$\{?env[:.][A-Za-z_][A-Za-z0-9_]*\}?$/i;
  const innerTarget = (script, fallback) => {
    if (depth >= 3 || !script) return fallback;
    return commandTarget(script, depth + 1) || fallback;
  };
  // The script a shell was asked to run, or '' when it runs a file (or
  // nothing): `bash deploy.sh` still names bash, like `python3 x.py`
  // names python3, but `bash -c 'npm test'` names npm.
  const shellTarget = (base, at) => {
    for (let next = at + 1; next < tokens.length; next += 1) {
      const flag = tokens[next];
      if (base === 'cmd') {
        if (/^\/[ck]$/i.test(flag)) return innerTarget(tokens.slice(next + 1).join(' '), base);
        if (/^\/[a-z]$/i.test(flag)) continue;
        return base;
      }
      if (base === 'pwsh' || base === 'powershell') {
        const lower = flag.toLowerCase();
        if (lower === '-command' || lower === '-c') {
          return innerTarget(tokens.slice(next + 1).join(' '), base);
        }
        // An encoded command is not decoded for a chip, and -File runs
        // a script file: both name the shell.
        if (['-encodedcommand', '-e', '-ec', '-file', '-f'].includes(lower)) return base;
        if (['-executionpolicy', '-ep', '-windowstyle', '-w', '-workingdirectory', '-wd',
          '-configurationname', '-config', '-version', '-v'].includes(lower)) next += 1;
        else if (!flag.startsWith('-')) return base;
        continue;
      }
      if (/^-[A-Za-z]+$/.test(flag) && flag.includes('c')) {
        return innerTarget(tokens[next + 1] || '', base);
      }
      if (flag === '-O' || flag === '-o' || flag === '-C') next += 1;
      else if (!flag.startsWith('-')) return base;
    }
    return base;
  };
  let pending = null;
  let fallback = '';
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at].replace(/^[({]+/, '');
    if (!token || ['&&', '||', ';', '|', '&', '!'].includes(token)) continue;
    if (assignment.test(token)) continue;
    if (envAssignment.test(token)) {
      // `$env:FOO= bar`: the value is the next token, not the program.
      if (token.endsWith('=') && tokens[at + 1] && !['&&', '||', ';', '|'].includes(tokens[at + 1])) at += 1;
      continue;
    }
    if (envVariable.test(token)) {
      if (tokens[at + 1] === '=') at += 2;
      else if (/^=/.test(tokens[at + 1] || '')) at += 1;
      continue;
    }
    if (declareWords.has(token.toLowerCase())) {
      let next = at + 1;
      while (next < tokens.length && /^-[A-Za-z]+$/.test(tokens[next])) next += 1;
      if (next < tokens.length && assignment.test(tokens[next].replace(/^[({]+/, ''))) {
        at = next;
        continue;
      }
    }
    if (bareRedirect.test(token)) {
      at += 1; // the target file is the next token, not the program
      continue;
    }
    if (attachedRedirect.test(token)) continue;
    const gluedSetup = !pending
      && /^(cd|pushd|popd|source|set|umask|ulimit)(?:&&|;)([A-Za-z0-9_.-]+)$/i.exec(token);
    if (gluedSetup) {
      tokens[at] = gluedSetup[2];
      at -= 1;
      continue;
    }
    if (!pending && setupWords.has(token.replace(/;$/, '').toLowerCase())) {
      let jumped = false;
      if (token.endsWith(';') && at + 1 < tokens.length) {
        jumped = true;
      } else {
        for (let next = at + 1; next < tokens.length; next += 1) {
          const segment = tokens[next];
          if (segment === '&&' || segment === ';') {
            if (next + 1 < tokens.length) {
              at = next;
              jumped = true;
            }
            break;
          }
          if (segment.endsWith(';') && segment.length > 1) {
            if (next + 1 < tokens.length) {
              at = next;
              jumped = true;
            }
            break;
          }
          // An unspaced separator (`cd /repo;git status`,
          // `cd /repo&&npm test`): the glued-on word after it is the
          // next command's program, so hand it back to the main loop
          // (assignments and wrappers after it are stripped as usual).
          const glued = /^(?:.+?)(?:&&|;)([A-Za-z0-9_.-]+)$/.exec(segment);
          if (glued) {
            tokens[next] = glued[1];
            at = next - 1;
            jumped = true;
            break;
          }
          if (segment === '||' || segment === '|' || segment === '&') break;
        }
      }
      if (jumped) continue;
      return token.replace(/;$/, '').slice(0, 24);
    }
    if (pending) {
      if (token === '--') continue;
      if (token.startsWith('-') && token !== '-') {
        // `env -S 'FOO=bar npm test'` and `runuser -c 'npm test'` carry
        // the whole command in the next token; parse it like a shell's.
        if ((pending.kind === 'env' && (token === '-S' || token === '--split-string'))
          || (pending.kind === 'runuser' && (token === '-c' || token === '--command'))) {
          return innerTarget(tokens[at + 1] || '', pending.kind);
        }
        if ((flagArgs[pending.kind] || []).includes(token)) at += 1;
        continue;
      }
      if (pending.kind === 'timeout' && pending.stage === 'duration') {
        // The first positional is the duration, not the command; a
        // token that is not a duration is a usage error, and naming it
        // would dress that up as the program that ran.
        if (!/^(\d+(\.\d+)?[smhd]?|inf(inity)?)$/i.test(token)) return 'timeout';
        pending.stage = 'command';
        continue;
      }
      if (pending.kind === 'watch' && /\s/.test(token)) return innerTarget(token, 'watch');
      pending = null;
    }
    const base = shortPath(token);
    const kind = base.toLowerCase().replace(/\.exe$/, '');
    if (shells.has(kind)) return shellTarget(kind, at).slice(0, 24);
    if (wrappers.has(kind)) {
      pending = { kind, stage: kind === 'timeout' ? 'duration' : 'command' };
      fallback = kind;
      continue;
    }
    return base.slice(0, 24);
  }
  return fallback;
}

function firstString(args, keys) {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function shortQuery(query) {
  const one = query.replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!one || /^[A-Za-z0-9+/=_-]{20,}$/.test(one)) return '';
  return one;
}

function toolTarget(name, args) {
  if (!args || typeof args !== 'object') return '';
  const lname = String(name || '').toLowerCase();
  if (lname === 'schedule') {
    const seconds = Number(args.DurationSeconds ?? args.duration_seconds);
    if (Number.isFinite(seconds) && seconds > 0) {
      return seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60}m` : `${seconds}s`;
    }
    return '';
  }
  if (lname === 'invoke_subagent' || lname === 'send_message') {
    const role = firstString(args, ['Role', 'role']);
    if (role && [...role].length <= 24 && !role.includes('\n')) return role;
    return '';
  }
  if (lname === 'grep_search' || lname === 'search_web' || lname === 'find_by_name' || lname === 'read_url_content') {
    const query = firstString(args, ['Query', 'query', 'Pattern', 'Url', 'url']);
    if (query) return lname === 'read_url_content' ? urlTarget(query) : shortQuery(query);
  }
  const file = firstString(args, [
    'Path',
    'AbsolutePath',
    'TargetFile',
    'DirectoryPath',
    'SearchPath',
    'SearchDirectory',
    'file_path',
    'path',
  ]);
  if (file) return shortPath(file);
  const command = firstString(args, ['CommandLine', 'Command', 'command']);
  if (command) return commandTarget(command);
  const query = firstString(args, ['Query', 'query', 'Pattern']);
  if (!query) return '';
  return shortQuery(query);
}

function pushTool(state, name, args) {
  state.tools.push({
    name: String(name || 'tool').slice(0, 40),
    target: toolTarget(name, args),
    status: 'running',
    settled: false,
    background: false,
  });
  if (state.tools.length > 48) state.tools.splice(0, state.tools.length - 48);
}

function noteStart(state, record) {
  const stamp = typeof record.created_at === 'string' ? record.created_at : '';
  const time = Date.parse(stamp);
  if (!Number.isFinite(time)) return;
  if (!state.startedAt || time < Date.parse(state.startedAt)) state.startedAt = stamp;
}

export function reduceRecord(state, record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return state;
  noteStart(state, record);
  const type = typeof record.type === 'string' ? record.type : '';
  const calls = Array.isArray(record.tool_calls) ? record.tool_calls : [];
  for (const call of calls) {
    if (!call || typeof call !== 'object') continue;
    const name = typeof call.name === 'string' && call.name ? call.name : 'tool';
    const args = decodeArgs(call.args);
    const lname = name.toLowerCase();
    if (lname === 'task_boundary') {
      const taskName = args.TaskName ?? args.task_name ?? args.taskName;
      const taskStatus = args.TaskStatus ?? args.task_status ?? args.taskStatus;
      if (typeof taskName === 'string' && taskName && taskName !== '%SAME%') {
        state.task.name = taskName.slice(0, 80);
      }
      if (typeof taskStatus === 'string' && taskStatus && taskStatus !== '%SAME%') {
        state.task.status = taskStatus.slice(0, 80);
      }
    }
    if (lname === 'update_steps') absorbUpdateSteps(state, args);
    if (lname === 'write_to_file' || lname === 'replace_file_content' || lname === 'multi_replace_file_content' || lname === 'write_file') {
      absorbFileEdit(state, lname, args);
    }
    pushTool(state, name, args);
  }
  if (type && !NON_RESULT.has(type)) {
    const status = normalizeStatus(record.status);
    const foreground = state.tools.find(
      (tool) => tool.status === 'running' && !tool.settled && !tool.background,
    );
    if (isStillRunning(status)) {
      // A RUNNING step means the call went to the background (a schedule
      // timer, a long command): later foreground results must pair with
      // the newer calls, not with it, so it leaves the FIFO queue while
      // staying visibly running.
      if (foreground) foreground.background = true;
    } else if (TOOL_DONE.has(status) || TOOL_FAILED.has(status)) {
      // A terminal step pairs with the oldest foreground call. Only when
      // none is waiting does it settle a background call; before, a
      // backgrounded tool could never settle at all, so a finished timer
      // or command showed as running forever and its ERROR was dropped.
      const running = foreground || state.tools.find(
        (tool) => tool.status === 'running' && !tool.settled && tool.background,
      );
      if (running) {
        running.settled = true;
        running.background = false;
        running.status = TOOL_FAILED.has(status) ? 'error' : 'done';
      }
    }
  }
  return state;
}

export function applyLine(state, line) {
  if (!line || line.length > MAX_LINE) return state;
  const trimmed = line.trim();
  if (!trimmed) return state;
  let record;
  try {
    record = parseJsonText(trimmed);
  } catch {
    return state;
  }
  return reduceRecord(state, record);
}

function splitLines(buffer) {
  const lines = [];
  let start = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    if (buffer[i] !== 0x0a) continue;
    let end = i;
    if (end > start && buffer[end - 1] === 0x0d) end -= 1;
    lines.push(buffer.toString('utf8', start, end));
    start = i + 1;
  }
  return { lines, rest: Buffer.from(buffer.subarray(start)) };
}

// Targets cached by older versions can already hold a signed-URL query
// or an env assignment; scrub those shapes on load so the secret does
// not ride along in the cache file (or back onto the chip).
function cleanCachedTarget(value) {
  if (typeof value !== 'string') return '';
  let text = value.slice(0, 40);
  if (/^[A-Za-z_][A-Za-z0-9_]*=[^.]*$/.test(text)) return '';
  if (/^\$\{?env[:.]/i.test(text)) return '';
  if (/^[({]+[A-Za-z_][A-Za-z0-9_]*=/.test(text)) return '';
  const queryAt = text.search(/[?#][^?#]*=/);
  if (queryAt > 0) text = text.slice(0, queryAt);
  return text;
}

function sanitizeState(value) {
  const state = emptyTranscript();
  if (!value || typeof value !== 'object') return state;
  if (Array.isArray(value.tools)) {
    for (const tool of value.tools.slice(-48)) {
      if (!tool || typeof tool.name !== 'string') continue;
      state.tools.push({
        name: tool.name.slice(0, 40),
        target: cleanCachedTarget(tool.target),
        status: tool.status === 'running' || tool.status === 'error' ? tool.status : 'done',
        settled: tool.status === 'done' || tool.status === 'error',
        // Older caches marked a backgrounded tool settled:true next to
        // running; that is exactly the background state, so keep it.
        background: tool.status === 'running'
          && (tool.background === true || tool.settled === true),
      });
    }
  }
  if (Array.isArray(value.todos?.items)) {
    for (const item of value.todos.items.slice(0, 40)) {
      if (!item || typeof item.title !== 'string' || !item.title) continue;
      const status = item.status === 'done' || item.status === 'active' ? item.status : 'pending';
      state.todos.items.push({ status, title: item.title.slice(0, 80) });
    }
  }
  if (typeof value.task?.name === 'string') state.task.name = value.task.name.slice(0, 80);
  if (typeof value.task?.status === 'string') state.task.status = value.task.status.slice(0, 80);
  if (typeof value.startedAt === 'string' && Number.isFinite(Date.parse(value.startedAt))) {
    state.startedAt = value.startedAt;
  }
  return state;
}

function cacheFile(cacheDirectory, filePath) {
  const hash = createHash('sha256').update(filePath).digest('hex').slice(0, 16);
  return path.join(cacheDirectory, `${hash}.json`);
}

const FINGERPRINT_BYTES = 4096;

// A cache offset is only meaningful if the bytes before it are the same
// bytes that produced the cached state. Size alone cannot prove that: a
// transcript replaced or rewritten in place and regrown past the cached
// size used to resume mid-file, keeping the old incarnation's tools and
// todos and skipping the new head. Fingerprint the first bytes and the
// bytes just before the offset; an append preserves both, a rewrite
// almost certainly changes at least one.
function fingerprint(filePath, offset) {
  if (!Number.isInteger(offset) || offset <= 0) return null;
  let fd;
  try {
    fd = openSync(filePath, 'r');
    const hashRange = (start, length) => {
      const buf = Buffer.alloc(length);
      let read = 0;
      while (read < length) {
        const n = readSync(fd, buf, read, length - read, start + read);
        if (n <= 0) return '';
        read += n;
      }
      return createHash('sha256').update(buf).digest('hex').slice(0, 32);
    };
    const headLength = Math.min(FINGERPRINT_BYTES, offset);
    const head = hashRange(0, headLength);
    const tail = hashRange(offset - headLength, headLength);
    if (!head || !tail) return null;
    return { head, tail };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

function readCache(cacheDirectory, filePath) {
  if (!cacheDirectory) return null;
  try {
    const file = cacheFile(cacheDirectory, filePath);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const parsed = parseJsonText(readFileSync(file, 'utf8'));
    if (!parsed || parsed.path !== filePath || typeof parsed.offset !== 'number') return null;
    const print = parsed.fingerprint;
    return {
      file,
      offset: parsed.offset,
      size: parsed.size,
      mtimeMs: parsed.mtimeMs,
      fingerprint: print && typeof print.head === 'string' && typeof print.tail === 'string'
        ? { head: print.head, tail: print.tail }
        : null,
      state: sanitizeState(parsed.state),
    };
  } catch {
    return null;
  }
}

// The cache holds the transcript path plus todo titles, task names, and
// tool targets. Pace samples already land at 0600; this file used the
// process umask (0644 on a typical Unix setup), so other local users
// could read those labels. Tighten an existing loose file on a cache
// hit too, not only when the next append rewrites it.
function tightenCacheFile(file) {
  try {
    chmodSync(file, 0o600);
  } catch {
    /* Windows may ignore POSIX modes. */
  }
}

function writeCacheFile(cacheDirectory, filePath, payload) {
  if (!cacheDirectory) return;
  try {
    mkdirSync(cacheDirectory, { recursive: true });
    const file = cacheFile(cacheDirectory, filePath);
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) return;
    const tmp = `${file}.${process.pid}.tmp`;
    if (existsSync(tmp) && lstatSync(tmp).isSymbolicLink()) unlinkSync(tmp);
    writeFileSync(tmp, JSON.stringify({ path: filePath, ...payload }), { mode: 0o600 });
    tightenCacheFile(tmp);
    try {
      renameSync(tmp, file);
    } catch {
      if (existsSync(file) && !lstatSync(file).isSymbolicLink()) unlinkSync(file);
      renameSync(tmp, file);
    }
    tightenCacheFile(file);
  } catch {
    /* Cache misses fall back to reading the transcript. */
  }
}

export function loadTranscript(filePath, cacheDirectory) {
  const fresh = emptyTranscript();
  if (typeof filePath !== 'string' || !filePath) return fresh;
  let stat;
  try {
    stat = statSync(filePath);
  } catch {
    return fresh;
  }
  if (!stat.isFile() || stat.size < 0) return fresh;

  const cache = readCache(cacheDirectory, filePath);
  const unchanged = Boolean(
    cache && cache.size === stat.size && cache.mtimeMs === stat.mtimeMs,
  );
  let cacheUsable = Boolean(
    cache
    && Number.isInteger(cache.offset)
    && cache.offset >= 0
    && cache.offset <= cache.size
    && cache.offset <= stat.size
    && (cache.size < stat.size || unchanged),
  );
  if (cacheUsable && cache.offset > 0) {
    // Growth (or a same-size swap with the mtime restored) is trusted
    // only when the fingerprinted prefix is still there. A cache from
    // before fingerprints has nothing to prove the prefix with, so it
    // is trusted only for a file that has not changed at all; anything
    // else reparses once and writes a fingerprinted cache.
    if (cache.fingerprint) {
      const current = fingerprint(filePath, cache.offset);
      cacheUsable = Boolean(
        current
        && current.head === cache.fingerprint.head
        && current.tail === cache.fingerprint.tail,
      );
    } else if (!unchanged) {
      cacheUsable = false;
    }
  } else if (cacheUsable && !unchanged) {
    // Offset 0 consumed nothing, so there is no prefix to fingerprint
    // and no state worth resuming; start from the beginning.
    cacheUsable = false;
  }
  if (cacheUsable && cache.offset === stat.size && cache.size === stat.size) {
    tightenCacheFile(cache.file);
    return cache.state;
  }

  let offset = 0;
  let state = fresh;
  let align = false;
  if (cacheUsable && cache.offset > 0) {
    offset = cache.offset;
    state = cache.state;
  } else if (stat.size > FULL_PARSE_MAX) {
    offset = Math.max(0, stat.size - TAIL_BYTES);
    align = offset > 0;
  }

  let fd;
  try {
    fd = openSync(filePath, 'r');
    let pos = offset;
    let pending = Buffer.alloc(0);
    let aligned = !align;
    const end = Math.min(stat.size, offset + MAX_READ);
    while (pos < end) {
      const want = Math.min(256 * 1024, end - pos);
      const buf = Buffer.alloc(want);
      const n = readSync(fd, buf, 0, want, pos);
      if (n <= 0) break;
      pos += n;
      let chunk = buf.subarray(0, n);
      if (!aligned) {
        const nl = chunk.indexOf(0x0a);
        if (nl < 0) continue;
        chunk = chunk.subarray(nl + 1);
        aligned = true;
      }
      pending = pending.length ? Buffer.concat([pending, chunk]) : Buffer.from(chunk);
      const split = splitLines(pending);
      pending = split.rest;
      for (const line of split.lines) applyLine(state, line);
      if (pending.length > MAX_LINE) pending = Buffer.alloc(0);
    }
    const consumedTo = Math.max(0, pos - pending.length);
    writeCacheFile(cacheDirectory, filePath, {
      offset: consumedTo,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      fingerprint: fingerprint(filePath, consumedTo),
      state,
    });
    return state;
  } catch {
    return state;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

export function summarizeTodos(transcript) {
  const items = transcript?.todos?.items || [];
  const task = transcript?.task || { name: '', status: '' };
  if (!items.length && !task.name && !task.status) return null;
  const done = items.filter((item) => item.status === 'done').length;
  const active = items.find((item) => item.status === 'active');
  const pending = items.find((item) => item.status === 'pending');
  return {
    done,
    total: items.length,
    label: active?.title || task.status || pending?.title || task.name || '',
    taskName: task.name || '',
  };
}
