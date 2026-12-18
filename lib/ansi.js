const ANSI = /\x1b\[[0-9;]*m/g;

// Payload and transcript strings are untrusted: a model name, branch, or
// todo title must not be able to move the cursor, clear the screen, open
// an OSC 8 hyperlink, or start a new status line. Strip C0/C1 controls
// (tab and newline become a space) and bidi overrides that can spoof
// what a label says. ZWJ/ZWNJ stay: emoji sequences and Persian/Arabic
// text need them.
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

// Default-ignorable format characters print as nothing but still ride
// along in a label: a branch or model name can carry a whole hidden
// sentence in Unicode tag characters (U+E0020–U+E007F mirrors ASCII),
// and zero-width space / word joiner / soft hyphen pad a label invisibly
// while the width count charged a cell for each. Strip them like the
// controls above, and charge no width if one reaches the measurer
// anyway. Variation selectors stay: emoji presentation (❤️) and CJK
// ideograph variants need them, as do ZWJ/ZWNJ above.
function isDefaultIgnorable(cp) {
  return cp === 0x00ad // soft hyphen
    || cp === 0x034f // combining grapheme joiner
    || (cp >= 0x115f && cp <= 0x1160) // Hangul fillers
    || (cp >= 0x17b4 && cp <= 0x17b5) // Khmer inherent vowels
    || (cp >= 0x180b && cp <= 0x180f) // Mongolian variation selectors / vowel separator
    || cp === 0x200b // zero-width space
    || (cp >= 0x2060 && cp <= 0x206f) // word joiner, invisible math, deprecated formats
    || cp === 0x3164 // Hangul filler
    || cp === 0xffa0 // halfwidth Hangul filler
    || (cp >= 0xfff0 && cp <= 0xfffb) // specials / interlinear annotation
    || (cp >= 0x1bca0 && cp <= 0x1bca3) // shorthand format controls
    || (cp >= 0x1d173 && cp <= 0x1d182) // musical format controls
    || (cp >= 0xe0000 && cp <= 0xe00ff); // language tag + tag characters
}

export function sanitizeText(value) {
  const clean = String(value).replace(/[\t\n\r]/g, ' ').replace(CONTROLS, '');
  return [...clean].filter((char) => !isDefaultIgnorable(char.codePointAt(0))).join('');
}

// A boolean environment flag, in the spellings people actually export:
// `1`/`true`/`yes`/`on` enable, `0`/`false`/`no`/`off` disable, anything
// else (including unset and empty) says nothing and lets the next signal
// decide. Case and padding do not matter.
export function envFlag(value) {
  if (typeof value !== 'string') return null;
  const flag = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(flag)) return true;
  if (['0', 'false', 'no', 'off'].includes(flag)) return false;
  return null;
}

export function stripAnsi(value) {
  return String(value).replace(ANSI, '');
}

const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

export function graphemes(value) {
  const text = String(value);
  if (!segmenter) return [...text];
  return [...segmenter.segment(text)].map((part) => part.segment);
}

