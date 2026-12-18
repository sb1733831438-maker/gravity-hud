import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseJsonText } from './format.js';
import { homeDir } from './paths.js';

const SENSITIVE = /[/\\](\.ssh|\.gnupg|\.aws|keychains?|Library[/\\]Keychains)[/\\]|id_rsa|id_ed25519|id_ecdsa|\.pem$|credentials|\.netrc|secret/i;

export function isSafeTranscript(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\0')) return false;
  // Both separators, like the project label: a Windows transcript_path
  // on a POSIX render otherwise fails the name check outright and the
  // transcript features silently never load.
  const base = filePath.split(/[\\/]+/).filter(Boolean).pop() || '';
  if (base !== 'transcript.jsonl' && base !== 'transcript_full.jsonl') return false;
  if (SENSITIVE.test(filePath)) return false;
  return true;
}

export function parseSession(raw) {
  const empty = { session: {}, redact: [] };
  if (typeof raw !== 'string' || !raw.trim()) return empty;
  let data;
  try {
    data = parseJsonText(raw);
  } catch {
    return empty;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return empty;
  const redact = [];
  if (typeof data.email === 'string' && data.email.trim()) {
    redact.push(data.email.trim());
    delete data.email;
  }
  return { session: data, redact };
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The account email is never printed, but an exact-match scrub let two
// spellings through: a case variant (`USER@EXAMPLE.COM` in a model name
// or todo title, against a lowercase payload email) and a truncation
// prefix, where a narrow terminal cut the address to `user@example.c…`
// and the full string no longer existed to match. Scrub
// case-insensitively, and also remove a truncated prefix — one that
// reaches the `@` and ends at a boundary (ellipsis, separator, ANSI
// reset, end of line), so a different address that merely shares the
// stem (`user@example.org`) is left alone.
export function scrub(text, redact) {
  let out = String(text);
  for (const raw of redact || []) {
    if (typeof raw !== 'string') continue;
    const secret = raw.trim();
    if (secret.length < 3) continue;
    out = out.replace(new RegExp(escapeRegExp(secret), 'gi'), '');
    const at = secret.indexOf('@');
    if (at < 1) continue;
    for (let length = secret.length - 1; length > at; length -= 1) {
      const prefix = escapeRegExp(secret.slice(0, length));
      const pattern = new RegExp(`${prefix}(?=$|…|\\.\\.\\.|\\x1b|[\\s·|])`, 'gi');
      if (pattern.test(out)) {
        out = out.replace(pattern, '');
      }
    }
  }
  return out;
}

function safeConversationId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(value);
}

const PLAIN_BRAIN = '/.gemini/antigravity/brain/';
const CLI_BRAIN = '/.gemini/antigravity-cli/brain/';

export function alternateTranscriptPath(filePath) {
  if (typeof filePath !== 'string' || !filePath) return '';
  const slash = filePath.includes('\\') ? '\\' : '/';
  const plain = `${slash}.gemini${slash}antigravity${slash}brain${slash}`;
  const cli = `${slash}.gemini${slash}antigravity-cli${slash}brain${slash}`;
  if (filePath.includes(plain)) return filePath.replace(plain, cli);
  if (filePath.includes(cli)) return filePath.replace(cli, plain);
  if (filePath.includes(PLAIN_BRAIN)) return filePath.replace(PLAIN_BRAIN, CLI_BRAIN);
  if (filePath.includes(CLI_BRAIN)) return filePath.replace(CLI_BRAIN, PLAIN_BRAIN);
  return '';
}

export function resolveTranscriptPath(session, env = process.env) {
  const source = session && typeof session === 'object' ? session : {};
  const given = typeof source.transcript_path === 'string' ? source.transcript_path.trim() : '';
  const id = safeConversationId(source.conversation_id)
    ? source.conversation_id
    : safeConversationId(source.session_id)
      ? source.session_id
      : '';
  const ordered = [];
  const push = (candidate) => {
    if (!candidate || ordered.includes(candidate) || !isSafeTranscript(candidate)) return;
    ordered.push(candidate);
  };
  if (given) {
    push(given);
    push(alternateTranscriptPath(given));
  }
  if (id) {
    const home = homeDir(env);
    for (const rootName of ['antigravity-cli', 'antigravity']) {
      for (const fileName of ['transcript.jsonl', 'transcript_full.jsonl']) {
        push(path.join(home, '.gemini', rootName, 'brain', id, '.system_generated', 'logs', fileName));
      }
    }
  }
  for (const candidate of ordered) {
    if (existsSync(candidate)) return candidate;
  }
  return '';
}
