import { displayWidth, envFlag, paint, sanitizeText, visibleLength } from './ansi.js';
import { bar, barWidth, meterColor } from './bar.js';
import {
  formatCost,
  formatAge,
  formatAmount,
  formatPercent,
  formatReset,
  formatResetClock,
  formatState,
  formatTokens,
  fractionToPercent,
  modeLabel,
  normalizeStatusKey,
  modelLabel,
  projectLabel,
  quotaLabel,
  stateKey,
} from './format.js';
import { NERD, useNerd } from './glyphs.js';
import { layoutLine } from './layout.js';
import { t } from './locale.js';
import { formatPace } from './pace.js';
import { summarizeTodos, visibleTools } from './transcript.js';
import { themeFor } from './theme.js';

function terminalWidth(session, env) {
  const width = session && session.terminal_width;
  if (typeof width === 'number' && Number.isFinite(width)) {
    return Math.max(20, Math.min(240, Math.floor(width)));
  }
  const columns = Number(env && env.COLUMNS);
  if (Number.isFinite(columns) && columns >= 20) return Math.min(240, Math.floor(columns));
  return 80;
}

export function useColor(config, env = process.env) {
  // NO_COLOR is presence-based by spec: set to anything at all,
  // including the empty string (and even `0`), it turns color off and
  // outranks an explicit config choice. Reading it as a truthy string
  // let `NO_COLOR=` — the spelling several shells and CI templates
  // export — render in color anyway. The project-specific variable
  // keeps presence semantics for unrecognized values, but an explicit
  // off spelling (`=0`/`false`/`no`/`off`) is heard, like the ASCII
  // and glyphs overrides: it used to disable color precisely because
  // the user asked it not to.
  if (env && 'NO_COLOR' in env) return false;
  if (env && 'GRAVITY_HUD_NO_COLOR' in env
    && envFlag(env.GRAVITY_HUD_NO_COLOR) !== false) return false;
  if (config.color === false) return false;
  if (config.color === true) return true;
  // Auto: the standard color signals decide before TERM. FORCE_COLOR
  // carries a depth (`1`/`2`/`3`), so any non-empty value that is not a
  // disabling spelling forces color on, even on a dumb terminal;
  // `CLICOLOR=0` turns it off and `CLICOLOR_FORCE` forces it on. An
  // explicit config choice above still wins over all of these, so
  // `--no-color` cannot be undone by an inherited FORCE_COLOR.
  const forced = typeof env.FORCE_COLOR === 'string' ? env.FORCE_COLOR.trim().toLowerCase() : '';
  if (forced) return envFlag(forced) !== false;
  const clicolorForce = typeof env.CLICOLOR_FORCE === 'string' ? env.CLICOLOR_FORCE.trim() : '';
  if (clicolorForce && envFlag(clicolorForce) !== false) return true;
  if (typeof env.CLICOLOR === 'string' && env.CLICOLOR.trim() === '0') return false;
  if (env.TERM === 'dumb') return false;
  return true;
}

export function useAscii(config, env = process.env) {
  // The single-run override works in both directions: `=1` used to be
  // the only spelling heard, so there was no way to preview the Unicode
  // bars once over an `"ascii": true` config or a dumb terminal.
  const flag = envFlag(env.GRAVITY_HUD_ASCII);
  if (flag !== null) return flag;
  if (config.ascii === true) return true;
  if (config.ascii === false) return false;
  if (env.TERM === 'dumb') return true;
  return false;
}

