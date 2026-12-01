import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { stripAnsi } from '../lib/ansi.js';
import { resolveConfig } from '../lib/config.js';
import { NERD } from '../lib/glyphs.js';
import { renderHud } from '../lib/render.js';
import { parseSession } from '../lib/session.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUA = /[\uE000-\uF8FF]/;

function sample() {
  const raw = readFileSync(path.join(root, 'fixtures', 'session.json'), 'utf8');
  const { session } = parseSession(raw);
  session.terminal_width = 120;
  return session;
}

test('the default render has no private-use glyphs', () => {
  const text = renderHud({
    session: sample(),
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, ahead: 2, behind: 1, stash: 2 },
    env: {},
    now: Date.parse('2026-07-01T00:00:00Z'),
  });
  assert.equal(resolveConfig({}).glyphs, 'text');
  assert.doesNotMatch(stripAnsi(text), PUA);
  assert.match(stripAnsi(text), /↑2/);
  assert.match(stripAnsi(text), /stash 2/);
  assert.match(stripAnsi(text), /ctx /);
});

test('glyphs nerd emits the chosen icons and ascii falls back to text', () => {
  const session = sample();
  const nerd = stripAnsi(renderHud({
    session,
    config: resolveConfig({ glyphs: 'nerd', color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, ahead: 2, behind: 1 },
    env: {},
    now: Date.parse('2026-07-01T00:00:00Z'),
  }));
  assert.match(nerd, new RegExp(NERD.git));
  assert.match(nerd, new RegExp(`${NERD.ahead}2`));
  assert.match(nerd, new RegExp(`${NERD.behind}1`));
  assert.match(nerd, new RegExp(NERD.context));
  assert.match(nerd, new RegExp(NERD.quota));
  const ascii = renderHud({
    session,
    config: resolveConfig({ glyphs: 'nerd', ascii: true, color: false }),
    git: { kind: 'git', branch: 'main', dirty: true, ahead: 2, behind: 1 },
    env: { TERM: 'dumb' },
    now: Date.parse('2026-07-01T00:00:00Z'),
  });
  assert.doesNotMatch(stripAnsi(ascii), PUA);
  assert.match(stripAnsi(ascii), /\+2/);
});

test('english stays the default and zh-CN swaps only fixed labels', () => {
  const session = sample();
  const now = Date.parse('2026-07-01T00:00:00Z');
  const english = stripAnsi(renderHud({
    session,
    config: resolveConfig({ color: false }),
    env: {},
    now,
  }));
  assert.match(english, /TOOL/);
  assert.match(english, /ctx /);
  assert.match(english, /Gemini 4 Argon/);
  assert.match(english, /my-project/);
  assert.doesNotMatch(english, /上下文/);

  const chinese = stripAnsi(renderHud({
    session,
    config: resolveConfig({ locale: 'zh-CN', color: false }),
    env: {},
    now,
  }));
  assert.match(chinese, /工具/);
  assert.match(chinese, /上下文/);
  assert.match(chinese, /周/);
  assert.match(chinese, /Gemini 4 Argon/);
  assert.match(chinese, /my-project/);
  assert.doesNotMatch(chinese, /TOOL/);
  assert.doesNotMatch(chinese, /ctx /);
  assert.doesNotMatch(chinese, /\bweek\b/);
});
