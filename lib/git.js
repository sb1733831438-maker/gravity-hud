import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { projectDir } from './format.js';

export function parseGitStatus(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  // A user's color.status=always wraps the branch, the ahead count, and
  // the XY codes in escape sequences even on a pipe; strip them so the
  // counts below still see the codes they match on.
  const plain = text.replace(/\x1b\[[0-9;]*m/g, '');
  const lines = plain.split(/\r?\n/).filter((line) => line.length > 0);
  if (!lines.length || !lines[0].startsWith('##')) return null;
  let head = lines[0].slice(2).trim();
  let ahead = 0;
  let behind = 0;
  let upstreamGone = false;
  const bracket = head.indexOf(' [');
  if (bracket !== -1) {
    const info = head.slice(bracket + 2).replace(/\]$/, '');
    const aheadMatch = /ahead (\d+)/.exec(info);
    const behindMatch = /behind (\d+)/.exec(info);
    if (aheadMatch) ahead = Number(aheadMatch[1]);
    if (behindMatch) behind = Number(behindMatch[1]);
    // "[gone]": the upstream branch was deleted (typically a merged PR
    // branch). Without this the chip reads as fully synced, and the next
    // push has nowhere to go.
    if (/\bgone\b/.test(info)) upstreamGone = true;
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
  const entries = lines.slice(1).filter((line) => line.trim().length > 0);
  const files = entries.length;
  // Unmerged paths (merge/rebase/cherry-pick conflicts) carry one of these
  // XY codes; a plain dirty count hides that the tree needs resolving.
  const conflicts = entries.filter((line) => /^(DD|AU|UD|UA|DU|AA|UU) /.test(line)).length;
  // The X column is the index state: a staged change is what the next
  // commit will contain, which a plain dirty count cannot distinguish
  // from worktree-only edits. Unmerged paths are conflicts, not staged.
  const staged = entries.filter((line) => /^[MADRCT]/.test(line)
    && !/^(DD|AU|UD|UA|DU|AA|UU) /.test(line)).length;
  // Untracked paths ("??") are the files an agent just created; hiding
  // them made a tree full of new work read as clean. With
  // --untracked-files=normal a new directory counts as one entry.
  const untracked = entries.filter((line) => line.startsWith('?? ')).length;
  return { branch: head.slice(0, 80), dirty: files > 0, ahead, behind, files, conflicts, staged, untracked, upstreamGone };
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
      // The chip parses this output, so the user's own git config must
      // not reshape it: color.status=always injects escapes into the
      // branch and counts, and status.aheadBehind=false collapses the
      // ahead/behind counts into "[different]".
      ['-c', 'color.status=never', 'status', '-sb', '--ahead-behind', '--untracked-files=normal', '--ignore-submodules=dirty'],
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

// An operation in progress (merge/rebase/cherry-pick/...) leaves state files
// in the git dir. Once conflicts are resolved and staged, `git status -sb`
// looks like an ordinary edit, so the chip would hide that the next commit
// finishes a merge or that a rebase is paused. Reading the state files is
// filesystem-only: no extra git probe on the status-line path.
function findGitDir(dir) {
  if (!dir || typeof dir !== 'string') return '';
  let current = path.resolve(dir);
  for (let depth = 0; depth < 64; depth += 1) {
    const dotGit = path.join(current, '.git');
    try {
      const stat = statSync(dotGit);
      if (stat.isDirectory()) return dotGit;
      if (stat.isFile()) {
        // Linked worktree / submodule: ".git" is a file pointing at the
        // real git dir, where per-worktree state (HEAD, operations) lives.
        const match = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, 'utf8'));
        if (match) return path.resolve(current, match[1]);
      }
    } catch {
      // No .git here; keep walking up.
    }
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
  return '';
}

export function readGitOperation(dir) {
  const gitDir = findGitDir(dir);
  if (!gitDir) return '';
  const has = (name) => existsSync(path.join(gitDir, name));
  if (has('rebase-merge')) return 'rebase';
  if (has('rebase-apply')) return has(path.join('rebase-apply', 'applying')) ? 'am' : 'rebase';
  if (has('MERGE_HEAD')) return 'merge';
  if (has('CHERRY_PICK_HEAD')) return 'cherry-pick';
  if (has('REVERT_HEAD')) return 'revert';
  if (has('BISECT_LOG')) return 'bisect';
  return '';
}

// A detached HEAD makes `git status -sb` print "## HEAD (no branch)", so
// the chip used to read as a branch literally named HEAD, with no hint of
// which commit is checked out or that new commits belong to no branch.
// The HEAD file holds the commit id directly in that state (a branch
// checkout stores "ref: refs/heads/..." instead), so naming it is again
// filesystem-only. Returns the short id, or '' when on a branch.
export function readDetachedHead(dir) {
  const gitDir = findGitDir(dir);
  if (!gitDir) return '';
  try {
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    return /^[0-9a-f]{40,64}$/i.test(head) ? head.slice(0, 7).toLowerCase() : '';
  } catch {
    return '';
  }
}

export function collectGit(session, config, reader = readGit, stashReader = readStash, operationReader = readGitOperation, headReader = readDetachedHead) {
  if (!config?.segments?.git) return null;
  const vcs = session && session.vcs && typeof session.vcs === 'object' ? session.vcs : null;
  const type = typeof vcs?.type === 'string' ? vcs.type : '';
  if (type === 'jj' || type === 'hg') {
    const branch = typeof vcs.branch === 'string' ? vcs.branch : '';
    return { kind: type, branch: branch.slice(0, 80), dirty: false, stash: 0, files: 0, conflicts: 0, staged: 0, untracked: 0, operation: '', upstreamGone: false, detached: '' };
  }
  const dir = projectDir(session || {});
  const timeout = config.gitTimeoutMs || 180;
  const operation = dir ? operationReader(dir) : '';
  const detached = dir ? headReader(dir) : '';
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
      conflicts: Number.isFinite(live.conflicts) && live.conflicts > 0 ? Math.floor(live.conflicts) : 0,
      staged: Number.isFinite(live.staged) && live.staged > 0 ? Math.floor(live.staged) : 0,
      untracked: Number.isFinite(live.untracked) && live.untracked > 0 ? Math.floor(live.untracked) : 0,
      operation: typeof operation === 'string' ? operation : '',
      upstreamGone: live.upstreamGone === true,
      // Only trust the HEAD file when status also says no branch: a
      // stale read must never relabel a real branch as detached.
      detached: live.branch === 'HEAD' && typeof detached === 'string' ? detached : '',
    };
  }
  if (vcs && typeof vcs.branch === 'string' && vcs.branch.trim()) {
    return { kind: 'git', branch: vcs.branch.trim().slice(0, 80), dirty: vcs.dirty === true, ahead: 0, behind: 0, files: 0, conflicts: 0, staged: 0, untracked: 0, operation: typeof operation === 'string' ? operation : '', upstreamGone: false, detached: vcs.branch.trim() === 'HEAD' && typeof detached === 'string' ? detached : '' };
  }
  return null;
}
