import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PRESETS, resolveConfig } from '../lib/config.js';
import {
  MAX_SAMPLES,
  formatPace,
  observePace,
  projectPace,
} from '../lib/pace.js';
import { renderHud } from '../lib/render.js';

const RESET = 1_800_000_000_000;

function row(seconds, remaining) {
  return { t: RESET - 10_800_000 + seconds * 1000, r: remaining, reset: RESET };
}

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

test('a straight burn names the run-out time when it is before the reset', () => {
  const now = row(1200, 40).t;
  const pace = projectPace([row(0, 50), row(600, 45), row(1200, 40)], {
    now,
    remaining: 40,
    resetAt: RESET,
  });
  assert.equal(pace.kind, 'exhaust');
  assert.equal(Math.round(pace.seconds), 4800);
  assert.equal(formatPace(pace), 'pace limit in ~1h20m, before reset');
  assert.equal(formatPace(pace, { compact: true }), '~1h20m');
});

test('a slower burn reports the percent left at reset', () => {
  const now = row(1200, 78).t;
  const resetAt = now + 7200 * 1000;
  const samples = [row(0, 80), row(600, 79), row(1200, 78)].map((sample) => ({ ...sample, reset: resetAt }));
  const pace = projectPace(samples, {
    now,
    remaining: 78,
    resetAt,
  });
  assert.equal(pace.kind, 'track');
  assert.equal(Math.round(pace.left), 66);
  assert.equal(formatPace(pace), 'on track, ~66% left');
  assert.equal(formatPace(pace, { compact: true }), '~66% left');
});

test('too few samples or too short a span produce no number', () => {
  const now = row(1200, 40).t;
  assert.equal(projectPace([row(0, 50), row(1200, 40)], { now, remaining: 40, resetAt: RESET }), null);
  const short = row(300, 48).t;
  assert.equal(projectPace([row(0, 50), row(150, 49), row(300, 48)], {
    now: short,
    remaining: 48,
    resetAt: RESET,
  }), null);
  assert.equal(formatPace(null), '');
});

test('samples from a previous reset window are ignored', () => {
  const now = row(1200, 40).t;
  const stale = [row(0, 50), row(600, 45), row(1200, 40)].map((sample) => ({
    ...sample,
    reset: RESET - 3_600_000,
  }));
  assert.equal(projectPace(stale, { now, remaining: 40, resetAt: RESET }), null);
});

test('a flat or rising series does not invent a run-out time', () => {
  const now = row(1200, 50).t;
  const flat = projectPace([row(0, 50), row(600, 50), row(1200, 50)], {
    now,
    remaining: 50,
    resetAt: RESET,
  });
  assert.deepEqual(flat, { kind: 'track', left: 50 });
  const rising = projectPace([row(0, 40), row(600, 50), row(1200, 60)], {
    now: row(1200, 60).t,
    remaining: 60,
    resetAt: RESET,
  });
  assert.equal(rising.kind, 'track');
  assert.equal(rising.left, 60);
});

