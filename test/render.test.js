import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stripAnsi, visibleLength } from '../lib/ansi.js';
import { resolveConfig, loadConfig, PRESETS } from '../lib/config.js';
import { formatReset, formatResetClock } from '../lib/format.js';
import { renderHud } from '../lib/render.js';
import { parseSession, resolveTranscriptPath } from '../lib/session.js';
import { loadTranscript } from '../lib/transcript.js';
import { renderSample } from '../lib/preview.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sessionRaw = readFileSync(path.join(root, 'fixtures', 'session.json'), 'utf8');

function parsedSession() {
  return parseSession(sessionRaw).session;
}

test('formatReset renders a countdown', () => {
  assert.equal(formatReset(45), '45s');
  assert.equal(formatReset(90), '1m30s');
  assert.equal(formatReset(560580), '6d11h');
  assert.equal(formatReset(0), 'due');
});

test('a reset inside a day also shows the clock, and a weekly reset does not', () => {
  const now = Date.parse('2026-07-01T00:00:00Z');
  assert.equal(formatResetClock(90, now, 'UTC'), '00:01');
  assert.equal(formatResetClock(560580, now, 'UTC'), '');
  const soon = stripAnsi(renderHud({
    session: {
      quota: { 'prompt-5h': { remaining_fraction: 0.5, reset_in_seconds: 120 } },
      terminal_width: 80,
    },
    config: resolveConfig({ color: false }),
    env: {},
    now,
  }));
  assert.match(soon, /2m \d{2}:\d{2}/);
  const week = stripAnsi(renderHud({
    session: {
      quota: { weekly: { remaining_fraction: 0.9, reset_in_seconds: 560580 } },
      terminal_width: 80,
    },
    config: resolveConfig({ color: false }),
    env: {},
    now,
  }));
  assert.match(week, /6d11h/);
  assert.doesNotMatch(week, /6d11h \d{2}:\d{2}/);
});

test('compact fixture shows model, project, git, context, and quota', () => {
  const { session, redact } = parseSession(sessionRaw);
  const text = stripAnsi(renderHud({
    session,
    config: resolveConfig({ preset: 'compact', color: false }),
    git: { kind: 'git', branch: 'main', dirty: true },
    env: {},
    now: Date.parse('2026-07-01T00:00:00Z'),
  }));
  assert.match(text, /TOOL/);
  assert.match(text, /Gemini 4 Argon \(Medium\)/);
  assert.match(text, /my-project/);
  assert.match(text, /main\*/);
  assert.match(text, /plan/);
  assert.match(text, /tasks 1/);
  assert.match(text, /14%/);
  assert.match(text, /94%/);
  assert.match(text, /6d11h/);
  assert.doesNotMatch(text, /developer@example.com/);
  assert.equal(redact[0], 'developer@example.com');
  assert.equal(session.email, undefined);
});

test('full preset adds tools, subagents, todos, and cost from the sample', () => {
  const sample = renderSample({ preset: 'full', width: 120, color: false, root });
  const text = stripAnsi(sample.text);
  assert.match(text, /run_command git/);
  assert.match(text, /view_file statusline\.sh/);
  assert.match(text, /grep_search quota/);
  assert.match(text, /1 running/);
  assert.match(text, /1 done/);
  assert.match(text, /todos 2\/5/);
  assert.match(text, /Draw the context bar/);
  assert.match(text, /\$0\.42/);
  assert.doesNotMatch(text, /developer@example.com/);
  assert.doesNotMatch(sample.text, /developer@example.com/);
});

test('missing and unknown fields still render', () => {
  const text = stripAnsi(renderHud({
    session: {
      agent_state: 'sideways',
      model: null,
      context_window: 'nope',
      quota: null,
      terminal_width: 'wide',
      email: 'hidden@example.com',
    },
    config: resolveConfig({ color: false }),
    env: {},
  }));
  assert.match(text, /SIDEWAYS/);
  assert.match(text, /ctx —/);
  assert.match(text, /quota —/);
  assert.doesNotMatch(text, /hidden@example.com/);
});

