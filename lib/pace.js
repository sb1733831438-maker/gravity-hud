import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { formatPercent, formatReset, parseJsonText } from './format.js';
import { t } from './locale.js';
import { selectQuotas } from './render.js';

// Quota pace follows the constant burn-rate projection used by ccusage
// (MIT, https://github.com/ccusage/ccusage): usage divided by elapsed time,
// then extended forward, with no number when the window has no burn yet.
// agy-powerline (MIT, https://github.com/wassim-azi/agy-powerline,
// src/lib/formatters.js formatQuotaForecast) waits 600 seconds before it
// will name a run-out time, and only names one when that time is before the
// reset. Claude-Code-Usage-Monitor (MIT) likewise withholds a prediction
// until recent usage is enough to support one. agy sends no history, so the
// samples below are our own. The fit is ordinary least squares on those
// samples, which is the same straight line when the window start is unknown.

export const MIN_POINTS = 3;
export const MIN_SPAN_MS = 600 * 1000;
export const LOOKBACK_MS = 60 * 60 * 1000;
export const THROTTLE_MS = 30 * 1000;
export const MAX_SAMPLES = 48;
export const MAX_BUCKETS = 8;
export const RESET_TOLERANCE_MS = 120 * 1000;
const MAX_FILE_BYTES = 64 * 1024;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function sameWindow(sampleReset, resetAt) {
  return Number.isFinite(sampleReset)
    && Number.isFinite(resetAt)
    && Math.abs(sampleReset - resetAt) <= RESET_TOLERANCE_MS;
}

function bucketId(id) {
  return String(id).toLowerCase().replace(/[^a-z0-9._-]+/g, '').slice(0, 40);
}

function roundTenth(value) {
  return Math.round(value * 10) / 10;
}

function validRow(row) {
  return Boolean(row)
    && Number.isFinite(row.t)
    && Number.isFinite(row.r)
    && row.r >= 0
    && row.r <= 100
    && Number.isFinite(row.reset);
}

function slopePerSecond(rows) {
  const origin = rows[0].t;
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  for (const row of rows) {
    const x = (row.t - origin) / 1000;
    const y = row.r;
    count += 1;
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumXY += x * y;
  }
  const denominator = count * sumXX - sumX * sumX;
  if (!(denominator > 1e-6)) return null;
  const slope = (count * sumXY - sumX * sumY) / denominator;
  return Number.isFinite(slope) ? slope : null;
}

export function projectPace(samples, {
  now,
  remaining,
  resetAt,
  minSpanMs = MIN_SPAN_MS,
  minPoints = MIN_POINTS,
  lookbackMs = LOOKBACK_MS,
} = {}) {
  if (typeof remaining !== 'number' || !Number.isFinite(remaining)) return null;
  if (typeof now !== 'number' || !Number.isFinite(now)) return null;
  if (typeof resetAt !== 'number' || !Number.isFinite(resetAt)) return null;
  const resetSeconds = (resetAt - now) / 1000;
  if (!(resetSeconds > 0)) return null;
  const rows = (Array.isArray(samples) ? samples : [])
    .filter((row) => validRow(row)
      && row.t <= now + 5000
      && row.t >= now - lookbackMs
      && sameWindow(row.reset, resetAt))
    .sort((a, b) => a.t - b.t);
  if (rows.length < minPoints) return null;
  if (rows[rows.length - 1].t - rows[0].t < minSpanMs) return null;
  const slope = slopePerSecond(rows);
  if (slope == null) return null;
  const leftNow = Math.min(100, Math.max(0, remaining));
  if (!(slope < -1e-6)) {
    return { kind: 'track', left: leftNow };
  }
  const seconds = leftNow / -slope;
  if (!Number.isFinite(seconds)) return null;
  if (seconds < resetSeconds) {
    return { kind: 'exhaust', seconds: Math.max(0, seconds) };
  }
  const left = Math.min(100, Math.max(0, leftNow + slope * resetSeconds));
  return { kind: 'track', left };
}

