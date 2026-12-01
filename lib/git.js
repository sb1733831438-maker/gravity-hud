import { spawnSync } from 'node:child_process';
import { projectDir } from './format.js';

export function parseGitStatus(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
  if (!lines.length || !lines[0].startsWith('##')) return null;
  let head = lines[0].slice(2).trim();
  let ahead = 0;
  let behind = 0;
  const bracket = head.indexOf(' [');
  if (bracket !== -1) {
    const info = head.slice(bracket + 2).replace(/\]$/, '');
    const aheadMatch = /ahead (\d+)/.exec(info);
    const behindMatch = /behind (\d+)/.exec(info);
    if (aheadMatch) ahead = Number(aheadMatch[1]);
    if (behindMatch) behind = Number(behindMatch[1]);
    head = head.slice(0, bracket);
  }
  // Unborn repositories: "## No commits yet on <branch>" (git >= 2.30)
  // and "## Initial commit on <branch>" (older git).
  const unborn = /^(?:No commits yet|Initial commit) on (.+)$/.exec(head);
  if (unborn) head = unborn[1].trim();
  const dots = head.indexOf('...');
  if (dots !== -1) head = head.slice(0, dots);
  if (head.startsWith('HEAD (no branch)')) head = 'HEAD';
  head = head.trim();
  if (!head || /[\r\n]/.test(head)) return null;
  const files = lines.slice(1).filter((line) => line.trim().length > 0).length;
  return { branch: head.slice(0, 80), dirty: files > 0, ahead, behind, files };
}

export function parseStashList(text) {
  if (typeof text !== 'string' || !text.trim()) return 0;
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
}

export function readGit(dir, timeoutMs = 180) {
  if (!dir || typeof dir !== 'string') return null;
  let result;
  try {
    result = spawnSync(
      'git',
      ['status', '-sb', '-uno', '--ignore-submodules=dirty'],
      {
        cwd: dir,
        timeout: timeoutMs,
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 256 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      },
    );
  } catch {
    return null;
  }
  if (!result || result.error || result.status !== 0 || typeof result.stdout !== 'string') return null;
  return parseGitStatus(result.stdout);
}

export function readStash(dir, timeoutMs = 180) {
  if (!dir || typeof dir !== 'string') return 0;
  let result;
  try {
    result = spawnSync('git', ['stash', 'list'], {
      cwd: dir,
      timeout: timeoutMs,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
  } catch {
    return 0;
  }
  if (!result || result.error || result.status !== 0 || typeof result.stdout !== 'string') return 0;
  return parseStashList(result.stdout);
}

export function collectGit(session, config, reader = readGit, stashReader = readStash) {
  if (!config?.segments?.git) return null;
  const vcs = session && session.vcs && typeof session.vcs === 'object' ? session.vcs : null;
  const type = typeof vcs?.type === 'string' ? vcs.type : '';
  if (type === 'jj' || type === 'hg') {
    const branch = typeof vcs.branch === 'string' ? vcs.branch : '';
    return { kind: type, branch: branch.slice(0, 80), dirty: false, stash: 0, files: 0 };
  }
  const dir = projectDir(session || {});
  const timeout = config.gitTimeoutMs || 180;
  const live = dir ? reader(dir, timeout) : null;
  if (live && live.branch) {
    const stash = dir ? stashReader(dir, timeout) : 0;
    return {
      kind: 'git',
      branch: live.branch,
      dirty: Boolean(live.dirty),
      ahead: live.ahead || 0,
      behind: live.behind || 0,
      stash: Number.isFinite(stash) && stash > 0 ? Math.floor(stash) : 0,
      files: Number.isFinite(live.files) && live.files > 0 ? Math.floor(live.files) : 0,
    };
  }
  if (vcs && typeof vcs.branch === 'string' && vcs.branch.trim()) {
    return { kind: 'git', branch: vcs.branch.trim().slice(0, 80), dirty: vcs.dirty === true, ahead: 0, behind: 0, files: 0 };
  }
  return null;
}