test('empty session prints a status line', () => {
  const text = stripAnsi(renderHud({
    session: {},
    config: resolveConfig({ color: false }),
    env: {},
  }));
  assert.match(text, /READY/);
  assert.match(text, /ctx —/);
  assert.match(text, /quota —/);
});

test('narrow terminals shrink the meters before dropping the quota', () => {
  const session = parsedSession();
  const renderAt = (width) => stripAnsi(renderHud({
    session: { ...session, terminal_width: width },
    config: resolveConfig({ preset: 'compact', color: false }),
    git: { kind: 'git', branch: 'main', dirty: true },
    env: {},
    now: Date.parse('2026-07-01T00:00:00Z'),
  }));
  // 32 columns: both bars survive, only the reset countdown goes.
  const at32 = renderAt(32);
  assert.match(at32, /ctx .*14%/);
  assert.match(at32, /week .*94%/);
  assert.doesNotMatch(at32, /6d11h/);
  // 20 columns: the bars go, both percentages stay.
  const at20 = renderAt(20);
  assert.match(at20, /ctx 14%/);
  assert.match(at20, /week 94%/);
  // Roomy terminals keep the countdown.
  assert.match(renderAt(80), /6d11h/);
});

test('lines stay within the terminal width', () => {
  const session = parsedSession();
  for (const width of [20, 30, 40, 55, 80, 100, 140]) {
    session.terminal_width = width;
    const text = renderHud({
      session,
      config: resolveConfig({ preset: 'full', color: true }),
      git: { kind: 'git', branch: 'feature/very-long-branch-name', dirty: true },
      transcript: {
        tools: [
          { name: 'view_file', target: 'a-very-long-filename.js', status: 'done' },
          { name: 'run_command', target: 'git', status: 'running' },
        ],
        todos: { items: [{ status: 'active', title: 'Draw the context bar and keep going past the edge of the terminal' }] },
        task: { name: '', status: '' },
      },
      env: {},
    });
    for (const line of text.split('\n')) {
      assert.ok(visibleLength(line) <= width, `${width}: ${stripAnsi(line)}`);
    }
  }
});

