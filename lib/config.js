import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseJsonText } from './format.js';
import { knownLocale, normalizeLocale } from './locale.js';
import { COLOR_CODE, THEMES } from './theme.js';

export const SEGMENT_KEYS = [
  'model',
  'project',
  'git',
  'agent',
  'context',
  'quota',
  'mode',
  'sandbox',
  'tasks',
  'tools',
  'subagents',
  'todos',
  'cost',
  'duration',
  'pace',
];

const COMPACT = {
  model: true,
  project: true,
  git: true,
  agent: true,
  context: true,
  quota: true,
  mode: true,
  sandbox: true,
  tasks: true,
  tools: false,
  subagents: false,
  todos: false,
  cost: false,
  duration: false,
  pace: false,
};

export const PRESETS = {
  minimal: {
    ...COMPACT,
    project: false,
    mode: false,
    sandbox: false,
    tasks: false,
  },
  compact: { ...COMPACT },
  full: {
    ...COMPACT,
    tools: true,
    subagents: true,
    todos: true,
    cost: true,
    duration: true,
    pace: true,
  },
  line: { ...COMPACT, pace: true },
};

// The enum values in the config file are typed by hand, so their
// spellings vary the way hand-typed values do: `Full`, `Dawn`,
// `zh-cn`, `"True"`. Every one of those used to miss the exact-match
// lookup and silently fall back to the default -- compact preset,
// gravity theme, English labels -- while doctor reported the value
// as unknown. Case and padding do not change which value was meant,
// so canonicalize before lookup; a genuinely unknown name still
// falls back and is still named by doctor.
function canonical(value, allowed) {
  if (typeof value !== 'string') return '';
  const key = value.trim().toLowerCase();
  return allowed.includes(key) ? key : '';
}

const TRI_STATE_WORDS = ['true', 'on', 'always', 'false', 'off', 'never', 'auto'];

function triState(value) {
  if (value === true) return true;
  if (value === false) return false;
  const word = canonical(value, TRI_STATE_WORDS);
  if (word === 'true' || word === 'on' || word === 'always') return true;
  if (word === 'false' || word === 'off' || word === 'never') return false;
  return 'auto';
}

// A name like "constructor" or "toString" is inherited from
// Object.prototype, so a plain `PRESETS[name]` lookup calls it a real
// preset/theme: the segments spread to {}, doctor reported the config
// ok, and a "constructor" theme crashed the render on structuredClone.
// Only own keys count, everywhere a user-supplied name is looked up.
export function isPresetName(name) {
  return typeof name === 'string'
    && Object.prototype.hasOwnProperty.call(PRESETS, name);
}

export function normalizePresetName(name) {
  return canonical(name, Object.keys(PRESETS));
}

export function defaultConfig(preset = 'compact') {
  const name = normalizePresetName(preset) || 'compact';
  return {
    preset: name,
    theme: 'gravity',
    ascii: 'auto',
    color: 'auto',
  };
}

function isPresetSnapshot(segments) {
  const keys = Object.keys(segments);
  if (!keys.length || keys.some((key) => !SEGMENT_KEYS.includes(key))) return false;
  return Object.values(PRESETS).some((preset) => SEGMENT_KEYS.every((key) => segments[key] === preset[key]));
}

export function resolveConfig(user) {
  const raw = user && typeof user === 'object' && !Array.isArray(user) ? user : {};
  const preset = normalizePresetName(raw.preset) || 'compact';
  const segments = { ...PRESETS[preset] };
  const rawSegments = raw.segments;
  if (rawSegments && typeof rawSegments === 'object' && !Array.isArray(rawSegments) && !isPresetSnapshot(rawSegments)) {
    for (const key of SEGMENT_KEYS) {
      if (typeof rawSegments[key] === 'boolean') segments[key] = rawSegments[key];
    }
  }
  let barWidth = 0;
  const bars = raw.bars;
  if (bars && typeof bars === 'object' && Number.isFinite(bars.width)) barWidth = bars.width;
  if (Number.isFinite(raw.barWidth)) barWidth = raw.barWidth;
  let gitTimeoutMs = 180;
  if (Number.isFinite(raw.gitTimeoutMs)) {
    gitTimeoutMs = Math.min(2000, Math.max(50, raw.gitTimeoutMs));
  }
  let layout = 'stacked';
  const layoutName = canonical(raw.layout, ['line', 'stacked']);
  if (layoutName) layout = layoutName;
  else if (preset === 'line') layout = 'line';
  return {
    preset,
    theme: canonical(raw.theme, Object.keys(THEMES)) || 'gravity',
    ascii: triState(raw.ascii),
    color: triState(raw.color),
    segments,
    layout,
    barWidth,
    gitTimeoutMs,
    colors: raw.colors && typeof raw.colors === 'object' ? raw.colors : {},
    glyphs: canonical(raw.glyphs, ['text', 'nerd', 'auto']) || 'text',
    locale: normalizeLocale(raw.locale),
  };
}

export function loadConfig(dir) {
  try {
    const parsed = parseJsonText(readFileSync(path.join(dir, 'config.json'), 'utf8'));
    return resolveConfig(parsed);
  } catch {
    return resolveConfig({});
  }
}

const KNOWN_KEYS = [
  'preset', 'segments', 'bars', 'barWidth', 'gitTimeoutMs', 'layout',
  'theme', 'ascii', 'color', 'colors', 'glyphs', 'locale',
];

function editDistance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return rows[a.length][b.length];
}

