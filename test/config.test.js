import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configIssues } from '../lib/config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin', 'gravity-hud.js');

test('a valid config has no issues', () => {
  assert.deepEqual(configIssues({
    preset: 'full',
    theme: 'dawn',
    glyphs: 'nerd',
    locale: 'zh-CN',
    layout: 'line',
    ascii: 'auto',
    color: true,
    segments: { quota: false },
    barWidth: 12,
    gitTimeoutMs: 300,
    colors: { accent: '35' },
  }), []);
  assert.deepEqual(configIssues({}), []);
});

test('typos and bad values are named, with a suggestion', () => {
  const issues = configIssues({
    presets: 'full',
    preset: 'ful',
    theme: 'gravty',
    locale: 'zh',
    segments: { quotas: false, cost: 'yes' },
    barWidth: 'wide',
  });
  assert.match(issues.join('\n'), /unknown key "presets" \(did you mean "preset"\?\)/);
  assert.match(issues.join('\n'), /unknown preset "ful"/);
  assert.match(issues.join('\n'), /unknown theme "gravty"/);
  assert.match(issues.join('\n'), /unknown locale "zh"/);
  assert.match(issues.join('\n'), /unknown segment "quotas" \(did you mean "quota"\?\)/);
  assert.match(issues.join('\n'), /segment "cost" must be true or false/);
  assert.match(issues.join('\n'), /"barWidth" must be a number/);
});

test('doctor reports config issues and invalid JSON instead of ok', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'gravity-hud-doctor-'));
  const configDir = path.join(home, 'config');
  mkdirSync(configDir, { recursive: true });
  const env = {
    ...process.env,
    GRAVITY_HUD_HOME: home,
    GRAVITY_HUD_CONFIG_DIR: configDir,
    GRAVITY_HUD_CACHE_DIR: path.join(home, 'cache'),
  };
  try {
    writeFileSync(path.join(configDir, 'config.json'), '{"presets":"full"}');
    let doctor = spawnSync(process.execPath, [bin, 'doctor'], { encoding: 'utf8', env, cwd: root });
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.match(doctor.stdout, /config 1 issue /);
    assert.match(doctor.stdout, /config issue: unknown key "presets"/);

    writeFileSync(path.join(configDir, 'config.json'), '{');
    doctor = spawnSync(process.execPath, [bin, 'doctor'], { encoding: 'utf8', env, cwd: root });
    assert.match(doctor.stdout, /config invalid JSON \(defaults in use\)/);

    writeFileSync(path.join(configDir, 'config.json'), '{"preset":"full"}');
    doctor = spawnSync(process.execPath, [bin, 'doctor'], { encoding: 'utf8', env, cwd: root });
    assert.match(doctor.stdout, /config ok /);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