test('ascii mode avoids block glyphs and NO_COLOR strips escapes', () => {
  const session = parsedSession();
  const ascii = renderHud({
    session,
    config: resolveConfig({ ascii: true, color: true }),
    git: { kind: 'git', branch: 'main', dirty: false },
    env: {},
  });
  assert.match(ascii, /#/);
  assert.doesNotMatch(ascii, /█/);
  const plain = renderHud({
    session,
    config: resolveConfig({ color: true }),
    git: { kind: 'git', branch: 'main', dirty: false },
    env: { NO_COLOR: '1' },
  });
  assert.doesNotMatch(plain, /\x1b/);
});

test('the tighter quota bucket is shown first', () => {
  const text = stripAnsi(renderHud({
    session: {
      quota: {
        'gemini-weekly': { remaining_fraction: 0.9, reset_in_seconds: 80000 },
        'prompt-5h': { remaining_fraction: 0.2, reset_in_seconds: 600 },
      },
      terminal_width: 140,
    },
    config: resolveConfig({ color: false }),
    env: {},
  }));
  const week = text.indexOf('week');
  const five = text.indexOf('5h');
  assert.ok(five !== -1 && week !== -1);
  assert.ok(five < week);
  assert.match(text, /20%/);
  assert.match(text, /90%/);
});

test('disabled quota buckets are skipped', () => {
  const text = stripAnsi(renderHud({
    session: {
      quota: {
        off: { remaining_fraction: 0.1, disabled: true },
        'prompt-5h': { remaining_fraction: 0.5, reset_in_seconds: 120 },
      },
      terminal_width: 100,
    },
    config: resolveConfig({ color: false }),
    env: {},
  }));
  assert.match(text, /5h/);
  assert.match(text, /50%/);
  assert.match(text, /2m/);
  assert.doesNotMatch(text, /quota off/);
});

test('all-disabled quota says quota off', () => {
  const text = stripAnsi(renderHud({
    session: { quota: { week: { disabled: true, remaining_fraction: 1 } }, terminal_width: 80 },
    config: resolveConfig({ color: false }),
    env: {},
  }));
  assert.match(text, /quota off/);
});

test('wide terminals include the token total', () => {
  const session = parsedSession();
  session.terminal_width = 140;
  const text = stripAnsi(renderHud({
    session,
    config: resolveConfig({ color: false }),
    env: {},
  }));
  assert.match(text, /149k/);
  assert.match(text, /in 88k/);
  assert.match(text, /out 61k/);
});

test('jj repos do not pretend to be git', () => {
  const text = stripAnsi(renderHud({
    session: { vcs: { type: 'jj' }, terminal_width: 80 },
    config: resolveConfig({ color: false }),
    git: { kind: 'jj', branch: '', dirty: false },
    env: {},
  }));
  assert.match(text, /\bjj\b/);
});

test('segment toggles hide the model', () => {
  const text = stripAnsi(renderHud({
    session: parsedSession(),
    config: resolveConfig({ segments: { model: false }, color: false }),
    env: {},
  }));
  assert.doesNotMatch(text, /Gemini/);
});

test('sandbox and confirm badges appear when set', () => {
  const text = stripAnsi(renderHud({
    session: {
      sandbox: { enabled: true },
      tool_confirmation_pending: true,
      terminal_width: 80,
    },
    config: resolveConfig({ color: false }),
    env: {},
  }));
  assert.match(text, /sandbox/);
  assert.match(text, /confirm/);
});

test('reset_time is used when reset_in_seconds is absent', () => {
  const now = Date.parse('2026-07-01T00:00:00Z');
  const text = stripAnsi(renderHud({
    session: {
      quota: { weekly: { remaining_fraction: 0.9, reset_time: '2026-07-01T01:00:00Z' } },
      terminal_width: 80,
    },
    config: resolveConfig({ color: false }),
    env: {},
    now,
  }));
  assert.match(text, /1h/);
});

test('agy 1.5.18 pre-auth payload renders without null fields', () => {
  const raw = readFileSync(path.join(root, 'fixtures', 'session-pre-auth.json'), 'utf8');
  const payload = JSON.parse(raw);
  assert.equal(payload.version, '1.5.18');
  assert.equal(payload.agent_state, 'authenticating');
  assert.equal(payload.model, null);
  assert.equal(payload.context_window.current_usage, null);
  assert.equal(payload.session_id, '');
  assert.equal(payload.conversation_id, '');
  assert.equal(payload.quota, undefined);
  assert.equal(payload.cost, undefined);
  assert.equal(payload.email, undefined);
  const { session, redact } = parseSession(raw);
  assert.deepEqual(redact, []);
  assert.equal(session.email, undefined);
  assert.equal(resolveTranscriptPath(session, { GRAVITY_HUD_HOME: '/tmp/no-such-home' }), '');
  const withoutPath = { ...session, transcript_path: '' };
  assert.equal(resolveTranscriptPath(withoutPath, { GRAVITY_HUD_HOME: '/tmp/no-such-home' }), '');
  const text = stripAnsi(renderHud({
    session,
    config: resolveConfig({ preset: 'full', color: false }),
    env: {},
  }));
  assert.match(text, /AUTH/);
  assert.match(text, /agy-proj/);
  assert.match(text, /0%/);
  assert.match(text, /quota —/);
  assert.doesNotMatch(text, /Gemini|null|undefined|@/);
  for (const line of text.split('\n')) {
    assert.ok(visibleLength(line) <= 160, line);
  }
});

test('changing preset wins over a saved segment snapshot', () => {
  const snapshot = { ...PRESETS.compact };
  const resolved = resolveConfig({ preset: 'full', segments: snapshot });
  assert.equal(resolved.segments.tools, true);
  assert.equal(resolved.segments.todos, true);
  assert.equal(resolved.segments.subagents, true);
  const custom = resolveConfig({ preset: 'compact', segments: { tools: true } });
  assert.equal(custom.segments.tools, true);
  assert.equal(custom.segments.todos, false);
});

test('signed-in agy 1.5.18 session renders model, counts, and confirm', () => {
  const raw = readFileSync(path.join(root, 'fixtures', 'session-signed-in.json'), 'utf8');
  const { session } = parseSession(raw);
  const transcript = loadTranscript(path.join(root, 'fixtures', 'transcript-signed-in.jsonl'), null);
  const text = stripAnsi(renderHud({
    session: { ...session, task_count: null, tool_confirmation_pending: true, agent_state: 'working' },
    config: resolveConfig({ preset: 'full', color: false }),
    transcript,
    env: {},
  }));
  assert.match(text, /WORKING/);
  assert.match(text, /kimi-k2\.6/);
  assert.match(text, /59%/);
  assert.match(text, /agy-proj/);
  assert.match(text, /quota —/);
  assert.match(text, /todos 2\/2/);
  assert.match(text, /sub 2 done/);
  assert.match(text, /run_command python3/);
  assert.match(text, /confirm/);
  assert.doesNotMatch(text, /tasks null|update_steps|manage_task|Keep the report short|research/);
});

test('full preset shows how long the transcript has been open', () => {
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100, agent_state: 'idle' },
    config: resolveConfig({ preset: 'full', color: false }),
    transcript: { tools: [], todos: { items: [] }, task: { name: '', status: '' }, startedAt: '2026-11-26T09:00:00Z' },
    env: {},
    now: Date.parse('2026-11-26T09:12:00Z'),
  }));
  assert.match(text, /up 12m/);
  const compact = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ preset: 'compact', color: false }),
    transcript: { tools: [], todos: { items: [] }, task: { name: '', status: '' }, startedAt: '2026-11-26T09:00:00Z' },
    env: {},
    now: Date.parse('2026-11-26T09:12:00Z'),
  }));
  assert.doesNotMatch(compact, /up 12m/);
});