function suggestion(key, known) {
  let best = '';
  let bestDistance = 3;
  for (const candidate of known) {
    const distance = editDistance(key.toLowerCase(), candidate.toLowerCase());
    if (distance < bestDistance) { best = candidate; bestDistance = distance; }
  }
  return best ? ` (did you mean "${best}"?)` : '';
}

function shown(value) {
  const text = JSON.stringify(value);
  return text && text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

// resolveConfig never throws: a typo silently falls back to defaults, which
// is right for a status line but leaves the user guessing why nothing
// changed. doctor surfaces these instead.
export function configIssues(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return ['config root must be a JSON object'];
  }
  const issues = [];
  for (const key of Object.keys(raw)) {
    if (!KNOWN_KEYS.includes(key)) issues.push(`unknown key "${key}"${suggestion(key, KNOWN_KEYS)}`);
  }
  if (raw.preset !== undefined && !normalizePresetName(raw.preset)) {
    issues.push(`unknown preset ${shown(raw.preset)} (expected ${Object.keys(PRESETS).join('|')})`);
  }
  if (raw.theme !== undefined && !canonical(raw.theme, Object.keys(THEMES))) {
    issues.push(`unknown theme ${shown(raw.theme)} (expected ${Object.keys(THEMES).join('|')})`);
  }
  if (raw.glyphs !== undefined && !canonical(raw.glyphs, ['text', 'nerd', 'auto'])) {
    issues.push(`unknown glyphs ${shown(raw.glyphs)} (expected text|nerd|auto)`);
  }
  if (raw.locale !== undefined && !knownLocale(raw.locale)) {
    issues.push(`unknown locale ${shown(raw.locale)} (expected en|zh-CN)`);
  }
  if (raw.layout !== undefined && !canonical(raw.layout, ['stacked', 'line'])) {
    issues.push(`unknown layout ${shown(raw.layout)} (expected stacked|line)`);
  }
  for (const key of ['ascii', 'color']) {
    if (raw[key] !== undefined && typeof raw[key] !== 'boolean'
      && !canonical(raw[key], TRI_STATE_WORDS)) {
      issues.push(`"${key}" must be true|false|auto, got ${shown(raw[key])}`);
    }
  }
  if (raw.segments !== undefined) {
    if (!raw.segments || typeof raw.segments !== 'object' || Array.isArray(raw.segments)) {
      issues.push('"segments" must be an object of true/false switches');
    } else {
      for (const [key, value] of Object.entries(raw.segments)) {
        if (!SEGMENT_KEYS.includes(key)) {
          issues.push(`unknown segment "${key}"${suggestion(key, SEGMENT_KEYS)}`);
        } else if (typeof value !== 'boolean') {
          issues.push(`segment "${key}" must be true or false, got ${shown(value)}`);
        }
      }
    }
  }
  // Values resolveConfig clamps or drops are named too: a barWidth of 100
  // renders 20, a negative one silently reverts to the automatic width,
  // and a gitTimeoutMs outside 50-2000 is clamped -- all while doctor
  // used to report the config as ok.
  const barWidthIssue = (label, value) => {
    if (!Number.isFinite(value)) return `"${label}" must be a number, got ${shown(value)}`;
    if (!Number.isInteger(value) || value < 4 || value > 20) {
      return `"${label}" must be an integer from 4 to 20, got ${shown(value)}`;
    }
    return '';
  };
  if (raw.barWidth !== undefined) {
    const issue = barWidthIssue('barWidth', raw.barWidth);
    if (issue) issues.push(issue);
  }
  if (raw.gitTimeoutMs !== undefined) {
    if (!Number.isFinite(raw.gitTimeoutMs)) {
      issues.push(`"gitTimeoutMs" must be a number, got ${shown(raw.gitTimeoutMs)}`);
    } else if (raw.gitTimeoutMs < 50 || raw.gitTimeoutMs > 2000) {
      issues.push(`"gitTimeoutMs" must be from 50 to 2000, got ${shown(raw.gitTimeoutMs)} (it is clamped)`);
    }
  }
  if (raw.bars !== undefined) {
    if (!raw.bars || typeof raw.bars !== 'object' || Array.isArray(raw.bars)) {
      issues.push('"bars" must be an object with a numeric "width"');
    } else {
      for (const key of Object.keys(raw.bars)) {
        if (key !== 'width') issues.push(`unknown key "bars.${key}"${suggestion(key, ['width'])}`);
      }
      if (raw.bars.width !== undefined) {
        const issue = barWidthIssue('bars.width', raw.bars.width);
        if (issue) issues.push(issue);
        if (raw.barWidth !== undefined) {
          issues.push('"barWidth" overrides "bars.width"; set only one');
        }
      } else if (!Object.keys(raw.bars).length) {
        issues.push('"bars" must be an object with a numeric "width"');
      }
    }
  }
  if (raw.colors !== undefined) {
    if (!raw.colors || typeof raw.colors !== 'object' || Array.isArray(raw.colors)) {
      issues.push('"colors" must be an object of color overrides');
    } else {
      const known = Object.keys(THEMES.gravity);
      for (const [key, value] of Object.entries(raw.colors)) {
        if (key === 'state') {
          issues.push('color "state" cannot be overridden; set the individual colors instead');
        } else if (!known.includes(key)) {
          issues.push(`unknown color "${key}"${suggestion(key, known)}`);
        } else if (typeof value !== 'string' || !COLOR_CODE.test(value)) {
          issues.push(`color "${key}" must be an ANSI code string like "95", got ${shown(value)}`);
        }
      }
    }
  }
  return issues;
}
