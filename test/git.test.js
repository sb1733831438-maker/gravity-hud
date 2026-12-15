import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { collectGit, parseGitStatus, parseStashList, readDetachedHead, readGit, readGitOperation } from '../lib/git.js';
import { resolveConfig } from '../lib/config.js';
import { renderHud } from '../lib/render.js';
import { stripAnsi } from '../lib/ansi.js';

test('parseGitStatus reads branch and dirty files', () => {
  assert.deepEqual(parseGitStatus('## main...origin/main\n'), { branch: 'main', dirty: false, ahead: 0, behind: 0, files: 0, conflicts: 0, staged: 0, untracked: 0, upstreamGone: false });
  assert.deepEqual(parseGitStatus('## feature/hud...origin/feature/hud [ahead 1]\n M file.js\n'), {
    branch: 'feature/hud',
    dirty: true,
    ahead: 1,
    behind: 0,
    files: 1,
    conflicts: 0,
    staged: 0,
    untracked: 0,
    upstreamGone: false,
  });
  assert.deepEqual(parseGitStatus('## main...origin/main [ahead 2, behind 1]\n'), {
    branch: 'main',
    dirty: false,
    ahead: 2,
    behind: 1,
    files: 0,
    conflicts: 0,
    staged: 0,
    untracked: 0,
    upstreamGone: false,
  });
  assert.deepEqual(parseGitStatus('## HEAD (no branch)\n'), { branch: 'HEAD', dirty: false, ahead: 0, behind: 0, files: 0, conflicts: 0, staged: 0, untracked: 0, upstreamGone: false });
  assert.deepEqual(parseGitStatus('## No commits yet on master\n'), { branch: 'master', dirty: false, ahead: 0, behind: 0, files: 0, conflicts: 0, staged: 0, untracked: 0, upstreamGone: false });
  assert.deepEqual(parseGitStatus('## Initial commit on main\n'), { branch: 'main', dirty: false, ahead: 0, behind: 0, files: 0, conflicts: 0, staged: 0, untracked: 0, upstreamGone: false });
  assert.deepEqual(parseGitStatus('## No commits yet on feature/hud\nA  file.js\n'), {
    branch: 'feature/hud',
    dirty: true,
    ahead: 0,
    behind: 0,
    files: 1,
    conflicts: 0,
    staged: 1,
    untracked: 0,
    upstreamGone: false,
  });
  assert.equal(parseGitStatus(''), null);
  assert.equal(parseGitStatus('## main...origin/main\n M a.js\n M b.js\n').files, 2);
});

test('the status line shows commits ahead of and behind the upstream', () => {
  const text = stripAnsi(renderHud({
    session: { terminal_width: 80 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, ahead: 2, behind: 1 },
    env: {},
  }));
  assert.match(text, /main\* ↑2 ↓1/);
});

test('a deleted upstream is named instead of reading as synced', () => {
  assert.equal(parseGitStatus('## feature...origin/feature [gone]\n').upstreamGone, true);
  assert.equal(parseGitStatus('## feature...origin/feature [ahead 1, gone]\n').upstreamGone, true);
  assert.equal(parseGitStatus('## feature...origin/feature [ahead 1]\n').upstreamGone, false);
  // A branch merely named like the marker is not an upstream state.
  assert.equal(parseGitStatus('## gone...origin/gone\n').upstreamGone, false);
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'feature', dirty: false, ahead: 0, behind: 0, upstreamGone: true },
    env: {},
  }));
  assert.match(text, /feature gone/);
  const zh = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false, locale: 'zh-CN' }),
    git: { kind: 'git', branch: 'feature', dirty: true, files: 1, upstreamGone: true, stash: 1 },
    env: {},
  }));
  assert.match(zh, /feature\*1 上游已删/);
  assert.match(zh, /暂存 1/);
  const synced = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'feature', dirty: false, ahead: 0, behind: 0, upstreamGone: false },
    env: {},
  }));
  assert.doesNotMatch(synced, /gone/);
  // collectGit passes the flag through from the live read.
  const collected = collectGit(
    { workspace: { project_dir: '/tmp/not-used' } },
    resolveConfig({}),
    () => ({ branch: 'feature', dirty: false, ahead: 0, behind: 0, files: 0, conflicts: 0, upstreamGone: true }),
    () => 0,
    () => '',
  );
  assert.equal(collected.upstreamGone, true);
});

