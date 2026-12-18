import { t } from './locale.js';

// JSON text that passed through a Windows editor or shell often starts
// with a UTF-8 byte order mark, which JSON.parse rejects outright. The
// settings reader already stripped it, but a BOM config silently fell
// back to defaults (doctor called it invalid JSON and a preset install
// refused to touch it) and a BOM session payload parsed as no session
// at all. Strip one leading BOM at every JSON entry point; anything
// else malformed still fails as before.
export function parseJsonText(text) {
  return JSON.parse(String(text).replace(/^\uFEFF/, ''));
}

export function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function formatPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  if (value > 0 && value < 0.5) return '<1%';
  if (value >= 99.5 && value < 100) return '>99%';
  return `${Math.round(value)}%`;
}

// One-decimal scaled form (`1.2m`), promoting when rounding carries
// into the next unit: 999,950,000 is `1b`, not `1000m` — the unit is
// chosen by the rounded value, not the raw one, or the chip prints a
// four-digit mantissa exactly at every boundary.
function scaledTenth(value, divisor, suffix, promoted) {
  const scaled = (value / divisor).toFixed(1);
  if (Number(scaled) >= 1000) return promoted;
  return `${scaled.replace(/\.0$/, '')}${suffix}`;
}

export function formatTokens(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '';
  if (value < 1000) return String(Math.round(value));
  if (value < 10000) {
    return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  if (value < 1000000) {
    const thousands = Math.round(value / 1000);
    return thousands >= 1000 ? '1m' : `${thousands}k`;
  }
  if (value < 1000000000) return scaledTenth(value, 1000000, 'm', '1b');
  if (value < 1000000000000) {
    return scaledTenth(value, 1000000000, 'b',
      value.toExponential(1).replace('e+', 'e'));
  }
  // Beyond a trillion the scaled form stops being short; keep the
  // chip bounded instead of printing a 16-digit mantissa.
  return value.toExponential(1).replace('e+', 'e');
}

// A remaining_amount is printed as sent while it is a plausible
// balance; a huge magnitude would otherwise print in full or as
// 1e+21 and eat the row.
export function formatAmount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '';
  if (value < 1000000000000) return String(value);
  return value.toExponential(1).replace('e+', 'e');
}

// A duration past a year is scaled the same way token counts are, so a
// bogus timestamp (a reset_time in the wrong unit, a transcript dated
// years back) prints bounded (`6.9y`, `1.0e12y`) instead of a five- or
// twelve-digit hour/day count that eats the row and reads as precise.
function formatYears(days) {
  const years = days / 365.25;
  if (years < 10) return `${years.toFixed(1).replace(/\.0$/, '')}y`;
  if (years < 1000) return `${Math.round(years)}y`;
  return `${years.toExponential(1).replace('e+', 'e')}y`;
}

