import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../lib/version.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin', 'gravity-hud.js');
const session = readFileSync(path.join(root, 'fixtures', 'session.json'));
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

function isolatedEnv() {
  const home = mkdtempSync(path.join(tmpdir(), 'gravity-hud-cli-'));
  return {
    home,
    env: {
      ...process.env,
      GRAVITY_HUD_HOME: home,
      GRAVITY_HUD_CONFIG_DIR: path.join(home, 'config'),
      GRAVITY_HUD_CACHE_DIR: path.join(home, 'cache'),
    },
  };
}

function run(args, { input, env } = {}) {
  return spawnSync(process.execPath, [bin, ...args], {
    input,
    encoding: 'utf8',
    env,
    cwd: root,
  });
}

test('version matches package.json', () => {
  assert.equal(VERSION, pkg.version);
  const result = run(['--version'], { env: process.env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, new RegExp(pkg.version.replace(/\./g, '\\.')));
});

test('stdin render exits 0 and hides the email', () => {
  const { home, env } = isolatedEnv();
  try {
    const result = run([], { input: session, env });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Gemini 4 Argon/);
    assert.match(result.stdout, /14%/);
    assert.match(result.stdout, /94%/);
    assert.doesNotMatch(result.stdout, /developer@example.com/);
    assert.doesNotMatch(result.stderr, /developer@example.com/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('preview full preset stays inside the sample width', () => {
  const result = run(['preview', '--preset', 'full', '--width', '100', '--no-color'], { env: process.env });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /todos 2\/5/);
  assert.doesNotMatch(result.stdout, /developer@example.com/);
  for (const line of result.stdout.split(/\r?\n/)) {
    if (!line) continue;
    assert.ok([...line].length <= 100, line);
  }
});

test('render --preset full uses the antigravity-cli transcript', () => {
  const { home, env } = isolatedEnv();
  try {
    const id = '51b46fa2-297a-491e-8dfc-5220ebd0ea27';
    const cliFile = path.join(home, '.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
    mkdirSync(path.dirname(cliFile), { recursive: true });
    copyFileSync(path.join(root, 'fixtures', 'transcript-signed-in.jsonl'), cliFile);
    const payload = JSON.parse(readFileSync(path.join(root, 'fixtures', 'session-signed-in.json'), 'utf8'));
    payload.transcript_path = path.join(home, '.gemini', 'antigravity', 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
    payload.workspace.project_dir = home;
    payload.workspace.current_dir = home;
    const full = run(['--preset', 'full', '--no-color'], { input: JSON.stringify(payload), env });
    assert.equal(full.status, 0, full.stderr);
    assert.match(full.stdout, /todos 2\/2/);
    assert.match(full.stdout, /sub 2 done/);
    assert.match(full.stdout, /run_command python3/);
    assert.doesNotMatch(full.stdout, /update_steps|Keep the report short/);
    const compact = run(['--no-color'], { input: JSON.stringify(payload), env });
    assert.equal(compact.status, 0, compact.stderr);
    assert.doesNotMatch(compact.stdout, /todos 2\/2/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('render --preset line is one row, and a saved line preset yields to --preset compact', () => {
  const { home, env } = isolatedEnv();
  const lines = (result) => result.stdout.trim().split(/\r?\n/).filter(Boolean);
  try {
    const line = run(['--preset', 'line', '--no-color'], { input: session, env });
    assert.equal(line.status, 0, line.stderr);
    assert.equal(lines(line).length, 1, line.stdout);
    assert.match(line.stdout, /ctx .*14%/);
    assert.match(line.stdout, /week .*94%/);

    const configDir = env.GRAVITY_HUD_CONFIG_DIR;
    mkdirSync(configDir, { recursive: true });
    writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({ preset: 'line' }));
    const saved = run(['--no-color'], { input: session, env });
    assert.equal(lines(saved).length, 1, saved.stdout);
    const compact = run(['--preset', 'compact', '--no-color'], { input: session, env });
    assert.equal(lines(compact).length, 2, compact.stdout);

    // An explicit layout is a separate choice from the preset: a non-line
    // preset flag must not silently stack it back up.
    writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({ preset: 'compact', layout: 'line' }));
    const full = run(['--preset', 'full', '--no-color'], { input: session, env });
    assert.equal(lines(full).length, 1, full.stdout);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('install previews a sample and tells you how to uninstall', () => {
  const { home, env } = isolatedEnv();
  try {
    const result = run(['install', '--dry-run'], { env });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Preview:/);
    assert.match(result.stdout, /Uninstall: gravity-hud uninstall/);
    assert.match(result.stdout, /TOOL|READY/);
    const doctor = run(['doctor'], { env });
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.match(doctor.stdout, /launcher missing/);
    assert.match(doctor.stdout, /settings not configured/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('doctor names a dead settings target and an unrunnable launcher', () => {
  const { home, env } = isolatedEnv();
  try {
    const agyDir = path.join(home, '.gemini', 'antigravity-cli');
    const installDir = path.join(agyDir, 'gravity-hud');
    mkdirSync(installDir, { recursive: true });
    const launcherName = process.platform === 'win32' ? 'statusline.cmd' : 'statusline.sh';
    const launcher = path.join(installDir, launcherName);
    writeFileSync(launcher, '#!/bin/sh\necho hi\n');
    if (process.platform !== 'win32') chmodSync(launcher, 0o644);
    const writeSettings = (command) => writeFileSync(
      path.join(agyDir, 'settings.json'),
      JSON.stringify({ statusLine: { type: 'command', command } }),
    );
    // Settings still name gravity-hud, but the path they point at is
    // gone and the installed launcher lost its executable bit: doctor
    // used to report both as healthy while nothing could run.
    writeSettings(`~/.gemini/antigravity-cli/gravity-hud-old/${launcherName}`);
    let doctor = run(['doctor'], { env });
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.match(doctor.stdout, /settings gravity-hud \(command target missing\)/);
    if (process.platform !== 'win32') {
      assert.match(doctor.stdout, /launcher not executable/);
    }
    // The command install actually writes, with a runnable launcher.
    writeSettings(`~/.gemini/antigravity-cli/gravity-hud/${launcherName}`);
    if (process.platform !== 'win32') chmodSync(launcher, 0o755);
    doctor = run(['doctor'], { env });
    assert.match(doctor.stdout, /settings gravity-hud\n/);
    assert.match(doctor.stdout, /launcher ok/);
    // A working launcher at a custom path is named as custom, not dead;
    // a command that merely mentions gravity-hud is another command.
    const custom = path.join(home, 'my-gravity-hud', launcherName);
    mkdirSync(path.dirname(custom), { recursive: true });
    writeFileSync(custom, '#!/bin/sh\necho hi\n');
    writeSettings(custom);
    doctor = run(['doctor'], { env });
    assert.match(doctor.stdout, /settings gravity-hud \(custom launcher path\)/);
    writeSettings('echo gravity-hud');
    doctor = run(['doctor'], { env });
    assert.match(doctor.stdout, /settings other command/);
    // A directory where the launcher should be is not a launcher.
    rmSync(launcher);
    mkdirSync(launcher);
    doctor = run(['doctor'], { env });
    assert.match(doctor.stdout, /launcher not a file/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('broken stdin still prints a line and exits 0', () => {
  const { home, env } = isolatedEnv();
  try {
    const result = run([], { input: '{', env });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /READY|gravity-hud/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('equals-form flags work, and bad flag values are named instead of defaulted', () => {
  const { home, env } = isolatedEnv();
  try {
    const line = run(['preview', '--preset=line', '--width=100', '--no-color'], { env });
    assert.equal(line.status, 0, line.stderr);
    assert.equal(line.stdout.trim().split(/\r?\n/).filter(Boolean).length, 1, line.stdout);

    // Each of these used to exit 0 on a silently substituted default (or
    // swallow a flag the command does not use), so the output looked like
    // success while doing something other than what was typed.
    const bad = [
      [['preview', '--preset'], /--preset needs a value/],
      [['preview', '--preset='], /--preset needs a value/],
      [['--preset', '--no-color'], /--preset needs a value/],
      [['preview', '--width', 'abc'], /--width must be a positive whole number/],
      [['preview', '--width=0'], /--width must be a positive whole number/],
      [['preview', '--width', '40.5'], /--width must be a positive whole number/],
      [['doctor', '--preset', 'bogus'], /unknown preset "bogus"/],
      [['preview', '--force'], /--force does not apply to "preview"/],
      [['uninstall', '--preset', 'full', '--dry-run'], /--preset does not apply to "uninstall"/],
      [['install', '--width', '80', '--dry-run'], /--width does not apply to "install"/],
    ];
    for (const [args, pattern] of bad) {
      const result = run(args, { input: '{}', env });
      assert.equal(result.status, 1, `${args.join(' ')}: ${result.stdout} ${result.stderr}`);
      assert.match(result.stderr, pattern, args.join(' '));
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
