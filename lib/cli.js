import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PRESETS, isPresetName, normalizePresetName } from './config.js';
import { configIssues, loadConfig } from './config.js';
import { parseJsonText } from './format.js';
import { collectGit } from './git.js';
import { install, isOurCommand, uninstall } from './install.js';
import { observePace } from './pace.js';
import { cacheDir, configDir, homeDir, installDir, settingsPath } from './paths.js';
import { renderSample } from './preview.js';
import { renderHud } from './render.js';
import { parseSession, resolveTranscriptPath, scrub } from './session.js';
import { loadTranscript } from './transcript.js';
import { VERSION } from './version.js';

function readStdinText() {
  try {
    if (process.stdin.isTTY) return '';
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function parseFlags(argv) {
  const flags = {
    cmd: 'render',
    force: false,
    dryRun: false,
    preset: '',
    width: 0,
    ascii: false,
    noColor: false,
  };
  const args = argv.slice();
  if (args[0] === '--help' || args[0] === '-h') flags.cmd = 'help';
  else if (args[0] === '--version' || args[0] === '-v') flags.cmd = 'version';
  else if (args[0] && !args[0].startsWith('-')) flags.cmd = args.shift();
  const supplied = new Set();
  const usage = (message) => {
    const error = new Error(message);
    error.code = 'USAGE';
    throw error;
  };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    // Both `--preset line` and `--preset=line` are spellings people type;
    // the equals form used to be an unknown option, while a missing or
    // malformed value silently fell back to the default preset/width, so
    // the command looked like it worked and did something else.
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(0, eq) : arg;
    const inline = eq > 0 ? arg.slice(eq + 1) : null;
    const value = (flag) => {
      if (inline !== null) {
        if (!inline) usage(`${flag} needs a value`);
        return inline;
      }
      const next = args[i + 1];
      if (next === undefined || next.startsWith('-')) usage(`${flag} needs a value`);
      i += 1;
      return next;
    };
    if (name === '--force' && inline === null) { flags.force = true; supplied.add(name); }
    else if (name === '--dry-run' && inline === null) { flags.dryRun = true; supplied.add(name); }
    else if ((name === '--help' || name === '-h') && inline === null) flags.cmd = 'help';
    else if ((name === '--version' || name === '-v') && inline === null) flags.cmd = 'version';
    else if (name === '--ascii' && inline === null) { flags.ascii = true; supplied.add(name); }
    else if (name === '--no-color' && inline === null) { flags.noColor = true; supplied.add(name); }
    else if (name === '--preset') { flags.preset = value('--preset'); supplied.add(name); }
    else if (name === '--width') {
      const raw = value('--width');
      if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
        usage(`--width must be a positive whole number of columns, got "${raw}"`);
      }
      flags.width = Number(raw);
      supplied.add(name);
    } else {
      usage(`unknown option "${arg}"`);
    }
  }
  if (flags.preset) {
    // `--preset Full` means the full preset, the same spelling rule
    // the config file follows; canonicalize so install writes the
    // canonical name back into the config.
    const preset = normalizePresetName(flags.preset);
    if (!preset) usage(`unknown preset "${flags.preset}"`);
    flags.preset = preset;
  }
  // A flag the command does not use was silently swallowed, so
  // `doctor --preset bogus` and `preview --force` both exited 0 having
  // ignored what was typed. Name it instead.
  const allowedByCommand = {
    render: ['--preset', '--width', '--ascii', '--no-color'],
    statusline: ['--preset', '--width', '--ascii', '--no-color'],
    preview: ['--preset', '--width', '--ascii', '--no-color'],
    install: ['--preset', '--force', '--dry-run', '--ascii', '--no-color'],
    uninstall: ['--dry-run'],
    doctor: [],
  };
  const allowed = Object.prototype.hasOwnProperty.call(allowedByCommand, flags.cmd)
    ? allowedByCommand[flags.cmd]
    : undefined;
  if (allowed) {
    for (const flag of supplied) {
      if (!allowed.includes(flag)) usage(`${flag} does not apply to "${flags.cmd}"`);
    }
  }
  return flags;
}

function helpText() {
  return [
    `gravity-hud ${VERSION}`,
    '',
    'Real-time status line for the Antigravity CLI (agy).',
    '',
    'Usage:',
    '  gravity-hud                 Render a status line from session JSON on stdin',
    '  gravity-hud install         Wire ~/.gemini/antigravity-cli/settings.json',
    '  gravity-hud uninstall       Remove the status line and installed files',
    '  gravity-hud preview         Render the bundled sample',
    '  gravity-hud doctor          Local environment check',
    '',
    'Options:',
    '  --preset minimal|compact|full|line',
    '  --force                     Replace an existing status line command',
    '  --dry-run                   Show install or uninstall actions without writing',
    '  --width <columns>           Preview width',
    '  --ascii                     ASCII bars',
    '  --no-color                  Disable ANSI color',
    '',
    'The account email in the session JSON is never printed.',
  ].join('\n');
}

