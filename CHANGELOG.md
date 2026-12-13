# Changelog

## Unreleased

- Width is now measured in terminal cells instead of code points, so zh-CN labels, CJK branch names, and emoji fit narrow terminals without wrapping, and truncation never splits a grapheme cluster.
- Payload and transcript labels are stripped of terminal control sequences (escape, OSC, newline, bidi overrides) before printing.

## 0.5.0

- The git chip shows how many tracked files changed, for example `main*3`. A dirty flag with no count still prints `main*`.
- A quota that resets within 24 hours also shows the local clock time next to the countdown. A longer window stays a countdown only.

## 0.4.0

- Opt-in `"glyphs": "nerd"` uses Nerd Font marks for the git branch, ahead/behind arrows, context, and quota. The default stays plain text. ASCII mode does not emit those icons.
- The git chip appends `stash 2` from `git stash list` when the count is not zero, and only when the git segment is on.
- `"locale": "zh-CN"` translates the fixed labels. Model names and paths stay unchanged. English remains the default.

## 0.3.0

- The `full` and `line` presets forecast quota pace from local samples. The chip stays blank until three samples cover ten minutes of the current reset window.
- A run-out before the reset reads `pace limit in ~1h20m, before reset`. A rate that lasts the window reads `on track, ~66% left`. The one-line preset shortens those to `~1h20m` and `~12% left`.
- The burn rate is the straight line used by ccusage and by agy-powerline's quota forecast. See NOTICE.

## 0.2.0

- Git branch shows how many commits you are ahead of or behind the upstream.
- The `full` preset shows how long the session transcript has been open.
- New `line` preset fits the status on one row.
- `gravity-hud install` prints a sample render and the uninstall command. `doctor` reports a missing launcher.
- READMEs lead with the demo, the one-line install, and an FAQ.

## 0.1.0

First release of gravity-hud, a local status line for the Antigravity CLI (`agy`).

- Two-line default: agent state, model, project, git branch and dirty marker, context bar, quota bar with reset countdown.
- Optional lines for recent tools, subagents, transcript todos, and cost (`full` preset).
- Incremental transcript cache for tool activity and `task.md` checklists.
- `gravity-hud install` / `uninstall` edit `settings.json` with a backup and restore the previous command.
- Themes `gravity`, `dawn`, `ember`, and `mono`, plus an ASCII bar fallback.
- The account email is never printed. The process does not use the network.
- A git repository with no commits shows the branch name. `git status` prints `No commits yet on <branch>` (older git: `Initial commit on <branch>`).
- Signed-in agy 1.5.18 sessions: find the transcript under `~/.gemini/antigravity-cli/brain/` when the payload path is missing, decode JSON-string tool arguments, read `update_steps` checklists, and summarize subagents by count. `gravity-hud --preset` applies while rendering, and a saved preset snapshot no longer blocks a preset change.
