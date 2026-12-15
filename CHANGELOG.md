# Changelog

## Unreleased

- The pace forecast now names the quota it belongs to. It used to print after whichever quota sorted first (least remaining), even when that quota sent no reset time and the forecast came from another pool — a weekly run-out read as if the daily pool were about to exhaust. The forecast attaches to its own quota, and when that quota is not among the ones shown it stands alone under its label (`week pace limit in ~1h20m`).

- Settings backups are now private: a plain copy inherited the source mode, so a `0644` `settings.json` left up to five equally readable backups beside the `0600` file install writes. Backups are written through the atomic `0600` path, older loose backups are tightened on the next install or uninstall, and a symlink planted at an atomic-write temp path (settings, config, pace cache) is removed instead of written through.

- The transcript cache is now private: it holds the transcript path, todo titles, task names, and tool targets, but landed with the process umask (`0644` on a typical Unix setup) while the pace cache was already `0600`. New caches are written `0600`, a looser cache from an older version is tightened on the next hit instead of waiting for an append, and a symlinked cache file is neither read nor written through.

- Re-running `install` from the installed copy itself (for example `gravity-hud install --preset full` to change preset) no longer destroys the install: the runtime directories are staged beside their targets and swapped in, instead of being deleted before the copy — with root and destination the same tree, the delete removed the source and the copy failed, leaving no `lib/`. A failed copy now also leaves the previous runtime intact.

- The git chip no longer breaks under the user's own git config: `color.status=always` injected escape sequences into the branch, ahead count, and XY codes the chip parses, and `status.aheadBehind=false` collapsed ahead/behind into `[different]`. The status read now overrides both, and the parser strips escapes defensively.

- `doctor` no longer calls a dead install healthy: a settings command pointing at a launcher path that no longer exists reads `settings gravity-hud (command target missing)` (a working custom path is named as custom), and the launcher line distinguishes `missing`, `not a file`, and `not executable` from `ok`. Both used to pass on name/existence alone while agy ran a dead path or a file without its executable bit.

- The git chip names untracked paths (`main*2 untracked 2`, zh-CN `未跟踪`, a new directory counting once) from the same `git status` read. The read used `-uno`, so a tree whose only change was files the agent just created rendered as clean.

- The git chip names staged paths (`main*2 staged 1`, zh-CN `已暂存`) from the index column of the same `git status` read. A change already staged for the next commit used to look identical to a worktree-only edit; unmerged paths still count as conflicts, not staged.

- Tool chips no longer leak secrets from their target: a signed URL's query string (`report.pdf?token=...`), an opaque share-token path segment, URL userinfo, and a command's leading `VAR=value` assignments (`API_KEY=... npm test` showed the assignment) are stripped before the target is printed or written to the transcript cache. `read_url_content` shows a file name, a page slug, or the host; a wrapped command (`env FOO=bar python3`, `sudo -u root systemctl`) names the real program. Cached targets from older versions are scrubbed of those shapes on load. The PowerShell/Nushell spellings (`$env:API_KEY="…"; npm test`, `$env.API_KEY = …`) and declare-word prefixes (`export`/`set API_KEY=… && npm test`) are stripped the same way; they used to put the assignment itself on the chip.

- `doctor` now also names config values that would be clamped or ignored instead of reporting `config ok`: a `barWidth`/`bars.width` outside 4–20 (a negative one silently reverted to the automatic width), a `gitTimeoutMs` outside 50–2000, unknown keys inside `bars`, setting both `barWidth` and `bars.width`, and `colors` overrides that are not ANSI code strings (including a `state` override, which never took effect).

- Invalid JSON no longer half-applies: `uninstall` with an unparseable `settings.json` stops before deleting the installed files (the settings may still point at the launcher), and `install --preset` with an unparseable existing `config.json` stops before changing anything instead of reporting success while the preset was never saved.

- CLI flags accept the equals form (`--preset=line`, `--width=100`), and bad flag use is named instead of silently defaulted: a missing value, a non-numeric `--width`, an unknown preset on any command, or a flag the command does not use (`preview --force`) now exits 1 saying which flag is wrong.

- `--preset line` on the render command now actually renders one row: it swapped only the segment set and left the stacked layout in place, so the one-line preset printed two lines (the preview was correct). A saved line preset likewise yields to `--preset compact`, while an explicit `"layout": "line"` in the config survives a non-line preset flag.

- A detached HEAD reads `HEAD@5251bf5` instead of a branch literally named `HEAD`. The commit id comes from the `.git/HEAD` file, so there is no extra probe, and a real branch is never relabeled.

- The git chip names a deleted upstream (`feature gone`, zh-CN `上游已删`) from the same `git status` read. A merged PR branch whose remote was deleted used to read as fully synced, with no hint the next push has nowhere to go.

- A tool that went to the background (a `schedule` timer, a long command) can now settle: foreground results still pair with the newer calls first, but a terminal step with no foreground call waiting settles the background one instead of leaving it `running` forever and dropping its error. The tools line also marks every running/failed tool in view, not just the newest.

- Subagents are counted by their real status (`1 waiting · 1 failed`), instead of every non-running subagent reading as `done`. Only a known completion status counts as done; an unrecognized status is shown as `other`.

- The git chip names an operation still in progress (`main*1 merge`, `main rebase`, cherry-pick/revert/bisect/am), read from the git state files with no extra probe. A merge whose conflicts are resolved and staged used to look like an ordinary edit.

- The git chip now names unmerged paths separately, for example `main*3 conflict 2`, instead of folding a merge/rebase conflict into the plain dirty count. The count comes from the same `git status` read, so there is no extra probe.

- `doctor` now names config mistakes (invalid JSON, unknown keys or segments with a did-you-mean suggestion, bad preset/theme/locale values) instead of reporting `config ok` while defaults silently take over.

- Narrow terminals now shrink the context/quota meters (shorter bars, no reset countdown, then no bars) before dropping a segment, so the quota percentage survives in a 20-column split instead of vanishing below 40 columns.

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