function printResult(lines) {
  process.stdout.write(`${lines.filter(Boolean).join('\n')}\n`);
}

function renderCommand(env, flags) {
  if (flags.preset && !isPresetName(flags.preset)) {
    process.stderr.write(`unknown preset "${flags.preset}"\n`);
    return 1;
  }
  const { session, redact } = parseSession(readStdinText());
  let config = loadConfig(configDir(env));
  if (flags.preset) {
    // The line preset is a layout, not just a segment set: swapping only
    // the segments left `--preset line` rendering two stacked rows, and a
    // saved line preset kept one row under `--preset compact`. An explicit
    // layout in the config still wins over a non-line preset flag.
    const layout = flags.preset === 'line'
      ? 'line'
      : (config.preset === 'line' ? 'stacked' : config.layout);
    config = {
      ...config,
      preset: flags.preset,
      segments: { ...PRESETS[flags.preset] },
      layout,
    };
  }
  if (flags.ascii) config = { ...config, ascii: true };
  if (flags.noColor) config = { ...config, color: false };
  if (Number.isFinite(flags.width) && flags.width > 0) session.terminal_width = flags.width;
  const git = collectGit(session, config);
  const pace = config.segments.pace
    ? observePace({ file: path.join(cacheDir(env), 'pace.json'), quota: session.quota })
    : null;
  let transcript = null;
  if (config.segments.tools || config.segments.todos || config.segments.duration) {
    const file = resolveTranscriptPath(session, env);
    if (file) transcript = loadTranscript(file, cacheDir(env));
  }
  // `--ascii` is a per-instance choice and outranks an inherited
  // GRAVITY_HUD_ASCII=0, which now overrides the config file.
  const renderEnv = flags.ascii ? { ...env, GRAVITY_HUD_ASCII: '1' } : env;
  const text = scrub(renderHud({ session, config, git, transcript, env: renderEnv, pace }), redact);
  process.stdout.write(`${text}\n`);
  return 0;
}

function commandTarget(command, env) {
  // The launcher path a statusLine command actually points at, with the
  // home spellings install writes (~/...) and shells accept expanded.
  // Quoted paths and a wrapping interpreter (`bash ~/.../statusline.sh`)
  // still name the same file.
  const tokens = [...command.matchAll(/"([^"]+)"|'([^']+)'|(\S+)/g)]
    .map((match) => match[1] || match[2] || match[3]);
  const token = tokens.find((part) => /statusline\.(sh|cmd)$/i.test(part));
  if (!token) return '';
  const home = homeDir(env);
  const expanded = token
    .replace(/^~(?=[\\/]|$)/, home)
    .replace(/^\$\{?HOME\}?(?=[\\/]|$)/, home)
    .replace(/^%USERPROFILE%(?=[\\/]|$)/i, home);
  return path.resolve(expanded);
}

function doctorLines(env) {
  const cfg = `${configDir(env)}/config.json`.replace(/\\/g, '/');
  const settings = settingsPath(env);
  const launcherName = process.platform === 'win32' ? 'statusline.cmd' : 'statusline.sh';
  const launcher = path.join(installDir(env), launcherName);
  let status = 'not configured';
  if (existsSync(settings)) {
    try {
      const value = parseJsonText(readFileSync(settings, 'utf8'));
      const command = value && value.statusLine && value.statusLine.command;
      if (isOurCommand(command)) {
        // Naming gravity-hud is not the same as pointing at a launcher
        // that exists: a moved or deleted install used to read as
        // healthy here while agy ran a dead path every turn.
        const target = commandTarget(command, env);
        if (!target || !existsSync(target)) {
          status = 'gravity-hud (command target missing)';
        } else if (target !== path.resolve(launcher)) {
          status = 'gravity-hud (custom launcher path)';
        } else {
          status = 'gravity-hud';
        }
      } else if (typeof command === 'string'
        && /^"?gravity-hud(\.(cmd|exe))?"?(\s|$)/.test(command.trim())) {
        status = 'gravity-hud';
      } else if (command) status = 'other command';
      else status = 'no command';
    } catch {
      status = 'invalid JSON (not modified)';
    }
  }
  const configFile = path.join(configDir(env), 'config.json');
  let configStatus = 'missing';
  let issues = [];
  if (existsSync(configFile)) {
    try {
      issues = configIssues(parseJsonText(readFileSync(configFile, 'utf8')));
      configStatus = issues.length ? `${issues.length} issue${issues.length === 1 ? '' : 's'}` : 'ok';
    } catch {
      configStatus = 'invalid JSON (defaults in use)';
    }
  }
  const git = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  // Existence is not runnability: a launcher copied without its
  // executable bit (or replaced by a directory) exists and still never
  // runs, so doctor used to call that state ok.
  let launcherStatus = 'missing';
  try {
    const stat = statSync(launcher);
    if (!stat.isFile()) launcherStatus = 'not a file';
    else if (process.platform !== 'win32' && !(stat.mode & 0o111)) launcherStatus = 'not executable';
    else launcherStatus = 'ok';
  } catch {
    launcherStatus = 'missing';
  }
  const nodeMajor = Number(String(process.versions.node).split('.')[0]);
  return [
    `gravity-hud ${VERSION}`,
    `node ${process.version}${nodeMajor < 18 ? ' (need 18+)' : ''}`,
    `platform ${process.platform}`,
    `config ${configStatus} ${cfg}`,
    ...issues.map((issue) => `  config issue: ${issue}`),
    `settings ${status}`,
    `launcher ${launcherStatus}`,
    `git ${git.status === 0 ? 'ok' : 'not found'}`,
    'network disabled',
    'email hidden',
  ];
}