// A count that cannot be a count (negative, or Infinity from a JSON
// number like 1e999) is unknown, not zero and not a number to print:
// clamping it used to read as a real 0%/100%, and task_count printed
// the literal word Infinity.
function countOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function contextPercent(ctx) {
  if (!ctx || typeof ctx !== 'object') return null;
  if (typeof ctx.used_percentage === 'number'
    && Number.isFinite(ctx.used_percentage)
    && ctx.used_percentage >= 0) {
    return Math.min(100, ctx.used_percentage);
  }
  const size = countOrNull(ctx.context_window_size);
  const input = countOrNull(ctx.total_input_tokens);
  const output = countOrNull(ctx.total_output_tokens);
  // A present-but-impossible token count poisons the sum: showing the
  // other half alone would understate usage as if it were the total.
  const poisoned = (typeof ctx.total_input_tokens === 'number' && input == null)
    || (typeof ctx.total_output_tokens === 'number' && output == null);
  if (size > 0 && !poisoned && (input != null || output != null)) {
    const used = (input || 0) + (output || 0);
    return Math.min(100, (used / size) * 100);
  }
  return null;
}

function resetSeconds(status, now) {
  if (typeof status.reset_in_seconds === 'number' && Number.isFinite(status.reset_in_seconds)) {
    return status.reset_in_seconds;
  }
  if (typeof status.reset_time === 'string') {
    const when = Date.parse(status.reset_time);
    if (Number.isFinite(when)) return Math.round((when - now) / 1000);
  }
  return null;
}

export function selectQuotas(quota, now = Date.now()) {
  if (!quota || typeof quota !== 'object' || Array.isArray(quota)) return { items: [], disabled: 0, seen: 0 };
  const items = [];
  let disabled = 0;
  let seen = 0;
  for (const [id, status] of Object.entries(quota)) {
    if (!status || typeof status !== 'object') continue;
    seen += 1;
    if (status.disabled === true) {
      disabled += 1;
      continue;
    }
    const percent = fractionToPercent(status.remaining_fraction);
    const amount = countOrNull(status.remaining_amount);
    items.push({
      id,
      percent,
      amount,
      resetSeconds: resetSeconds(status, now),
    });
  }
  items.sort((a, b) => {
    const af = a.percent == null ? 101 : a.percent;
    const bf = b.percent == null ? 101 : b.percent;
    if (af !== bf) return af - bf;
    return (a.resetSeconds ?? Number.POSITIVE_INFINITY) - (b.resetSeconds ?? Number.POSITIVE_INFINITY);
  });
  return { items, disabled, seen };
}

// A quota label names the window, not the pool: `gemini-weekly` and
// `claude-weekly` both read `week`, so two pools on a wide terminal
// printed `week 20%  week 90%` with no way to tell which model was
// about to run out. When the labels on show collide, prefix the pool
// name the id carries before its window (`gemini week`); a lone pool
// keeps the short label. Ids whose pool name is empty or still
// collides (`weekly` beside `gemini-weekly`, `gemini-week` beside
// `gemini-weekly`) fall back to the whole id, which is distinct by
// construction.
const WINDOW_SEGMENT = /^(?:\d+(?:h|d|w|mo|hours?|hrs?|days?|weeks?|months?)|weekly|week|daily|day|hourly|hour|monthly|month|yearly|annual|year)$/;

function quotaPoolName(id, label) {
  const segments = String(id).toLowerCase().split(/[-_/ ]+/).filter(Boolean);
  while (segments.length > 1
    && (WINDOW_SEGMENT.test(segments[segments.length - 1])
      || segments[segments.length - 1] === label)) {
    segments.pop();
  }
  if (segments.length === 1
    && (WINDOW_SEGMENT.test(segments[0]) || segments[0] === label)) return '';
  const name = segments.join('-');
  return !name || /^[\d-]+$/.test(name) ? '' : name.slice(0, 16);
}

function quotaDisplayLabels(items, locale) {
  const labels = items.map((item) => quotaLabel(item.id, locale));
  const counts = new Map();
  for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
  const shown = labels.map((label, index) => {
    if (counts.get(label) < 2) return label;
    const pool = quotaPoolName(items[index].id, label);
    return pool ? `${pool} ${label}` : String(items[index].id).toLowerCase().slice(0, 16);
  });
  const shownCounts = new Map();
  for (const label of shown) shownCounts.set(label, (shownCounts.get(label) || 0) + 1);
  return shown.map((label, index) => (shownCounts.get(label) > 1
    ? String(items[index].id).toLowerCase().slice(0, 24)
    : label));
}

