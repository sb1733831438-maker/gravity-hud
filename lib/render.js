import { paint, visibleLength } from './ansi.js';
import { bar, barWidth, meterColor } from './bar.js';
import {
  formatCost,
  formatAge,
  formatPercent,
  formatReset,
  formatResetClock,
  formatState,
  formatTokens,
  fractionToPercent,
  modeLabel,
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
  if (env.NO_COLOR || env.GRAVITY_HUD_NO_COLOR) return false;
  if (config.color === false) return false;
  if (config.color === true) return true;
  if (env.TERM === 'dumb') return false;
  return true;
}

export function useAscii(config, env = process.env) {
  if (env.GRAVITY_HUD_ASCII === '1' || env.GRAVITY_HUD_ASCII === 'true') return true;
  if (config.ascii === true) return true;
  if (config.ascii === false) return false;
  if (env.TERM === 'dumb') return true;
  return false;
}

function contextPercent(ctx) {
  if (!ctx || typeof ctx !== 'object') return null;
  if (typeof ctx.used_percentage === 'number' && Number.isFinite(ctx.used_percentage)) {
    return Math.min(100, Math.max(0, ctx.used_percentage));
  }
  const size = ctx.context_window_size;
  const input = ctx.total_input_tokens;
  const output = ctx.total_output_tokens;
  if (typeof size === 'number' && size > 0 && (typeof input === 'number' || typeof output === 'number')) {
    const used = (typeof input === 'number' ? input : 0) + (typeof output === 'number' ? output : 0);
    return Math.min(100, Math.max(0, (used / size) * 100));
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
    const amount = typeof status.remaining_amount === 'number' && Number.isFinite(status.remaining_amount)
      ? status.remaining_amount
      : null;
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

function gitPlain(git, ascii, nerd, locale) {
  if (!git) return '';
  if (git.kind === 'jj' || git.kind === 'hg') {
    return git.branch ? `${git.kind} ${git.branch}` : git.kind;
  }
  if (!git.branch) return '';
  const dirty = git.files > 0 ? `*${git.files}` : (git.dirty ? '*' : '');
  const up = nerd ? NERD.ahead : (ascii ? '+' : '↑');
  const down = nerd ? NERD.behind : (ascii ? '-' : '↓');
  const track = [];
  if (git.ahead) track.push(`${up}${git.ahead}`);
  if (git.behind) track.push(`${down}${git.behind}`);
  const mark = nerd ? `${NERD.git} ` : '';
  const body = track.length ? `${mark}${git.branch}${dirty} ${track.join(' ')}` : `${mark}${git.branch}${dirty}`;
  if (!(git.stash > 0)) return body;
  return nerd ? `${body} ${NERD.stash}${git.stash}` : `${body} ${t('stash', locale)} ${git.stash}`;
}

function contextSpans(session, theme, width, columns, ascii, nerd, locale) {
  const ctx = session.context_window;
  const percent = contextPercent(ctx);
  const name = nerd ? `${NERD.context} ` : `${t('ctx', locale)} `;
  if (percent == null) return [{ text: `${name.trimEnd()} —`, color: theme.label }];
  const color = meterColor(percent, { dangerHigh: true, theme });
  const spans = [
    { text: name, color: theme.label },
    { text: bar(percent, width, { ascii }), color },
    { text: ` ${formatPercent(percent)}`, color, bold: true },
  ];
  if (columns >= 96 && ctx && typeof ctx === 'object') {
    const input = ctx.total_input_tokens;
    const output = ctx.total_output_tokens;
    if (typeof input === 'number' || typeof output === 'number') {
      const total = (typeof input === 'number' ? input : 0) + (typeof output === 'number' ? output : 0);
      const label = formatTokens(total);
      if (label) spans.push({ text: ` ${label}`, color: theme.label });
    }
  }
  if (columns >= 120 && ctx && typeof ctx === 'object') {
    const bits = [];
    if (typeof ctx.total_input_tokens === 'number') bits.push(`in ${formatTokens(ctx.total_input_tokens)}`);
    if (typeof ctx.total_output_tokens === 'number') bits.push(`out ${formatTokens(ctx.total_output_tokens)}`);
    const cache = ctx.current_usage && typeof ctx.current_usage === 'object'
      ? ctx.current_usage.cache_read_input_tokens
      : null;
    if (columns >= 150 && typeof cache === 'number') bits.push(`cache ${formatTokens(cache)}`);
    if (bits.length) spans.push({ text: ` (${bits.join(' ')})`, color: theme.label });
  }
  if (session.exceeds_200k_tokens === true) {
    spans.push({ text: ' >200k', color: theme.bad, bold: true });
  }
  return spans;
}

function quotaSpans(session, theme, width, columns, ascii, now, paceText, paceColor, nerd, locale) {
  const selected = selectQuotas(session.quota, now);
  if (!selected.items.length) {
    if (selected.seen > 0 && selected.disabled === selected.seen) {
      return [{ text: nerd ? `${NERD.quota} ${t('quotaOff', locale)}` : t('quotaOff', locale), color: theme.label }];
    }
    const empty = nerd ? `${NERD.quota} —` : `${t('quota', locale)} —`;
    return [{ text: empty, color: theme.label }];
  }
  const limit = columns >= 120 ? 2 : 1;
  const spans = [];
  selected.items.slice(0, limit).forEach((item, index) => {
    if (index) spans.push({ text: '  ', color: theme.label });
    const label = index === 0 && nerd ? `${NERD.quota} ` : `${quotaLabel(item.id, locale)} `;
    spans.push({ text: label, color: theme.label });
    if (item.percent != null) {
      const color = meterColor(item.percent, { dangerHigh: false, theme });
      spans.push({ text: bar(item.percent, width, { ascii }), color });
      spans.push({ text: ` ${formatPercent(item.percent)}`, color, bold: true });
    } else if (item.amount != null) {
      spans.push({ text: String(item.amount), color: theme.accent, bold: true });
    }
    if (item.resetSeconds != null) {
      const reset = formatReset(item.resetSeconds, locale);
      if (reset) spans.push({ text: ` ${reset}`, color: theme.label });
      const clock = formatResetClock(item.resetSeconds, now);
      if (clock) spans.push({ text: ` ${clock}`, color: theme.label });
    }
    if (index === 0 && paceText) {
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
    if (index === 0 && tool.status === 'running') {
      spans.push({ text: `${mark} ${body}`, color: theme.tool, bold: true });
    } else if (index === 0 && tool.status === 'error') {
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
  let running = 0;
  let done = 0;
  let shortRole = '';
  for (const item of items) {
    const status = typeof item.status === 'string' ? item.status.toLowerCase() : '';
    if (status === 'running' || status === 'in_progress') running += 1;
    else done += 1;
    const role = typeof item.role === 'string' ? item.role.trim() : '';
    if (items.length === 1 && role && [...role].length <= 24 && !role.includes('\n')) shortRole = role;
  }
  const gap = ascii ? ' | ' : ' · ';
  const bits = [];
  if (running) bits.push(`${running} ${t('running', locale)}`);
  if (done) bits.push(`${done} ${t('done', locale)}`);
  const spans = [
    { text: `${t('sub', locale)} `, color: theme.label },
    { text: bits.join(gap) || String(items.length), color: running ? theme.sub : theme.text, bold: running > 0 },
  ];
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
        color: theme.state[key] || theme.accent,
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
      const dirty = Boolean(git && git.dirty);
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
  if (segments.tasks && typeof source.task_count === 'number' && source.task_count > 0) {
    parts.push({
      priority: 18,
      spans: [{ text: `${t('tasks', locale)} ${Math.floor(source.task_count)}`, color: theme.label }],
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

  const meters = [];
  const width = barWidth(columns, config.barWidth);
  const paceText = segments.pace && pace ? formatPace(pace, { compact: config.layout === 'line', locale }) : '';
  const paceColor = pace && pace.kind === 'exhaust' ? theme.warn : theme.good;
  if (segments.context) {
    meters.push({
      priority: 40,
      spans: contextSpans(source, theme, width, columns, ascii, nerd, locale),
    });
  }
  if (segments.quota) {
    meters.push({
      priority: 32,
      spans: quotaSpans(source, theme, width, columns, ascii, now, paceText, paceColor, nerd, locale),
    });
  } else if (paceText) {
    meters.push({
      priority: 32,
      spans: [{ text: paceText, color: paceColor }],
    });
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