export function main(argv = process.argv.slice(2), env = process.env) {
  let flags;
  try {
    flags = parseFlags(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n${helpText()}\n`);
    return 1;
  }
  try {
    if (flags.cmd === 'help') {
      printResult([helpText()]);
      return 0;
    }
    if (flags.cmd === 'version') {
      printResult([VERSION]);
      return 0;
    }
    if (flags.cmd === 'preview') {
      const preset = flags.preset || 'compact';
      if (!isPresetName(preset)) {
        process.stderr.write(`unknown preset "${preset}"\n`);
        return 1;
      }
      const sampleEnv = flags.noColor ? { ...env, NO_COLOR: '1' } : env;
      const sample = renderSample({
        preset,
        width: Number.isFinite(flags.width) && flags.width > 0 ? flags.width : 100,
        color: !flags.noColor,
        ascii: flags.ascii,
        env: sampleEnv,
      });
      process.stderr.write('preview uses fixtures/session.json with sample git main*\n');
      process.stdout.write(`${scrub(sample.text, sample.redact)}\n`);
      return 0;
    }
    if (flags.cmd === 'doctor') {
      printResult(doctorLines(env));
      return 0;
    }
    if (flags.cmd === 'install') {
      if (flags.preset && !isPresetName(flags.preset)) {
        process.stderr.write(`unknown preset "${flags.preset}"\n`);
        return 1;
      }
      const result = install({
        env,
        dryRun: flags.dryRun,
        force: flags.force,
        preset: flags.preset,
        configDir: configDir(env),
        platform: env.GRAVITY_HUD_PLATFORM || process.platform,
      });
      const sample = renderSample({
        preset: flags.preset || 'compact',
        width: 80,
        color: !flags.noColor,
        ascii: flags.ascii,
        env,
      });
      printResult([
        flags.dryRun ? 'dry-run: settings.json would be updated' : `status line -> ${result.command}`,
        flags.dryRun ? `dry-run: ${result.settings}` : `settings -> ${result.settings}`,
        result.backup ? `backup -> ${result.backup}` : '',
        result.config ? `config -> ${result.config}` : '',
        'Preview:',
        scrub(sample.text, sample.redact),
        'Uninstall: gravity-hud uninstall',
        'Restart agy. The account email is never printed.',
      ]);
      return 0;
    }
    if (flags.cmd === 'uninstall') {
      const result = uninstall({ env, dryRun: flags.dryRun });
      printResult([
        result.removedCommand
          ? (flags.dryRun ? 'dry-run: would remove the gravity-hud status line' : 'removed the gravity-hud status line')
          : 'settings.json does not use gravity-hud',
        result.restored ? 'restored the previous statusLine value' : '',
        flags.dryRun ? `dry-run: would delete ${result.dest}` : `deleted ${result.dest}`,
      ]);
      return 0;
    }
    if (flags.cmd === 'render' || flags.cmd === 'statusline') return renderCommand(env, flags);
    process.stderr.write(`unknown command "${flags.cmd}"\n${helpText()}\n`);
    return 1;
  } catch (error) {
    const rendering = !flags || flags.cmd === 'render' || flags.cmd === 'statusline';
    if (rendering) {
      process.stdout.write('gravity-hud\n');
      return 0;
    }
    process.stderr.write(`${error && error.message ? error.message : 'gravity-hud failed'}\n`);
    return error && error.code === 'FOREIGN' ? 2 : 1;
  }
}