export function formatPace(projection, { compact = false, locale = 'en' } = {}) {
  if (!projection || typeof projection !== 'object') return '';
  if (projection.kind === 'exhaust') {
    const seconds = projection.seconds;
    const when = typeof seconds === 'number' && seconds > 0 ? `~${formatReset(seconds, locale)}` : t('now', locale);
    if (compact) return when;
    return `${t('paceLimit', locale)} ${when}, ${t('beforeReset', locale)}`;
  }
  if (projection.kind === 'track') {
    const left = formatPercent(projection.left);
    if (!left) return '';
    if (compact) return `~${left} ${t('left', locale)}`;
    return `${t('onTrack', locale)}, ~${left} ${t('left', locale)}`;
  }
  return '';
}

function emptyState() {
  return { v: 1, buckets: {} };
}

function readState(file) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_FILE_BYTES) return emptyState();
    const parsed = parseJsonText(readFileSync(file, 'utf8'));
    const buckets = {};
    if (parsed && parsed.buckets && typeof parsed.buckets === 'object' && !Array.isArray(parsed.buckets)) {
      for (const [id, rows] of Object.entries(parsed.buckets)) {
        const key = bucketId(id);
        if (!key || !Array.isArray(rows)) continue;
        const clean = rows.filter(validRow).slice(-MAX_SAMPLES);
        if (clean.length) buckets[key] = clean;
      }
    }
    return { v: 1, buckets };
  } catch {
    return emptyState();
  }
}

function renameOverwrite(from, to) {
  try {
    renameSync(from, to);
  } catch {
    if (existsSync(to)) unlinkSync(to);
    renameSync(from, to);
  }
}

function writeState(file, state) {
  try {
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) return;
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    // Same guard as the transcript cache: never write through a symlink
    // planted at the predictable temp path.
    if (existsSync(tmp) && lstatSync(tmp).isSymbolicLink()) unlinkSync(tmp);
    writeFileSync(tmp, `${JSON.stringify(state)}\n`, { mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      /* Windows may ignore POSIX modes. */
    }
    renameOverwrite(tmp, file);
    try {
      chmodSync(file, 0o600);
    } catch {
      /* Windows may ignore POSIX modes. */
    }
  } catch {
    /* The forecast still uses the samples held in memory. */
  }
}

function shouldStore(last, sample) {
  if (!last) return true;
  if (sample.t - last.t < THROTTLE_MS && Math.abs(sample.r - last.r) < 0.5) return false;
  if (sample.t - last.t < THROTTLE_MS / 2) return false;
  return true;
}

function prune(state, now, seen) {
  let changed = false;
  for (const id of Object.keys(state.buckets)) {
    const rows = state.buckets[id];
    const last = rows[rows.length - 1];
    if (!last || now - last.t > MAX_AGE_MS) {
      delete state.buckets[id];
      changed = true;
    }
  }
  const ids = Object.keys(state.buckets);
  if (ids.length > MAX_BUCKETS) {
    ids.sort((a, b) => (state.buckets[a].at(-1)?.t || 0) - (state.buckets[b].at(-1)?.t || 0));
    for (const id of ids.slice(0, ids.length - MAX_BUCKETS)) {
      if (seen.has(id)) continue;
      delete state.buckets[id];
      changed = true;
    }
  }
  return changed;
}

export function observePace({ file, quota, now = Date.now() } = {}) {
  if (!file) return null;
  const selected = selectQuotas(quota, now);
  const state = readState(file);
  let changed = false;
  const seen = new Set();
  let primary = null;
  for (const item of selected.items) {
    if (item.percent == null || item.resetSeconds == null || !(item.resetSeconds > 0)) continue;
    const id = bucketId(item.id);
    if (!id) continue;
    const resetAt = now + item.resetSeconds * 1000;
    const sample = { t: now, r: roundTenth(item.percent), reset: resetAt };
    const kept = (state.buckets[id] || []).filter((row) => sameWindow(row.reset, resetAt));
    const last = kept[kept.length - 1];
    let series = kept;
    if (shouldStore(last, sample)) {
      series = kept.concat([sample]).slice(-MAX_SAMPLES);
      state.buckets[id] = series;
      changed = true;
    }
    seen.add(id);
    if (!primary) {
      const projection = projectPace(series, { now, remaining: item.percent, resetAt });
      // Name the quota this forecast belongs to: the lowest-remaining
      // quota is not always the projectable one (it may send no reset
      // time), and the renderer must not hang this forecast on it.
      if (projection) primary = { ...projection, quotaId: item.id };
    }
  }
  if (prune(state, now, seen)) changed = true;
  if (changed) writeState(file, state);
  return primary;
}