function gitPlain(git, ascii, nerd, locale) {
  if (!git) return '';
  if (git.kind === 'jj' || git.kind === 'hg') {
    // Same dirty mark as a git branch with no file count (`main*`):
    // the payload flag is the only dirty signal for jj/hg, and a clean
    // read for a dirty tree is the one thing the chip must not say.
    const dirty = git.dirty ? '*' : '';
    return git.branch ? `${git.kind} ${git.branch}${dirty}` : `${git.kind}${dirty}`;
  }
  if (!git.branch) return '';
  // A capped status read only saw the head of a huge change list, so
  // its counts are lower bounds and say so (`*15000+`) instead of
  // posing as exact — or the chip vanishing altogether.
  const plus = git.capped ? '+' : '';
  const dirty = git.files > 0 ? `*${git.files}${plus}` : (git.dirty ? '*' : '');
  const up = nerd ? NERD.ahead : (ascii ? '+' : '↑');
  const down = nerd ? NERD.behind : (ascii ? '-' : '↓');
  const track = [];
  if (git.ahead) track.push(`${up}${git.ahead}`);
  if (git.behind) track.push(`${down}${git.behind}`);
  const mark = nerd ? `${NERD.git} ` : '';
  // Detached HEAD: name the commit, not just "HEAD" — commits made here
  // belong to no branch, and the id is how the user finds their way back.
  const name = git.branch === 'HEAD' && /^[0-9a-f]{7,}$/i.test(git.detached || '')
    ? `HEAD@${git.detached}`
    : git.branch;
  let body = track.length ? `${mark}${name}${dirty} ${track.join(' ')}` : `${mark}${name}${dirty}`;
  if (git.upstreamGone) body = `${body} ${t('upstreamGone', locale)}`;
  const operations = {
    merge: 'opMerge',
    rebase: 'opRebase',
    'cherry-pick': 'opCherryPick',
    revert: 'opRevert',
    bisect: 'opBisect',
    am: 'opAm',
  };
  const operationKey = Object.prototype.hasOwnProperty.call(operations, git.operation)
    ? operations[git.operation]
    : undefined;
  if (operationKey) body = `${body} ${t(operationKey, locale)}`;
  if (git.conflicts > 0) body = `${body} ${t('conflict', locale)} ${git.conflicts}${plus}`;
  if (git.staged > 0) body = `${body} ${t('staged', locale)} ${git.staged}${plus}`;
  if (git.untracked > 0) body = `${body} ${t('untracked', locale)} ${git.untracked}${plus}`;
  if (!(git.stash > 0)) return body;
  return nerd ? `${body} ${NERD.stash}${git.stash}` : `${body} ${t('stash', locale)} ${git.stash}`;
}

function contextSpans(session, theme, width, columns, ascii, nerd, locale, opts = {}) {
  const ctx = session.context_window;
  const percent = contextPercent(ctx);
  const name = nerd ? `${NERD.context} ` : `${t('ctx', locale)} `;
  if (percent == null) return [{ text: `${name.trimEnd()} —`, color: theme.label }];
  const color = meterColor(percent, { dangerHigh: true, theme });
  const spans = [{ text: name, color: theme.label }];
  if (!opts.noBar) spans.push({ text: bar(percent, width, { ascii }), color });
  spans.push({
    text: opts.noBar ? formatPercent(percent) : ` ${formatPercent(percent)}`,
    color,
    bold: true,
  });
  if (!opts.compact && columns >= 96 && ctx && typeof ctx === 'object') {
    const input = countOrNull(ctx.total_input_tokens);
    const output = countOrNull(ctx.total_output_tokens);
    const poisoned = (typeof ctx.total_input_tokens === 'number' && input == null)
      || (typeof ctx.total_output_tokens === 'number' && output == null);
    if (!poisoned && (input != null || output != null)) {
      const label = formatTokens((input || 0) + (output || 0));
      if (label) spans.push({ text: ` ${label}`, color: theme.label });
    }
  }
  if (!opts.compact && columns >= 120 && ctx && typeof ctx === 'object') {
    const bits = [];
    const input = formatTokens(ctx.total_input_tokens);
    if (input) bits.push(`in ${input}`);
    const output = formatTokens(ctx.total_output_tokens);
    if (output) bits.push(`out ${output}`);
    const cache = ctx.current_usage && typeof ctx.current_usage === 'object'
      ? formatTokens(ctx.current_usage.cache_read_input_tokens)
      : '';
    if (columns >= 150 && cache) bits.push(`cache ${cache}`);
    if (bits.length) spans.push({ text: ` (${bits.join(' ')})`, color: theme.label });
  }
  if (session.exceeds_200k_tokens === true) {
    spans.push({ text: ' >200k', color: theme.bad, bold: true });
  }
  return spans;
}

