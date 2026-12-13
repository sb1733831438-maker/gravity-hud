import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayWidth, sanitizeText, stripAnsi, visibleLength } from '../lib/ansi.js';
import { resolveConfig } from '../lib/config.js';
import { truncateSpans } from '../lib/layout.js';
import { renderHud } from '../lib/render.js';

test('displayWidth counts terminal cells, not code points', () => {
  assert.equal(displayWidth('abc'), 3);
  assert.equal(displayWidth('上下文'), 6);
  assert.equal(displayWidth('a上b'), 4);
  assert.equal(displayWidth('ｆｕｌｌ'), 8);
  assert.equal(displayWidth('e\u0301'), 1); // combining acute
  assert.equal(displayWidth('❤️'), 1); // heart + variation selector
  assert.equal(displayWidth('👨‍👩‍👧'), 2); // ZWJ sequence is one glyph
  assert.equal(displayWidth('🇨🇳'), 2); // flag pair
  assert.equal(displayWidth('▸ 工作中'), 8);
  assert.equal(visibleLength('\x1b[31m上\x1b[0m'), 2);
});

test('sanitizeText strips terminal escapes and line breaks', () => {
  assert.equal(sanitizeText('a\x1b[31mRED\x1b[0mb'), 'a[31mRED[0mb');
  assert.equal(sanitizeText('x\x1b]8;;https://example.invalid\x07link'), 'x]8;;https://example.invalidlink');
  assert.equal(sanitizeText('one\ntwo\rthree\tfour'), 'one two three four');
  assert.equal(sanitizeText('safe\u202eevil'), 'safeevil');
  assert.equal(sanitizeText('👨‍👩‍👧'), '👨‍👩‍👧'); // ZWJ kept
});

test('truncation never splits a grapheme or straddles a wide char', () => {
  const family = truncateSpans([{ text: 'ab👨‍👩‍👧cd' }], 4, false);
  assert.equal(family.map((span) => span.text).join(''), 'ab…');
  const wide = truncateSpans([{ text: 'abcd上下文' }], 6, false);
  const wideText = wide.map((span) => span.text).join('');
  assert.ok(displayWidth(wideText) <= 6, wideText);
  const accent = truncateSpans([{ text: 'cafe\u0301 society' }], 5, false);
  assert.equal(accent.map((span) => span.text).join(''), 'cafe\u0301…');
});

test('a zh-CN render fits a narrow terminal in cells', () => {
  for (const width of [24, 32, 40, 56]) {
    const text = renderHud({
      session: {
        agent_state: 'working',
        model: { display_name: 'Gemini 4 Argon (Medium)' },
        workspace: { project_dir: '/x/我的项目' },
        terminal_width: width,
        context_window: { used_percentage: 50, total_input_tokens: 1000 },
        quota: { weekly: { remaining_fraction: 0.5, reset_in_seconds: 560580 } },
      },
      config: resolveConfig({ color: false, locale: 'zh-CN' }),
      git: { kind: 'git', branch: '功能/状态栏宽度修复', dirty: true, files: 3, ahead: 0, behind: 0, stash: 0 },
      env: {},
    });
    for (const line of text.split('\n')) {
      assert.ok(displayWidth(line) <= width, `${width}: ${line} (${displayWidth(line)})`);
    }
  }
});

test('payload escapes cannot reach the terminal', () => {
  const text = renderHud({
    session: {
      agent_state: 'idle',
      model: { display_name: 'M\x1b[31mRED\x1b]8;;https://example.invalid\x07link' },
      workspace: { project_dir: '/x/proj\nINJECTED' },
      terminal_width: 120,
    },
    config: resolveConfig({ color: false }),
    git: { kind: 'git', branch: 'b\x1b[2Jcleared', dirty: false },
    env: {},
  });
  assert.doesNotMatch(text, /\x1b/);
  assert.doesNotMatch(text, /\x07/);
  assert.equal(text.split('\n').length, 2);
  assert.match(stripAnsi(text), /proj INJECTED/);
});