test('the line preset keeps the status on one row', () => {
  const session = parsedSession();
  session.terminal_width = 160;
  const text = renderHud({
    session,
    config: resolveConfig({ preset: 'line', color: false }),
    git: { kind: 'git', branch: 'main', dirty: false, ahead: 0, behind: 0 },
    env: {},
  });
  assert.equal(text.includes('\n'), false);
  assert.match(text, /TOOL/);
  assert.match(text, /ctx/);
  assert.match(text, /week/);
});

test('corrupt config falls back and still renders', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gravity-hud-cfg-'));
  try {
    writeFileSync(path.join(dir, 'config.json'), '{');
    const config = loadConfig(dir);
    const text = renderHud({ session: {}, config, env: {} });
    assert.match(text, /READY/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('subagents that failed or are still queued are not counted as done', () => {
  const render = (subagents, locale) => stripAnsi(renderHud({
    session: { terminal_width: 160, agent_state: 'idle', subagents },
    config: resolveConfig({ preset: 'full', color: false, ...(locale ? { locale } : {}) }),
    env: {},
  }));
  const mixed = render([
    { status: 'running' },
    { status: 'pending' },
    { status: 'failed' },
    { status: 'cancelled' },
    { status: 'completed' },
    { status: 'sideways' },
    {},
  ]);
  assert.match(mixed, /sub 1 running · 1 waiting · 1 failed · 1 stopped · 1 done · 2 other/);
  assert.match(render([{ status: 'error', role: 'reviewer' }]), /sub 1 failed · reviewer/);
  assert.doesNotMatch(render([{ status: 'queued' }]), /done/);
  assert.match(render([{ status: 'failed' }, { status: 'pending' }], 'zh-CN'), /子代理 1 等待中 · 1 失败/);
});

test('tools line marks a running or failed tool even when it is not the newest', () => {
  const text = stripAnsi(renderHud({
    session: { terminal_width: 100 },
    config: resolveConfig({ preset: 'full', color: false }),
    transcript: {
      tools: [
        { name: 'run_command', target: 'npm', status: 'running' },
        { name: 'grep_search', target: 'quota', status: 'error' },
        { name: 'view_file', target: 'app.js', status: 'done' },
      ],
      todos: { items: [] },
      task: { name: '', status: '' },
    },
    env: {},
  }));
  assert.match(text, /tools view_file app\.js · ! grep_search quota · ▸ run_command npm/);
});