function quotaSpans(session, theme, width, columns, ascii, now, paceText, paceColor, nerd, locale, opts = {}, paceQuotaId = '') {
  const selected = selectQuotas(session.quota, now);
  if (!selected.items.length) {
    if (selected.seen > 0 && selected.disabled === selected.seen) {
      return [{ text: nerd ? `${NERD.quota} ${t('quotaOff', locale)}` : t('quotaOff', locale), color: theme.label }];
    }
    const empty = nerd ? `${NERD.quota} —` : `${t('quota', locale)} —`;
    return [{ text: empty, color: theme.label }];
  }
  const limit = columns >= 120 ? 2 : 1;
  const shown = selected.items.slice(0, limit);
  // Labels may arrive pre-disambiguated against a standalone pace
  // segment for a pool outside this slice; otherwise settle collisions
  // among the quotas on show.
  const labels = opts.quotaLabels && opts.quotaLabels.length === shown.length
    ? opts.quotaLabels
    : quotaDisplayLabels(shown, locale);
  const spans = [];
  shown.forEach((item, index) => {
    if (index) spans.push({ text: '  ', color: theme.label });
    // The nerd mark replaces a plain window label, but a disambiguated
    // one carries the pool name, so it stays beside the mark.
    const label = index === 0 && nerd && labels[index] === quotaLabel(item.id, locale)
      ? `${NERD.quota} `
      : index === 0 && nerd
        ? `${NERD.quota} ${labels[index]} `
        : `${labels[index]} `;
    // With neither a percent nor an amount the label's trailing space
    // plus the reset span's leading space printed a double gap.
    const bare = item.percent == null && item.amount == null;
    spans.push({ text: bare ? label.trimEnd() : label, color: theme.label });
    if (item.percent != null) {
      const color = meterColor(item.percent, { dangerHigh: false, theme });
      if (!opts.noBar) spans.push({ text: bar(item.percent, width, { ascii }), color });
      spans.push({
        text: opts.noBar ? formatPercent(item.percent) : ` ${formatPercent(item.percent)}`,
        color,
        bold: true,
      });
    } else if (item.amount != null) {
      spans.push({ text: formatAmount(item.amount), color: theme.accent, bold: true });
    }
    if (!opts.compact && item.resetSeconds != null) {
      const reset = formatReset(item.resetSeconds, locale);
      if (reset) spans.push({ text: ` ${reset}`, color: theme.label });
      const clock = formatResetClock(item.resetSeconds, now);
      if (clock) spans.push({ text: ` ${clock}`, color: theme.label });
    }
    // The forecast belongs to one named quota. Attach it there, not to
    // whichever quota sorts first: that one may send no reset time and
    // never have been forecast at all. A pace with no quota id (older
    // callers) keeps the first-quota attachment.
    const paceHere = paceQuotaId ? item.id === paceQuotaId : index === 0;
    if (paceHere && paceText && !opts.noPace) {
      spans.push({ text: ascii ? ' | ' : ' · ', color: theme.sep });
      spans.push({ text: paceText, color: paceColor });
    }
  });
  return spans;
}

