# Changelog
## Unreleased

- Two quota pools on the same window now name the pool: `gemini-weekly` and `claude-weekly` both labeled as `week`, so a wide terminal printed `week 20%  week 90%` with no way to tell which model was about to run out. Colliding labels gain the pool name from the id (`claude week`, `gemini week`), including a standalone pace forecast for a pool outside the ones shown; a label with no collision keeps the short form, and ids with no pool name to borrow fall back to the whole id.

- A quota window spelled out in words now keeps its count: only the compact `5h`/`7d` id spellings were parsed, so a `5-hour` pool read `hour`, a `7-day` pool read `day` — a weekly window posing as a daily one — and `monthly` printed in full. `5-hour`/`5_hours` read `5h`, `7-day` reads `7d`, `24-hour` reads `day` (as `24h` already did), `2-weeks` reads `2w`, and `monthly`/`hourly`/`yearly` read `month`/`hour`/`year` (月/时/年 in zh-CN). The reset countdown rounds into the next unit at its boundary too: 59m30s read `60m`, now `1h`.

- Status spellings are heard the same way everywhere: a subagent `in-progress` or `waiting-for-confirmation` (or `WAITING FOR CONFIRMATION`, `timed-out`) used to fall into the `other` bucket, and an agent state of `tool-use` / `Tool Use` printed verbatim as an unknown state, because only the transcript step parser normalized case and separator. Subagent and agent-state lookups now follow that rule; a genuinely unknown status still reads as `other` / prints as itself.

- A transcript step now settles a tool only on a known terminal status. Any status outside the running set used to count as success, so an intermediate state this build had never seen (`WAITING_FOR_CONFIRMATION`, `PAUSED`), a hyphenated spelling (`in-progress`), or a result record with no status at all settled the oldest running tool as done — and the real result that followed then settled the next tool, shifting every later chip by one. Statuses are normalized for case and separator, waiting/paused spellings leave the FIFO queue like `RUNNING`, `completed`-style spellings settle as done, and an unknown or missing status settles nothing. `update_steps` statuses follow the same normalization.

- Config enum values are heard in the spellings people type: `preset`, `theme`, `glyphs`, and `layout` match case-insensitively (`"Full"`, `"Dawn"`, `"Line"`), `ascii`/`color` accept `"True"`/`"OFF"`-style strings, and `locale` accepts the BCP 47 / `LANG` spellings (`zh-cn`, `zh_CN`, `zh-Hans`, `en_US`). Each used to miss the exact-match lookup and silently fall back to the default — compact preset, gravity theme, English labels — while `doctor` reported the value as unknown. `--preset Full` follows the same rule and install writes the canonical name. Genuinely unknown values (including a bare `zh`) still fall back and are still named by `doctor`.

- A tool chip now names the command after shell setup, not the setup itself: `cd /repo && npm test` and `source .venv/bin/activate && pytest` — the commonest agent command shapes — read as `cd` and `source`, and a leading redirection (`>build.log npm test`) named the log file. Setup builtins (`cd`/`pushd`/`popd`/`source`/`.`/`set`/`umask`/`ulimit`) followed by a `&&`/`;` segment and leading redirections are skipped, with assignments and wrappers after them stripped as usual; a bare `cd /repo`, a trailing separator, and a `||` fallback still name the setup word.

- Scaled counts now carry into the next unit when rounding crosses a boundary: 999,500 tokens read `1000k`, 999,950,000 read `1000m`, and a $999,999.999 cost read `$1000000.00`, because the unit was chosen from the raw value and only then rounded. They now read `1m`, `1b`, and `$1m`; values below the boundary (`999k`) are unchanged.

- `NO_COLOR` now works by presence, as its spec requires: it was read as a truthy string, so `NO_COLOR=` — the empty spelling several shells and CI templates export — rendered in color anyway, even over an explicit `"color": true`. Any value, empty or `0` included, turns color off. The project-specific `GRAVITY_HUD_NO_COLOR` hears an explicit off spelling instead: `=0`/`false`/`no`/`off` no longer disables color precisely because the user asked it not to (it still does not force color over an explicit config choice), and any other value, empty included, disables as before.

- The git probe now runs in the C locale: it parses git's own header words (`ahead`, `behind`, `gone`, `No commits yet on ...`), which git translates under the user's locale, so a zh-CN header (`[领先 2]`) read as fully synced and an unborn branch (`尚无提交，位于 main`) printed the whole sentence as the branch name. `LC_ALL`/`LANGUAGE` are pinned for the status and stash reads, alongside the existing color and ahead/behind config overrides; branch names still pass through unchanged.

- A Windows project path now names only the project, on any platform: the label used the host's `path.basename`, which knows only its own separator, so a Windows `project_dir` reaching a POSIX/WSL render printed the whole path — username included — as the project segment, and a Windows `transcript_path` failed the transcript name check outright. Both now split on either separator (as the transcript target shortener already did); dot segments resolve lexically (`proj/.` still names the project, `proj/..` its parent) and a bare root or drive names nothing.

- A wrapped command now names the program it runs, not the wrapper: only `env`/`command`/`exec`/`nohup`/`time`/`sudo` used to be transparent, so `timeout 30 npm test` read as `timeout`, `bash -c 'npm test'` as `bash`, `xargs -I{} echo {}` as `xargs`, and `sudo -h host npm` named the host because most flag arguments were not skipped. `timeout` (past its duration), `nice`, `stdbuf`, `ionice`, `watch`, `xargs`, `doas`, `runuser`, and `setsid` are unwrapped with their flag arguments, a shell's `-c`/`-Command`/`/c` script (and `env -S`, `runuser -c`) is parsed by the same rules so an assignment inside it never reaches the chip or the cache, and a bare wrapper still names itself.

