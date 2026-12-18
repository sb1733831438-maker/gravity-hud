// Opt-in Nerd Font marks. The git-branch icon is the one Starship ships in
// docs/public/presets/toml/nerd-font-symbols.toml ([git_branch], U+F418,
// nf-oct-git_branch). The arrows, stash, context, and quota marks are the
// Font Awesome private-use codepoints bundled by Nerd Fonts. Plain text stays
// the default. ASCII and a dumb terminal never emit these, which is the
// fallback when the terminal has no Nerd Font.

export const NERD = {
  git: '\u{f418}',
  ahead: '\u{f062}',
  behind: '\u{f063}',
  stash: '\u{f187}',
  context: '\u{f1c0}',
  quota: '\u{f080}',
};

export function useNerd(config, env = process.env, ascii = false) {
  if (ascii) return false;
  const choice = config && config.glyphs;
  if (choice === 'nerd') return true;
  if (choice === 'auto') {
    // The project-specific variable wins over the generic one, so
    // `GRAVITY_HUD_GLYPHS=0` can opt this HUD out of a shell-wide
    // `NERD_FONT=1`; it used to be read only when NERD_FONT was unset.
    const specific = typeof env.GRAVITY_HUD_GLYPHS === 'string' ? env.GRAVITY_HUD_GLYPHS.trim() : '';
    const signal = (specific || String(env.NERD_FONT || '')).trim().toLowerCase();
    return ['1', 'true', 'yes', 'on', 'nerd'].includes(signal);
  }
  return false;
}