test('observePace throttles writes, bounds the file, and skips a new window', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gravity-pace-'));
  const file = path.join(dir, 'pace.json');
  try {
    const quota = (remaining, resetSeconds) => ({
      weekly: { remaining_fraction: remaining / 100, reset_in_seconds: resetSeconds },
    });
    const start = 1_700_000_000_000;
    observePace({ file, quota: quota(50, 10_800), now: start });
    observePace({ file, quota: quota(50, 10_800), now: start + 1000 });
    let saved = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(saved.buckets.weekly.length, 1);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);

    assert.equal(observePace({ file, quota: quota(45, 10_200), now: start + 600_000 }), null);
    observePace({ file, quota: quota(40, 9600), now: start + 1_200_000 });
    const forecast = observePace({ file, quota: quota(40, 9600), now: start + 1_200_000 + 1000 });
    assert.equal(forecast.kind, 'exhaust');
    assert.equal(Math.round(forecast.seconds), 4800);

    const resetAt = start + 10_800_000;
    for (let i = 0; i < 60; i += 1) {
      const now = start + 1_300_000 + i * 31_000;
      observePace({
        file,
        quota: quota(40 - i * 0.1, Math.round((resetAt - now) / 1000)),
        now,
      });
    }
    saved = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(saved.buckets.weekly.length, MAX_SAMPLES);

    const fresh = observePace({ file, quota: quota(90, 20_000), now: start + 4_000_000 });
    assert.equal(fresh, null);
    saved = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(saved.buckets.weekly.length, 1);
    assert.ok(saved.buckets.weekly[0].r > 80);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the forecast names its quota instead of riding on the lowest one', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gravity-pace-'));
  const file = path.join(dir, 'pace.json');
  try {
    // Daily sorts first (least remaining) but sends no reset time, so only
    // weekly can be forecast. The chip used to print weekly's run-out
    // right after daily's percent, as if daily were about to exhaust.
    const quota = (weekly, resetSeconds) => ({
      daily: { remaining_fraction: 0.1 },
      weekly: { remaining_fraction: weekly / 100, reset_in_seconds: resetSeconds },
    });
    const start = 1_700_000_000_000;
    observePace({ file, quota: quota(50, 10_800), now: start });
    observePace({ file, quota: quota(45, 10_200), now: start + 600_000 });
    const pace = observePace({ file, quota: quota(40, 9600), now: start + 1_200_000 });
    assert.equal(pace.kind, 'exhaust');
    assert.equal(pace.quotaId, 'weekly');

    const session = (width) => ({
      quota: quota(40, 9600),
      terminal_width: width,
      context_window: { used_percentage: 20 },
    });
    const wide = stripAnsi(renderHud({
      session: session(140),
      config: resolveConfig({ preset: 'full', color: false }),
      env: {},
      now: start + 1_200_000,
      pace,
    }));
    assert.match(wide, /week .*40%.*pace limit in ~1h20m/);
    assert.doesNotMatch(wide, /day .*10% · pace limit/);
    // Below 120 columns only daily is shown; the forecast stands alone
    // under its own quota label instead of attaching to daily.
    const narrow = stripAnsi(renderHud({
      session: session(80),
      config: resolveConfig({ preset: 'full', color: false }),
      env: {},
      now: start + 1_200_000,
      pace,
    }));
    assert.match(narrow, /day .*10% · week pace limit in ~1h20m/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a corrupt pace file is replaced and a symlink is left alone', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gravity-pace-'));
  const file = path.join(dir, 'pace.json');
  try {
    writeFileSync(file, '{not json');
    const now = 1_700_000_000_000;
    assert.equal(observePace({
      file,
      quota: { weekly: { remaining_fraction: 0.5, reset_in_seconds: 3600 } },
      now,
    }), null);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(saved.v, 1);
    assert.equal(saved.buckets.weekly.length, 1);

    if (process.platform !== 'win32') {
      const link = path.join(dir, 'linked.json');
      const target = path.join(dir, 'secret.txt');
      writeFileSync(target, 'keep');
      symlinkSync(target, link);
      observePace({
        file: link,
        quota: { weekly: { remaining_fraction: 0.4, reset_in_seconds: 3600 } },
        now: now + 60_000,
      });
      assert.equal(readFileSync(target, 'utf8'), 'keep');

      // A symlink planted at the predictable temp path must not be
      // written through either.
      const victim = path.join(dir, 'victim.txt');
      writeFileSync(victim, 'keep');
      symlinkSync(victim, `${file}.${process.pid}.tmp`);
      observePace({
        file,
        quota: { weekly: { remaining_fraction: 0.3, reset_in_seconds: 3600 } },
        now: now + 120_000,
      });
      assert.equal(readFileSync(victim, 'utf8'), 'keep');
      assert.equal(JSON.parse(readFileSync(file, 'utf8')).buckets.weekly.length, 2);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('existing configs keep their preset and gain pace only where the preset turns it on', () => {
  assert.equal(resolveConfig({ preset: 'compact' }).segments.pace, false);
  assert.equal(resolveConfig({ preset: 'full' }).segments.pace, true);
  assert.equal(resolveConfig({ preset: 'line' }).segments.pace, true);
  const savedFull = { ...PRESETS.full };
  delete savedFull.pace;
  const full = resolveConfig({ preset: 'full', segments: savedFull });
  assert.equal(full.segments.pace, true);
  assert.equal(full.segments.tools, true);
  const savedCompact = { ...PRESETS.compact };
  delete savedCompact.pace;
  const compact = resolveConfig({ preset: 'compact', segments: savedCompact });
  assert.equal(compact.segments.pace, false);
  assert.equal(compact.segments.tools, false);
});

test('the pace chip is long on full, short on line, and absent on compact', () => {
  const session = {
    quota: { weekly: { remaining_fraction: 0.4, reset_in_seconds: 10800 } },
    terminal_width: 140,
  };
  const full = stripAnsi(renderHud({
    session,
    config: resolveConfig({ preset: 'full', color: false }),
    env: {},
    pace: { kind: 'exhaust', seconds: 4800 },
  }));
  assert.match(full, /pace limit in ~1h20m, before reset/);
  const line = stripAnsi(renderHud({
    session,
    config: resolveConfig({ preset: 'line', color: false }),
    env: {},
    pace: { kind: 'track', left: 12 },
  }));
  assert.match(line, /~12% left/);
  assert.doesNotMatch(line, /on track/);
  assert.equal(line.split('\n').length, 1);
  const compact = stripAnsi(renderHud({
    session,
    config: resolveConfig({ preset: 'compact', color: false }),
    env: {},
    pace: { kind: 'exhaust', seconds: 4800 },
  }));
  assert.doesNotMatch(compact, /pace limit|~1h20m/);
});