- Invisible format characters no longer hide in a label: Unicode tag characters (which mirror ASCII invisibly), zero-width space, word joiner, and soft hyphen passed the control/bidi scrub, so a branch or model name could carry a hidden sentence and pad its measured width. They are stripped before printing and charged no width; variation selectors and ZWJ/ZWNJ, which emoji and Persian/Arabic text need, are kept.

- A dirty jj or hg tree no longer reads as clean: no local probe runs for those types, so the payload `dirty` flag is their only dirty signal, but it was hardcoded to false when collected and ignored when rendered (`jj main` either way). It now shows the same mark as a git branch with no file count (`jj main*`, or `jj*` with no branch in the payload), with the dirty color to match.

- Names inherited from `Object.prototype` are no longer mistaken for real ones: a config preset or theme of `constructor`/`toString` passed the plain lookup (`PRESETS['constructor']` is a function), so the segments spread to nothing, `doctor` reported the config ok, and a `constructor` theme crashed the render; an `agent_state` of `constructor` printed `undefined` and interpolated that function into the ANSI escape sequence as the color code. Preset, theme, state, and command lookups now require own keys, unknown names fall back or are named as before, and only a numeric code list can reach an escape sequence.

- A huge change list no longer makes the git chip vanish: tens of thousands of changed paths overflowed the status probe's output buffer (and a slow filesystem could time it out mid-list), so the whole chip disappeared exactly when the tree was at its dirtiest. The branch line and the head of the list that already arrived are parsed, and the counts read as lower bounds (`main*15000+ untracked 14998+`) instead of posing as exact. A capped read that saw no entries still proves nothing and shows no chip, rather than a clean tree.

- A leading UTF-8 byte order mark no longer blanks the config, settings, or session: JSON saved by a Windows editor or shell starts with one and `JSON.parse` rejects it, so a BOM `config.json` silently fell back to defaults (doctor called it invalid JSON and `install --preset` refused to run), doctor called a BOM `settings.json` invalid while install accepted it, and a BOM session payload parsed as no session at all. One leading BOM is stripped at every JSON entry point; genuinely malformed JSON still fails as before.

- A relative `XDG_CONFIG_HOME` or `APPDATA` no longer moves the config and cache into the current directory: both were honored as given, so a relative value put `config.json` and the cache (transcript path, todo titles, pace samples) under whatever project agy ran in, where they could be committed with it. Relative values are ignored, as the XDG spec requires, and the home-based default applies; absolute values and the explicit `GRAVITY_HUD_*` overrides are unchanged.

- Environment overrides now work in both directions. `GRAVITY_HUD_ASCII` was one-way (`=1` overrode the config file, `=0` was never heard), so there was no way to preview the Unicode bars once over an `"ascii": true` config or a dumb terminal; `yes`/`on`/`off` spellings are heard too, and `--ascii` still outranks an inherited `=0`. With `"color": "auto"` the standard signals apply: `CLICOLOR=0` and `FORCE_COLOR=0` turn color off, `FORCE_COLOR`/`CLICOLOR_FORCE` turn it on even on a dumb terminal, and an explicit config choice (or `--no-color`) still wins over a force signal. `GRAVITY_HUD_GLYPHS=0` now opts this HUD out of a shell-wide `NERD_FONT=1` instead of being shadowed by it.

- Long durations and huge amounts stay bounded and readable: a multi-day session read as a four-digit hour count (`60990h25m` for a years-old transcript) and a reset in the wrong unit as a twelve-digit day count; both now scale (`2d12h`, `6.5y`, `3.2e7y`). A session start far in the future is omitted instead of reading as a fresh `0s` (a little clock skew still does), and a huge cost or `task_count` prints scaled (`$1.2m`, `tasks 1.0e21`) instead of every digit or `1e+21`. Plausible values are unchanged: exact cents, exact small counts, `6d11h` weekly countdowns.

- The account email scrub now catches the spellings that used to print: it matched only the exact payload string, so a case variant in a model name or todo title (`USER@EXAMPLE.COM` against a lowercase payload email, or any address when the payload value was padded with spaces) went through, and a narrow terminal that truncated a label inside the address left `user@example.c…` behind. Scrubbing is case-insensitive and also removes a truncated prefix that reaches the `@`; a different address sharing the stem (`user@example.org`) is left alone.

- The stash count no longer spawns a second git process on every render: it is counted from the `refs/stash` reflog (the same entries `git stash list` prints, including from a linked worktree via the common dir), falling back to the spawn only for shapes the filesystem cannot settle, such as a stash ref with no reflog or a repository found through `GIT_DIR`. A very long stash stack also keeps counting instead of silently dropping the segment when the spawn's output buffer filled.

- Counts that cannot be counts now read as unknown instead of as numbers: a negative token count clamped the context bar to a real-looking 0%, an `Infinity` token count (JSON `1e999`) clamped it to 100% with blank `in`/`cache` details, `task_count` printed the literal word `Infinity`, and a negative `remaining_amount` printed as a negative balance. The context meter shows `ctx —` (a negative `used_percentage` still falls back to valid token counts), the impossible fields are omitted, and a huge balance prints bounded (`1.0e21`) instead of eating the row.

- The transcript cache no longer resumes from a replaced file: it fingerprints the first bytes and the bytes just before the cached offset, and a transcript that was replaced or rewritten in place (even regrown past the cached size, where size alone looked like an append) is reparsed instead of keeping the previous incarnation's tools and todos and skipping the new head. A cache written before fingerprints is trusted only while the file is unchanged.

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