test('local git reports a clean and a dirty worktree', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gravity-hud-git-'));
  try {
    const git = (args) => {
      const result = spawnSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com', GIT_TERMINAL_PROMPT: '0' },
      });
      assert.equal(result.status, 0, result.stderr);
    };
    git(['init', '-b', 'main']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Gravity Hud Test']);
    writeFileSync(path.join(dir, 'readme.txt'), 'hello\n');
    git(['add', 'readme.txt']);
    git(['commit', '-m', 'init']);
    const clean = collectGit(
      { workspace: { project_dir: dir }, vcs: { type: 'git' } },
      resolveConfig({}),
    );
    assert.equal(clean.branch, 'main');
    assert.equal(clean.dirty, false);
    writeFileSync(path.join(dir, 'readme.txt'), 'hello\nchanged\n');
    const dirty = collectGit(
      { workspace: { project_dir: dir } },
      resolveConfig({}),
    );
    assert.equal(dirty.branch, 'main');
    assert.equal(dirty.dirty, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a repository with no commits reports the branch name only', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gravity-hud-unborn-'));
  try {
    const git = (args) => {
      const result = spawnSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      });
      assert.equal(result.status, 0, result.stderr);
    };
    git(['init', '-b', 'master']);
    const live = collectGit(
      { workspace: { project_dir: dir }, vcs: { type: 'git' } },
      resolveConfig({}),
    );
    assert.equal(live.branch, 'master');
    assert.equal(live.dirty, false);
    assert.doesNotMatch(live.branch, /commit/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('jj and hg skip the local git probe', () => {
  let called = false;
  const result = collectGit(
    { vcs: { type: 'jj', branch: 'main' }, workspace: { project_dir: '/tmp' } },
    resolveConfig({}),
    () => {
      called = true;
      return { branch: 'nope', dirty: true };
    },
  );
  assert.equal(called, false);
  assert.equal(result.kind, 'jj');
  assert.equal(result.branch, 'main');
});

test('parseStashList counts entries and treats an empty list as zero', () => {
  assert.equal(parseStashList(''), 0);
  assert.equal(parseStashList('\n'), 0);
  assert.equal(parseStashList('stash@{0}: WIP on main: abc\nstash@{1}: On main: notes\n'), 2);
});

test('a stash count is shown on the git chip and hidden when the segment is off', () => {
  const shown = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: false, ahead: 0, behind: 0, stash: 2 },
    env: {},
  }));
  assert.match(shown, /stash 2/);
  let probes = 0;
  const hidden = collectGit(
    { workspace: { project_dir: '/tmp/not-used' } },
    resolveConfig({ segments: { git: false } }),
    () => {
      probes += 1;
      return { branch: 'main', dirty: false, ahead: 0, behind: 0 };
    },
    () => {
      probes += 1;
      return 2;
    },
  );
  assert.equal(hidden, null);
  assert.equal(probes, 0);
  const off = stripAnsi(renderHud({
    session: { terminal_width: 80 },
    config: resolveConfig({ segments: { git: false }, color: false }),
    git: { kind: 'git', branch: 'main', dirty: false, stash: 2 },
    env: {},
  }));
  assert.doesNotMatch(off, /stash/);
});

test('a known file count is shown and a bare dirty flag stays a star', () => {
  const counted = stripAnsi(renderHud({
    session: { terminal_width: 80 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 2, ahead: 2, behind: 1 },
    env: {},
  }));
  assert.match(counted, /main\*2 ↑2 ↓1/);
  const bare = stripAnsi(renderHud({
    session: { terminal_width: 80 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, ahead: 2, behind: 1 },
    env: {},
  }));
  assert.match(bare, /main\* ↑2 ↓1/);
  assert.doesNotMatch(bare, /main\*2/);
});

test('unmerged paths are counted as conflicts, not plain dirty files', () => {
  const parsed = parseGitStatus('## main\nUU f.txt\nAA g.txt\n M h.txt\n');
  assert.equal(parsed.files, 3);
  assert.equal(parsed.conflicts, 2);
  assert.equal(parseGitStatus('## main\n M f.txt\nA  g.txt\n').conflicts, 0);
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 3, conflicts: 2, stash: 1 },
    env: {},
  }));
  assert.match(text, /main\*3 conflict 2 stash 1/);
  const clean = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 1, conflicts: 0 },
    env: {},
  }));
  assert.doesNotMatch(clean, /conflict/);
});

