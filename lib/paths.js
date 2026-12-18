import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function homeDir(env = process.env) {
  if (env.GRAVITY_HUD_HOME) return env.GRAVITY_HUD_HOME;
  return os.homedir();
}

// A relative XDG_CONFIG_HOME or APPDATA is not a location, it is a
// mistake: honoring it put the config and the cache (transcript path,
// todo titles, pace samples) under whatever directory agy happened to
// run in, where they could be committed with the project. The XDG spec
// says relative paths are to be ignored; APPDATA gets the same rule, so
// both fall back to the home-based default. The explicit
// GRAVITY_HUD_* overrides above stay as given.
function absoluteEnvDir(value, platform) {
  if (typeof value !== 'string') return '';
  const dir = value.trim();
  if (!dir) return '';
  const isAbsolute = platform === 'win32'
    ? path.win32.isAbsolute(dir)
    : path.posix.isAbsolute(dir);
  return isAbsolute ? dir : '';
}

export function configDir(env = process.env) {
  if (env.GRAVITY_HUD_CONFIG_DIR) return env.GRAVITY_HUD_CONFIG_DIR;
  const home = homeDir(env);
  const platform = env.GRAVITY_HUD_PLATFORM || process.platform;
  const xdg = !env.GRAVITY_HUD_HOME && platform !== 'win32'
    ? absoluteEnvDir(env.XDG_CONFIG_HOME, platform)
    : '';
  if (xdg) return path.join(xdg, 'gravity-hud');
  if (platform === 'win32') {
    const appData = !env.GRAVITY_HUD_HOME ? absoluteEnvDir(env.APPDATA, platform) : '';
    const base = appData || path.join(home, 'AppData', 'Roaming');
    return path.join(base, 'gravity-hud');
  }
  return path.join(home, '.config', 'gravity-hud');
}

export function cacheDir(env = process.env) {
  if (env.GRAVITY_HUD_CACHE_DIR) return env.GRAVITY_HUD_CACHE_DIR;
  return path.join(configDir(env), 'cache');
}

export function settingsPath(env = process.env) {
  return path.join(homeDir(env), '.gemini', 'antigravity-cli', 'settings.json');
}

export function installDir(env = process.env) {
  return path.join(homeDir(env), '.gemini', 'antigravity-cli', 'gravity-hud');
}

export function packageRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}
