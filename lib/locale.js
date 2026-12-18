// Fixed status-line labels. English is the default map. zh-CN replaces only
// those words. Model names, paths, branch names, and tool names are not keys.
// The shape (a key looked up by language, English when the language is
// missing) matches agy-powerline's t(key, lang) helper. The strings are ours.

const EN = {
  idle: 'READY',
  working: 'WORKING',
  tool_use: 'TOOL',
  reviewing: 'REVIEW',
  authenticating: 'AUTH',
  initializing: 'INIT',
  error: 'ERROR',
  thinking: 'THINK',
  ctx: 'ctx',
  quota: 'quota',
  quotaOff: 'quota off',
  week: 'week',
  day: 'day',
  hour: 'hour',
  month: 'month',
  year: 'year',
  tools: 'tools',
  todos: 'todos',
  task: 'task',
  tasks: 'tasks',
  sub: 'sub',
  running: 'running',
  waiting: 'waiting',
  failed: 'failed',
  stopped: 'stopped',
  other: 'other',
  done: 'done',
  confirm: 'confirm',
  sandbox: 'sandbox',
  stash: 'stash',
  conflict: 'conflict',
  staged: 'staged',
  untracked: 'untracked',
  opMerge: 'merge',
  opRebase: 'rebase',
  opCherryPick: 'cherry-pick',
  opRevert: 'revert',
  opBisect: 'bisect',
  opAm: 'am',
  upstreamGone: 'gone',
  up: 'up',
  due: 'due',
  now: 'now',
  left: 'left',
  paceLimit: 'pace limit in',
  beforeReset: 'before reset',
  onTrack: 'on track',
};

const ZH = {
  idle: '就绪',
  working: '工作中',
  tool_use: '工具',
  reviewing: '审阅',
  authenticating: '登录',
  initializing: '初始化',
  error: '错误',
  thinking: '思考',
  ctx: '上下文',
  quota: '配额',
  quotaOff: '配额关',
  week: '周',
  day: '日',
  hour: '时',
  month: '月',
  year: '年',
  tools: '工具',
  todos: '待办',
  task: '任务',
  tasks: '任务',
  sub: '子代理',
  running: '进行中',
  waiting: '等待中',
  failed: '失败',
  stopped: '已停',
  other: '其他',
  done: '完成',
  confirm: '确认',
  sandbox: '沙箱',
  stash: '暂存',
  conflict: '冲突',
  staged: '已暂存',
  untracked: '未跟踪',
  opMerge: '合并中',
  opRebase: '变基中',
  opCherryPick: '摘取中',
  opRevert: '还原中',
  opBisect: '二分中',
  opAm: '应用补丁中',
  upstreamGone: '上游已删',
  up: '已开',
  due: '已到',
  now: '现在',
  left: '剩余',
  paceLimit: '按当前节奏',
  beforeReset: '重置前用尽',
  onTrack: '窗口内还剩',
};

const MAPS = { en: EN, 'zh-CN': ZH };

// Locale tags are case-insensitive (BCP 47), and the underscore spelling
// is the one LANG and Windows hand people (`zh_CN`, `en_US`): both used
// to fall back to English while doctor called the value unknown, even
// though the intent was unambiguous. Simplified-Chinese tags name the
// zh-CN labels; any English tag names the English ones. A bare `zh`
// stays unknown -- it does not say Simplified, and doctor already
// flags it -- as does any other language.
export function knownLocale(value) {
  if (typeof value !== 'string') return '';
  const tag = value.trim().replace(/_/g, '-').toLowerCase();
  if (tag === 'zh-cn' || tag === 'zh-hans' || tag === 'zh-hans-cn') return 'zh-CN';
  if (/^en(-[a-z0-9]+)*$/.test(tag)) return 'en';
  return '';
}

export function normalizeLocale(value) {
  return knownLocale(value) || 'en';
}

export function t(key, locale = 'en') {
  const map = MAPS[normalizeLocale(locale)] || EN;
  if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  if (Object.prototype.hasOwnProperty.call(EN, key)) return EN[key];
  return '';
}