function toolsLine(transcript, theme, ascii, locale) {
  const tools = visibleTools(transcript?.tools);
  if (!tools.length) return [];
  const gap = ascii ? ' | ' : ' · ';
  const mark = ascii ? '>' : '▸';
  const recent = tools.slice(-3).reverse();
  const spans = [{ text: `${t('tools', locale)} `, color: theme.label }];
  recent.forEach((tool, index) => {
    if (index) spans.push({ text: gap, color: theme.sep });
    const body = tool.target ? `${tool.name} ${tool.target}` : tool.name;
    // Mark every running/failed tool in the window, not just the newest:
    // a long command still running behind two quick calls is exactly the
    // one the user is waiting on.
    if (tool.status === 'running') {
      spans.push({ text: `${mark} ${body}`, color: theme.tool, bold: true });
    } else if (tool.status === 'error') {
      spans.push({ text: `! ${body}`, color: theme.bad });
    } else {
      spans.push({ text: body, color: theme.text });
    }
  });
  return spans;
}

function subagentLine(subagents, theme, ascii, locale) {
  if (!Array.isArray(subagents) || !subagents.length) return [];
  const items = subagents.filter((item) => item && typeof item === 'object');
  if (!items.length) return [];
  // Only a known completion status counts as done. Anything else used to
  // fall into that bucket, so a failed or still-queued subagent read as a
  // success; unknown statuses are named as such instead of guessed at.
  const buckets = {
    running: new Set(['running', 'in_progress', 'active', 'working', 'thinking', 'tool_use']),
    waiting: new Set(['pending', 'queued', 'waiting', 'paused', 'blocked']),
    failed: new Set(['failed', 'error', 'timeout', 'timed_out']),
    stopped: new Set(['cancelled', 'canceled', 'aborted', 'stopped']),
    done: new Set(['done', 'completed', 'complete', 'succeeded', 'success', 'finished']),
  };
  const counts = { running: 0, waiting: 0, failed: 0, stopped: 0, done: 0, other: 0 };
  let shortRole = '';
  for (const item of items) {
    const status = normalizeStatusKey(item.status);
    const bucket = Object.keys(buckets).find((key) => buckets[key].has(status)
      || (key === 'waiting' && (status.startsWith('awaiting_') || status.startsWith('waiting_'))));
    counts[bucket || 'other'] += 1;
    const role = typeof item.role === 'string' ? item.role.trim() : '';
    if (items.length === 1 && role && [...role].length <= 24 && !role.includes('\n')) shortRole = role;
  }
  const gap = ascii ? ' | ' : ' · ';
  const styles = {
    running: { color: theme.sub, bold: true },
    waiting: { color: theme.warn },
    failed: { color: theme.bad, bold: true },
    stopped: { color: theme.bad },
    done: { color: theme.text },
    other: { color: theme.label },
  };
  const bits = Object.keys(counts)
    .filter((key) => counts[key] > 0)
    .map((key) => ({ text: `${counts[key]} ${t(key, locale)}`, ...styles[key] }));
  const spans = [{ text: `${t('sub', locale)} `, color: theme.label }];
  if (bits.length) {
    bits.forEach((bit, index) => {
      if (index) spans.push({ text: gap, color: theme.sep });
      spans.push(bit);
    });
  } else {
    spans.push({ text: String(items.length), color: theme.text });
  }
  if (shortRole) spans.push({ text: `${gap}${shortRole}`, color: theme.text });
  return spans;
}

function todoLine(transcript, theme, ascii, locale) {
  const summary = summarizeTodos(transcript);
  if (!summary) return [];
  const gap = ascii ? ' | ' : ' · ';
  if (!summary.total) {
    const text = summary.taskName
      ? `${summary.taskName}${summary.label && summary.label !== summary.taskName ? `${gap}${summary.label}` : ''}`
      : summary.label;
    return [
      { text: `${t('task', locale)} `, color: theme.label },
      { text, color: theme.todo },
    ];
  }
  const spans = [
    { text: `${t('todos', locale)} `, color: theme.label },
    { text: `${summary.done}/${summary.total}`, color: theme.todo, bold: true },
  ];
  if (summary.label) spans.push({ text: `${gap}${summary.label}`, color: theme.text });
  return spans;
}