test('an in-progress operation is named from git state files, even after conflicts resolve', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gravity-hud-op-'));
  try {
    const gitDir = path.join(dir, '.git');
    mkdirSync(gitDir);
    assert.equal(readGitOperation(dir), '');
    const cases = [
      ['MERGE_HEAD', 'merge'],
      ['CHERRY_PICK_HEAD', 'cherry-pick'],
      ['REVERT_HEAD', 'revert'],
      ['BISECT_LOG', 'bisect'],
    ];
    for (const [file, expected] of cases) {
      writeFileSync(path.join(gitDir, file), 'abc\n');
      assert.equal(readGitOperation(dir), expected);
      rmSync(path.join(gitDir, file));
    }
    mkdirSync(path.join(gitDir, 'rebase-merge'));
    assert.equal(readGitOperation(dir), 'rebase');
    // A subdirectory of the worktree finds the same state.
    const sub = path.join(dir, 'src', 'deep');
    mkdirSync(sub, { recursive: true });
    assert.equal(readGitOperation(sub), 'rebase');
    rmSync(path.join(gitDir, 'rebase-merge'), { recursive: true });
    mkdirSync(path.join(gitDir, 'rebase-apply'));
    assert.equal(readGitOperation(dir), 'rebase');
    writeFileSync(path.join(gitDir, 'rebase-apply', 'applying'), '');
    assert.equal(readGitOperation(dir), 'am');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a linked worktree .git file resolves to the real git dir', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gravity-hud-wt-'));
  try {
    const realGitDir = path.join(dir, 'main', '.git', 'worktrees', 'wt');
    mkdirSync(realGitDir, { recursive: true });
    writeFileSync(path.join(realGitDir, 'MERGE_HEAD'), 'abc\n');
    const worktree = path.join(dir, 'wt');
    mkdirSync(worktree);
    writeFileSync(path.join(worktree, '.git'), `gitdir: ${realGitDir}\n`);
    assert.equal(readGitOperation(worktree), 'merge');
    assert.equal(readGitOperation(path.join(dir, 'missing')), '');
    assert.equal(readGitOperation(''), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the git chip shows the operation before conflicts and stash', () => {
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 1, operation: 'merge', conflicts: 0, stash: 1 },
    env: {},
  }));
  assert.match(text, /main\*1 merge stash 1/);
  const zh = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false, locale: 'zh-CN' }),
    git: { kind: 'git', branch: 'main', dirty: false, operation: 'rebase' },
    env: {},
  }));
  assert.match(zh, /main 变基中/);
  const plain = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: false, operation: 'nonsense' },
    env: {},
  }));
  assert.doesNotMatch(plain, /nonsense/);
});

test('a detached HEAD is named by its commit, not as a branch called HEAD', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gravity-hud-detached-'));
  try {
    const gitDir = path.join(dir, '.git');
    mkdirSync(gitDir);
    // On a branch, HEAD holds a ref: no detached id.
    writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n');
    assert.equal(readDetachedHead(dir), '');
    // Detached, HEAD holds the commit id itself.
    writeFileSync(path.join(gitDir, 'HEAD'), '5251bf5291d1783a7462f97a4cab0119e6434996\n');
    assert.equal(readDetachedHead(dir), '5251bf5');
    const sub = path.join(dir, 'src', 'deep');
    mkdirSync(sub, { recursive: true });
    assert.equal(readDetachedHead(sub), '5251bf5');
    // Garbage in HEAD is not an id.
    writeFileSync(path.join(gitDir, 'HEAD'), 'not-a-commit\n');
    assert.equal(readDetachedHead(dir), '');
    assert.equal(readDetachedHead(path.join(dir, 'missing')), '');
    assert.equal(readDetachedHead(''), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // The chip renders HEAD@<id>, keeping dirty/conflict/stash order.
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'HEAD', detached: '5251bf5', dirty: true, files: 1, stash: 1 },
    env: {},
  }));
  assert.match(text, /HEAD@5251bf5\*1 stash 1/);
  // A real branch is never relabeled, even if a stale id rides along.
  const branch = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', detached: '5251bf5', dirty: false },
    env: {},
  }));
  assert.match(branch, /main/);
  assert.doesNotMatch(branch, /HEAD@/);
  // collectGit only passes the id through when status says no branch.
  const collected = collectGit(
    { workspace: { project_dir: '/tmp/not-used' } },
    resolveConfig({}),
    () => ({ branch: 'HEAD', dirty: false, ahead: 0, behind: 0, files: 0, conflicts: 0, staged: 0, upstreamGone: false }),
    () => 0,
    () => '',
    () => '5251bf5',
  );
  assert.equal(collected.detached, '5251bf5');
  const onBranch = collectGit(
    { workspace: { project_dir: '/tmp/not-used' } },
    resolveConfig({}),
    () => ({ branch: 'main', dirty: false, ahead: 0, behind: 0, files: 0, conflicts: 0, staged: 0, upstreamGone: false }),
    () => 0,
    () => '',
    () => '5251bf5',
  );
  assert.equal(onBranch.detached, '');
});