export function formatAge(iso, now = Date.now()) {
  const start = Date.parse(iso);
  if (!Number.isFinite(start)) return '';
  // A start a little in the future is clock skew and reads as just
  // started; one far in the future is a wrong timestamp, and `0s`
  // would dress it up as a fresh session.
  if (start - now > 5 * 60 * 1000) return '';
  const seconds = Math.max(0, Math.round((now - start) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rem = minutes % 60;
    return rem ? `${hours}h${rem}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  if (days >= 365) return formatYears(days);
  const remHours = hours % 24;
  return remHours ? `${days}d${remHours}h` : `${days}d`;
}

export function formatReset(seconds, locale = 'en') {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '';
  if (seconds <= 0) return t('due', locale);
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  if (s < 600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem ? `${m}m${rem}s` : `${m}m`;
  }
  if (s < 3600) {
    // Rounding carries into the next unit here too: 59m30s is `1h`,
    // not `60m` (the unit was chosen before the value was rounded).
    const m = Math.round(s / 60);
    return m >= 60 ? '1h' : `${m}m`;
  }
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m ? `${h}h${m}m` : `${h}h`;
  }
  const d = Math.floor(s / 86400);
  if (d >= 365) return formatYears(d);
  const h = Math.floor((s % 86400) / 3600);
  return h ? `${d}d${h}h` : `${d}d`;
}

export function formatResetClock(seconds, now = Date.now(), timeZone) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds >= 86400) return '';
  const when = now + seconds * 1000;
  if (!Number.isFinite(when)) return '';
  try {
    const options = {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    };
    if (timeZone) options.timeZone = timeZone;
    const parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(new Date(when));
    const hour = parts.find((part) => part.type === 'hour')?.value;
    const minute = parts.find((part) => part.type === 'minute')?.value;
    if (!hour || !minute) return '';
    return `${hour}:${minute}`;
  } catch {
    return '';
  }
}

export function formatCost(cost) {
  if (!cost || typeof cost !== 'object') return '';
  const n = cost.total_usd;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '';
  const prefix = cost.estimated === true ? '~$' : '$';
  // Exact cents while the amount is plausible; past a million the
  // scaled form keeps the chip bounded instead of printing every digit
  // (or `1e+21` from toFixed) for a value that is wrong anyway.
  if (n >= 1000000000000) return `${prefix}${n.toExponential(1).replace('e+', 'e')}`;
  if (n >= 1000000000) {
    return `${prefix}${scaledTenth(n, 1000000000, 'b',
      n.toExponential(1).replace('e+', 'e'))}`;
  }
  if (n >= 1000000) return `${prefix}${scaledTenth(n, 1000000, 'm', '1b')}`;
  // Cents rounding can carry across the million boundary too:
  // $999,999.999 is `$1m`, not `$1000000.00`.
  if (n >= 999999.995) return `${prefix}1m`;
  const digits = n >= 0.01 ? 2 : 3;
  return `${prefix}${n.toFixed(digits)}`;
}

export function fractionToPercent(fraction) {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return null;
  if (fraction >= 0 && fraction <= 1) return fraction * 100;
  if (fraction > 1 && fraction <= 100) return fraction;
  return null;
}

export function quotaLabel(id, locale = 'en') {
  const raw = asString(id).toLowerCase();
  if (!raw) return t('quota', locale);
  // A spelled-out window is the same window: `5-hour` used to lose its
  // number and read `hour`, `7-day` read `day` (a weekly pool posing
  // as a daily one), and `monthly` printed in full, because only the
  // compact `5h`/`7d` spellings were parsed and the rest fell through
  // to the last id segment. Parse the duration first, in either
  // spelling, so the count survives; a single unit keeps its word
  // (`1-week` is `week`, `24-hour` is `day`, as `24h` already was).
  const duration = raw.match(/(?:^|[-_/ ])(\d+)\s*[-_/ ]?\s*(hours?|hrs?|h|days?|d|weekly|weeks?|w|months?|mo)(?=$|[-_/ ])/);
  if (duration) {
    const count = Number(duration[1]);
    const unit = duration[2];
    if (unit.startsWith('h')) return count === 24 ? t('day', locale) : `${count}h`;
    if (unit.startsWith('d')) return count === 1 ? t('day', locale) : `${count}d`;
    if (unit.startsWith('w')) return count === 1 ? t('week', locale) : `${count}w`;
    return count === 1 ? t('month', locale) : `${count}mo`;
  }
  if (raw.includes('week')) return t('week', locale);
  if (raw.includes('daily') || raw.endsWith('-1d') || raw.includes('24h')) return t('day', locale);
  const parts = raw.split(/[-_/]/).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  if (last === 'hourly' || last === 'hour') return t('hour', locale);
  if (last === 'monthly' || last === 'month') return t('month', locale);
  if (last === 'yearly' || last === 'annual' || last === 'year') return t('year', locale);
  return (last || t('quota', locale)).slice(0, 10);
}

export function modelLabel(model) {
  if (!model || typeof model !== 'object') return '';
  const name = asString(model.display_name) || asString(model.id);
  if (!name) return '';
  const effort = asString(model.effort).toLowerCase();
  if (!effort || name.toLowerCase().includes(effort)) return name;
  return `${name} ${effort}`;
}

export function projectDir(session) {
  const ws = session && session.workspace;
  if (ws && typeof ws === 'object') {
    const project = asString(ws.project_dir);
    if (project) return project;
    const current = asString(ws.current_dir);
    if (current) return current;
  }
  return asString(session && session.cwd);
}

export function projectLabel(session) {
  const dir = projectDir(session);
  if (!dir) return '';
  // Split on both separators, not the host platform's: a Windows
  // project_dir reaching a POSIX/WSL render (or the reverse) used to
  // print the whole path — username included — as the project name,
  // because path.basename only knows its own separator. The transcript
  // target shortener already splits both ways for the same reason.
  // Dot segments resolve lexically, so `proj/.` still names the
  // project and `proj/..` names its parent; a bare root or drive
  // (`/`, `C:\`) names nothing.
  const parts = [];
  for (const part of dir.split(/[\\/]+/)) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  const base = parts[parts.length - 1] || '';
  if (!base || /^[A-Za-z]:$/.test(base)) return '';
  return base;
}

// A status spelling's separator and case are not its meaning, the
// same rule the transcript step parser already follows: `tool-use`,
// `Tool Use`, and `tool_use` are one state, and a subagent
// `waiting-for-confirmation` is waiting, not an unknown `other`.
// Normalize before lookup; an unrecognized status stays unrecognized.
export function normalizeStatusKey(value) {
  return asString(value).toLowerCase().replace(/[\s-]+/g, '_');
}

export function formatState(agentState, ascii, locale = 'en') {
  const known = {
    idle: ['●', '*'],
    working: ['▸', '>'],
    tool_use: ['▸', '>'],
    reviewing: ['◉', 'o'],
    authenticating: ['●', '*'],
    initializing: ['·', '.'],
    error: ['!', '!'],
    thinking: ['◇', '~'],
  };
  const key = normalizeStatusKey(agentState);
  const isKnown = Object.prototype.hasOwnProperty.call(known, key);
  const row = isKnown ? known[key] : ['·', '*'];
  const shown = asString(agentState).toLowerCase();
  const word = isKnown
    ? t(key, locale)
    : (shown ? shown.slice(0, 12).toUpperCase() : t('idle', locale));
  const glyph = ascii ? row[1] : row[0];
  return `${glyph} ${word}`;
}

export function stateKey(agentState) {
  return normalizeStatusKey(agentState) || 'idle';
}

export function safeToken(value, max = 16) {
  const text = asString(value);
  if (!/^[A-Za-z0-9][A-Za-z0-9 _./+-]{0,40}$/.test(text)) return '';
  return text.slice(0, max);
}

export function modeLabel(cycleMode) {
  const mode = asString(cycleMode).toLowerCase();
  if (mode === 'accept-edits') return 'edits';
  if (mode === 'auto' || mode === 'plan') return mode;
  return safeToken(mode, 12).toLowerCase();
}