function fit(spans, width, ascii, sepColor) {
  return layoutLine([{ priority: 1, keep: true, spans }], width, { sep: '', sepColor, ascii });
}

export function renderHud({
  session,
  config,
  git = null,
  transcript = null,
  env = process.env,
  now = Date.now(),
  pace = null,
}) {
  const source = session && typeof session === 'object' ? session : {};
  const columns = terminalWidth(source, env);
  const color = useColor(config, env);
  const ascii = useAscii(config, env);
  const nerd = useNerd(config, env, ascii);
  const locale = config.locale === 'zh-CN' ? 'zh-CN' : 'en';
  const theme = themeFor(config.theme, config.colors);
  const sep = ascii ? ' | ' : ' · ';
  const segments = config.segments || {};
  const lineOpts = { sep, sepColor: theme.sep, ascii };
  const lines = [];

  const parts = [];
  if (segments.agent !== false) {
    const key = stateKey(source.agent_state);
    parts.push({
      priority: 100,
      keep: true,
      spans: [{
        text: formatState(source.agent_state, ascii, locale),
        color: (Object.prototype.hasOwnProperty.call(theme.state, key)
          ? theme.state[key]
          : theme.accent),
        bold: true,
      }],
    });
    const agentName = source.agent && typeof source.agent === 'object' ? source.agent.name : '';
    if (typeof agentName === 'string' && agentName.trim()) {
      parts.push({
        priority: 45,
        spans: [{ text: agentName.trim().slice(0, 24), color: theme.accent }],
      });
    }
  }
  if (source.tool_confirmation_pending === true) {
    parts.push({
      priority: 80,
      spans: [{ text: t('confirm', locale), color: theme.warn, bold: true }],
    });
  }
  if (segments.model) {
    const model = modelLabel(source.model);
    if (model) parts.push({ priority: 50, spans: [{ text: model, color: theme.model }] });
  }
  if (segments.project) {
    const project = projectLabel(source);
    if (project) parts.push({ priority: 30, spans: [{ text: project, color: theme.project }] });
  }
  if (segments.git) {
    const label = gitPlain(git, ascii, nerd, locale);
    if (label) {
      const dirty = Boolean(git && (git.dirty || git.operation || git.upstreamGone || git.detached));
      parts.push({
        priority: 40,
        spans: [{ text: label, color: dirty ? theme.gitDirty : theme.git, bold: dirty }],
      });
    }
  }
  if (segments.mode) {
    const mode = modeLabel(source.cycle_mode);
    if (mode) parts.push({ priority: 22, spans: [{ text: mode, color: theme.accent }] });
  }
  if (segments.tasks && countOrNull(source.task_count) > 0) {
    parts.push({
      priority: 18,
      spans: [{ text: `${t('tasks', locale)} ${formatTokens(Math.floor(source.task_count))}`, color: theme.label }],
    });
  }
  if (segments.sandbox && source.sandbox && source.sandbox.enabled === true) {
    parts.push({ priority: 14, spans: [{ text: t('sandbox', locale), color: theme.warn }] });
  }
  if (segments.duration && transcript && transcript.startedAt) {
    const age = formatAge(transcript.startedAt, now);
    if (age) parts.push({ priority: 12, spans: [{ text: `${t('up', locale)} ${age}`, color: theme.label }] });
  }

  let line1 = paint(layoutLine(parts, columns, lineOpts), color);
  if (!stripVisible(line1)) line1 = 'gravity-hud';
  lines.push(line1);

  const width = barWidth(columns, config.barWidth);
  const paceText = segments.pace && pace ? formatPace(pace, { compact: config.layout === 'line', locale }) : '';
  const paceColor = pace && pace.kind === 'exhaust' ? theme.warn : theme.good;
  const paceQuotaId = pace && typeof pace.quotaId === 'string' ? pace.quotaId : '';
  const buildMeters = (opts) => {
    const built = [];
    if (segments.context) {
      built.push({
        priority: 40,
        spans: contextSpans(source, theme, opts.barWidth, columns, ascii, nerd, locale, opts),
      });
    }
    // quotaSpans shows at most two quotas (one below 120 columns), so a
    // forecast for a quota outside that slice — or with the quota segment
    // off — needs its own labeled segment instead of riding on another
    // quota's numbers.
    const displayed = segments.quota
      ? selectQuotas(source.quota, now).items.slice(0, columns >= 120 ? 2 : 1)
      : [];
    const paceAttached = paceQuotaId
      ? displayed.some((item) => item.id === paceQuotaId)
      : displayed.length > 0;
    // A standalone pace label can collide with a displayed quota's
    // (`week` on show, the forecast for the other weekly pool), so
    // disambiguate the two together and hand the quota segment its
    // half of the result.
    const combinedLabels = paceText && !opts.noPace && !paceAttached && paceQuotaId
      ? quotaDisplayLabels([...displayed, { id: paceQuotaId }], locale)
      : null;
    if (segments.quota) {
      built.push({
        priority: 32,
        spans: quotaSpans(source, theme, opts.barWidth, columns, ascii, now, paceText, paceColor, nerd, locale,
          combinedLabels ? { ...opts, quotaLabels: combinedLabels.slice(0, displayed.length) } : opts,
          paceQuotaId),
      });
    }
    if (paceText && !opts.noPace && !paceAttached) {
      const label = paceQuotaId
        ? `${combinedLabels ? combinedLabels[combinedLabels.length - 1] : quotaLabel(paceQuotaId, locale)} `
        : '';
      built.push({
        priority: 31,
        spans: [
          ...(label ? [{ text: label, color: theme.label }] : []),
          { text: paceText, color: paceColor },
        ],
      });
    }
    return built;
  };
  // The percentages are the point of the meters; the bars and the reset
  // countdown are decoration. On a narrow terminal shrink those first
  // instead of letting the layout drop the whole quota segment: a split
  // pane at 32 columns still fits "ctx 14% · week 94%".
  const meterVariants = [
    { barWidth: width },
    { barWidth: Math.min(width, 4), compact: true },
    { barWidth: 4, compact: true, noBar: true },
    { barWidth: 4, compact: true, noBar: true, noPace: true },
  ];
  const metersWidth = (list) => (list.length
    ? list.reduce(
      (sum, part) => sum + part.spans.reduce((n, span) => n + displayWidth(sanitizeText(span.text)), 0),
      0,
    ) + displayWidth(sep) * (list.length - 1)
    : 0);
  let meters = buildMeters(meterVariants[meterVariants.length - 1]);
  for (const variant of meterVariants) {
    const candidate = buildMeters(variant);
    if (metersWidth(candidate) <= columns) {
      meters = candidate;
      break;
    }
  }
  if (segments.cost) {
    const cost = formatCost(source.cost);
    if (cost) meters.push({ priority: 10, spans: [{ text: cost, color: theme.label }] });
  }
  if (meters.length && config.layout !== 'line') lines.push(paint(layoutLine(meters, columns, lineOpts), color));

  const extras = [];
  if (segments.tools) {
    const spans = toolsLine(transcript, theme, ascii, locale);
    if (spans.length) extras.push({ priority: 8, spans });
  }
  if (segments.subagents) {
    const spans = subagentLine(source.subagents, theme, ascii, locale);
    if (spans.length) extras.push({ priority: 7, spans });
  }
  if (segments.todos) {
    const spans = todoLine(transcript, theme, ascii, locale);
    if (spans.length) extras.push({ priority: 6, spans });
  }
  if (config.layout === 'line') {
    const painted = paint(layoutLine([...parts, ...meters, ...extras], columns, lineOpts), color);
    return stripVisible(painted) ? painted : 'gravity-hud';
  }
  for (const extra of extras) {
    lines.push(paint(fit(extra.spans, columns, ascii, theme.sep), color));
  }

  return lines.filter((line) => stripVisible(line)).join('\n');
}

function stripVisible(line) {
  return visibleLength(line) > 0;
}