test('staged paths are named from the index column, conflicts are not staged', () => {
  // X is the index state, Y the worktree: MM is staged and edited again,
  // UU is an unmerged conflict, and a worktree-only edit stages nothing.
  const parsed = parseGitStatus('## main\nM  a.js\nMM b.js\n M c.js\nUU d.js\nA  e.js\n');
  assert.equal(parsed.files, 5);
  assert.equal(parsed.staged, 3);
  assert.equal(parsed.conflicts, 1);
  assert.equal(parseGitStatus('## main\n M a.js\n D b.js\n').staged, 0);
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 3, staged: 2, stash: 1 },
    env: {},
  }));
  assert.match(text, /main\*3 staged 2 stash 1/);
  const zh = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false, locale: 'zh-CN' }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 1, staged: 1 },
    env: {},
  }));
  assert.match(zh, /main\*1 已暂存 1/);
  const plain = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 1, staged: 0 },
    env: {},
  }));
  assert.doesNotMatch(plain, /staged/);
  // collectGit passes the count through from the live read.
  const collected = collectGit(
    { workspace: { current_dir: '/tmp/project' } },
    resolveConfig({}),
    () => ({ branch: 'main', dirty: true, ahead: 0, behind: 0, files: 2, conflicts: 0, staged: 1, upstreamGone: false }),
    () => 0,
    () => '',
    () => '',
  );
  assert.equal(collected.staged, 1);
});

test('untracked paths are named, not hidden as a clean tree', () => {
  // "??" entries are files the agent just created. The status read used
  // -uno, so a tree whose only change was new files rendered clean.
  const parsed = parseGitStatus('## main\n M a.js\n?? new.js\n?? src/\n');
  assert.equal(parsed.files, 3);
  assert.equal(parsed.untracked, 2);
  assert.equal(parsed.dirty, true);
  assert.equal(parseGitStatus('## main\n?? only.js\n').dirty, true);
  assert.equal(parseGitStatus('## main\n M a.js\n').untracked, 0);
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 3, staged: 1, untracked: 2, stash: 1 },
    env: {},
  }));
  assert.match(text, /main\*3 staged 1 untracked 2 stash 1/);
  const zh = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false, locale: 'zh-CN' }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 1, untracked: 1 },
    env: {},
  }));
  assert.match(zh, /main\*1 未跟踪 1/);
  const plain = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, files: 1, untracked: 0 },
    env: {},
  }));
  assert.doesNotMatch(plain, /untracked/);
  const collected = collectGit(
    { workspace: { current_dir: '/tmp/project' } },
    resolveConfig({}),
    () => ({ branch: 'main', dirty: true, ahead: 0, behind: 0, files: 2, conflicts: 0, staged: 0, untracked: 2, upstreamGone: false }),
    () => 0,
    () => '',
    () => '',
  );
  assert.equal(collected.untracked, 2);
});

test('the user git config cannot reshape the status the chip parses', () => {
  // color.status=always wraps the branch, ahead count, and XY codes in
  // escapes; status.aheadBehind=false collapses ahead/behind into
  // "[different]". Either one silently broke the chip for users with
  // that config.
  const colored = parseGitStatus('## \x1b[32mmain\x1b[m...\x1b[31morigin/main\x1b[m [ahead \x1b[32m1\x1b[m]\n\x1b[32mM\x1b[m  a.js\n\x1b[31m??\x1b[m new.js\n');
  assert.equal(colored.branch, 'main');
  assert.equal(colored.ahead, 1);
  assert.equal(colored.staged, 1);
  assert.equal(colored.untracked, 1);
  const dir = mkdtempSync(path.join(tmpdir(), 'gravity-hud-config-'));
  const saved = { ...process.env };
  try {
    const git = (args, cwd = dir) => {
      const result = spawnSync('git', args, {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com', GIT_TERMINAL_PROMPT: '0' },
      });
      assert.equal(result.status, 0, result.stderr);
    };
    git(['init', '-q', '--bare', 'remote.git']);
    git(['clone', '-q', 'remote.git', 'work']);
    const work = path.join(dir, 'work');
    git(['checkout', '-qb', 'main'], work);
    writeFileSync(path.join(work, 'a.txt'), 'x\n');
    git(['add', '.'], work);
    git(['commit', '-qm', 'init'], work);
    git(['push', '-q', '-u', 'origin', 'main'], work);
    writeFileSync(path.join(work, 'a.txt'), 'x\ny\n');
    git(['commit', '-qam', 'second'], work);
    writeFileSync(path.join(work, 'new.txt'), 'z\n');
    process.env.GIT_CONFIG_COUNT = '2';
    process.env.GIT_CONFIG_KEY_0 = 'color.status';
    process.env.GIT_CONFIG_VALUE_0 = 'always';
    process.env.GIT_CONFIG_KEY_1 = 'status.aheadBehind';
    process.env.GIT_CONFIG_VALUE_1 = 'false';
    const live = readGit(work, 5000);
    assert.equal(live.branch, 'main');
    assert.equal(live.ahead, 1);
    assert.equal(live.untracked, 1);
  } finally {
    process.env = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});