// Terminal cell width of one code point: 2 for East Asian wide/fullwidth
// and emoji presentation, 0 for combining marks and joiners, else 1.
// Nerd Font private-use glyphs count as 1, matching how they render in
// a status line cell.
function codePointWidth(cp) {
  if (isDefaultIgnorable(cp)) return 0;
  if (cp === 0x200c || cp === 0x200d) return 0; // ZWNJ / ZWJ
  if (cp >= 0xfe00 && cp <= 0xfe0f) return 0; // variation selectors
  if (cp >= 0xe0100 && cp <= 0xe01ef) return 0;
  if (cp < 0x300) return cp < 0x20 || (cp >= 0x7f && cp < 0xa0) ? 0 : 1;
  if (
    (cp >= 0x300 && cp <= 0x36f) || // combining diacriticals
    (cp >= 0x483 && cp <= 0x489) ||
    (cp >= 0x591 && cp <= 0x5bd) ||
    cp === 0x5bf ||
    (cp >= 0x5c1 && cp <= 0x5c2) ||
    (cp >= 0x5c4 && cp <= 0x5c7) ||
    (cp >= 0x610 && cp <= 0x61a) ||
    (cp >= 0x64b && cp <= 0x65f) ||
    cp === 0x670 ||
    (cp >= 0x6d6 && cp <= 0x6dc) ||
    (cp >= 0x6df && cp <= 0x6e4) ||
    (cp >= 0x6e7 && cp <= 0x6e8) ||
    (cp >= 0x6ea && cp <= 0x6ed) ||
    (cp >= 0x711 && cp <= 0x71a) ||
    cp === 0x74a ||
    (cp >= 0x7a6 && cp <= 0x7b0) ||
    (cp >= 0x7eb && cp <= 0x7f3) ||
    (cp >= 0x816 && cp <= 0x819) ||
    (cp >= 0x81b && cp <= 0x823) ||
    (cp >= 0x825 && cp <= 0x827) ||
    (cp >= 0x829 && cp <= 0x82d) ||
    (cp >= 0x859 && cp <= 0x85b) ||
    (cp >= 0x8d3 && cp <= 0x902) ||
    cp === 0x93a ||
    cp === 0x93c ||
    (cp >= 0x941 && cp <= 0x948) ||
    cp === 0x94d ||
    (cp >= 0x951 && cp <= 0x957) ||
    (cp >= 0x962 && cp <= 0x963) ||
    cp === 0x981 ||
    cp === 0x9bc ||
    (cp >= 0x9c1 && cp <= 0x9c4) ||
    cp === 0x9cd ||
    (cp >= 0x9e2 && cp <= 0x9e3) ||
    (cp >= 0xfe20 && cp <= 0xfe2f)
  ) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
    cp === 0x2329 || cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || // CJK radicals..Yi
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) || // fullwidth forms
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x16fe0 && cp <= 0x16fe4) ||
    (cp >= 0x17000 && cp <= 0x187f7) ||
    (cp >= 0x18800 && cp <= 0x18cd5) ||
    (cp >= 0x1b000 && cp <= 0x1b2fb) ||
    cp === 0x1f004 ||
    cp === 0x1f0cf ||
    cp === 0x1f18e ||
    (cp >= 0x1f191 && cp <= 0x1f19a) ||
    (cp >= 0x1f200 && cp <= 0x1f320) ||
    (cp >= 0x1f32d && cp <= 0x1f335) ||
    (cp >= 0x1f337 && cp <= 0x1f37c) ||
    (cp >= 0x1f37e && cp <= 0x1f393) ||
    (cp >= 0x1f3a0 && cp <= 0x1f3ca) ||
    (cp >= 0x1f3cf && cp <= 0x1f3d3) ||
    (cp >= 0x1f3e0 && cp <= 0x1f3f0) ||
    cp === 0x1f3f4 ||
    (cp >= 0x1f3f8 && cp <= 0x1f43e) ||
    cp === 0x1f440 ||
    (cp >= 0x1f442 && cp <= 0x1f4fc) ||
    (cp >= 0x1f4ff && cp <= 0x1f53d) ||
    (cp >= 0x1f54b && cp <= 0x1f54e) ||
    (cp >= 0x1f550 && cp <= 0x1f567) ||
    cp === 0x1f57a ||
    (cp >= 0x1f595 && cp <= 0x1f596) ||
    cp === 0x1f5a4 ||
    (cp >= 0x1f5fb && cp <= 0x1f64f) ||
    (cp >= 0x1f680 && cp <= 0x1f6c5) ||
    cp === 0x1f6cc ||
    (cp >= 0x1f6d0 && cp <= 0x1f6d2) ||
    (cp >= 0x1f6d5 && cp <= 0x1f6d7) ||
    (cp >= 0x1f6dc && cp <= 0x1f6df) ||
    (cp >= 0x1f6eb && cp <= 0x1f6ec) ||
    (cp >= 0x1f6f4 && cp <= 0x1f6fc) ||
    (cp >= 0x1f7e0 && cp <= 0x1f7eb) ||
    cp === 0x1f7f0 ||
    (cp >= 0x1f90c && cp <= 0x1f93a) ||
    (cp >= 0x1f93c && cp <= 0x1f945) ||
    (cp >= 0x1f947 && cp <= 0x1f9ff) ||
    (cp >= 0x1fa70 && cp <= 0x1fa74) ||
    (cp >= 0x1fa78 && cp <= 0x1fa7c) ||
    (cp >= 0x1fa80 && cp <= 0x1fa86) ||
    (cp >= 0x1fa90 && cp <= 0x1faac) ||
    (cp >= 0x1fab0 && cp <= 0x1faba) ||
    (cp >= 0x1fac0 && cp <= 0x1fac5) ||
    (cp >= 0x1fad0 && cp <= 0x1fad9) ||
    (cp >= 0x1fae0 && cp <= 0x1fae7) ||
    (cp >= 0x1faf0 && cp <= 0x1faf6) ||
    (cp >= 0x20000 && cp <= 0x2fffd) ||
    (cp >= 0x30000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

// Width of one grapheme cluster: a ZWJ emoji sequence or a flag is one
// glyph two cells wide; a base letter plus combining marks is one cell.
export function graphemeWidth(cluster) {
  let width = 0;
  for (const char of cluster) {
    const w = codePointWidth(char.codePointAt(0));
    if (w === 2) return 2;
    width += w;
  }
  return Math.min(width, 2);
}

export function displayWidth(value) {
  let width = 0;
  for (const cluster of graphemes(stripAnsi(value))) {
    width += graphemeWidth(cluster);
  }
  return width;
}

export function visibleLength(value) {
  return displayWidth(value);
}

export function style(text, { color, bold, dim } = {}, enabled = true) {
  const clean = sanitizeText(text);
  if (!clean) return '';
  if (!enabled) return clean;
  const codes = [];
  if (bold) codes.push('1');
  if (dim) codes.push('2');
  // Only a numeric code list may reach the escape sequence: a lookup
  // that handed back a non-string (an inherited Object.prototype
  // member, say) used to be interpolated into the sequence verbatim.
  if (color && /^\d{1,3}(;\d{1,3})*$/.test(String(color))) codes.push(String(color));
  if (!codes.length) return clean;
  return `\x1b[${codes.join(';')}m${clean}\x1b[0m`;
}

export function paint(spans, enabled) {
  let out = '';
  for (const span of spans) {
    out += style(span.text, span, enabled);
  }
  return out;
}
