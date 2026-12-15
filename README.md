# gravity-hud

> English | [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/sb1733831438-maker/gravity-hud/actions/workflows/ci.yml/badge.svg)](https://github.com/sb1733831438-maker/gravity-hud/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/sb1733831438-maker/gravity-hud)](https://github.com/sb1733831438-maker/gravity-hud/releases)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](package.json)

**Unofficial.** gravity-hud is an independent open-source project. It is not affiliated with, endorsed by, or sponsored by Google. Antigravity is a trademark of Google LLC.

A real-time status line for the [Antigravity CLI](https://antigravity.google/docs/cli/statusline/) (`agy`). Two lines by default: what the agent is doing, which model, which repo, and how close you are to the context window and the quota reset. Turn on one more preset when you also want the tool it is running and the checklist it is working through.

**Compatibility:** Tested with agy 1.5.18–1.5.25.

![gravity-hud in a real agy session](assets/demo.gif)

## Install

```bash
npx github:sb1733831438-maker/gravity-hud install
```

That runs this repository's `gravity-hud` bin. An npm package is planned and is not published yet.

From a clone:

```bash
git clone https://github.com/sb1733831438-maker/gravity-hud.git
cd gravity-hud
node bin/gravity-hud.js install
```

Node.js 18 or newer. Restart `agy` after install, or run `/statusline enable` if the command was saved disabled.

## What you see

A recorded `agy` 1.5.18 session with the `full` preset: model, context bar, live tools, todos, and a subagent. The static image below is the same renderer, built from [`fixtures/session.json`](fixtures/session.json) and [`fixtures/transcript.jsonl`](fixtures/transcript.jsonl). The default install is the first two lines. `full` adds tools, subagents, todos, and cost. Sample git state in the preview is `main*`.

![gravity-hud preview](assets/hero.svg)

Plain text of that same render, colors removed:

```text
▸ TOOL · Gemini 4 Argon (Medium) · my-project · main* · plan · tasks 1
ctx █▓░░░░░░░░░░ 14% 149k · week ███████████░ 94% 6d11h · $0.42
tools ▸ run_command git · ▸ grep_search quota · view_file statusline.sh
sub 1 running · 1 done
todos 2/5 · Draw the context bar
```

Inspired by [claude-hud](https://github.com/jarrodwatts/claude-hud) by Jarrod Watts (MIT, Copyright (c) 2026 Jarrod Watts). gravity-hud is a separate program for `agy`, not a fork or a reskin of that project.

- Agent state, model and effort, project directory, and a live git branch with a `*` when the worktree is dirty.
- A context bar (used) and a quota bar (remaining) with a reset countdown from `reset_in_seconds` or `reset_time`.
- On the `full` and `line` presets, a pace chip once local samples cover ten minutes: `pace limit in ~1h20m, before reset`, or `on track, ~12% left`. The default preset stays quiet until you turn `segments.pace` on.
- Narrow terminals drop lower-priority segments instead of wrapping into a mess, and the context/quota meters shrink their bars and drop the reset countdown before either percentage disappears, so a 20-column split still shows both numbers. Width is measured in terminal cells, so CJK labels and emoji fit the same budget, and truncation never splits a grapheme. `TERM=dumb` and `--ascii` switch the bars to `#` and `-`.
- Optional lines, off in the default preset: the current and recent tools, subagents, and todo progress parsed from the conversation transcript. Subagents are counted by their real status (`running`, `waiting`, `failed`, `stopped`, `done`); only a known completion status reads as done. A tool that went to the background (a timer, a long command) stays marked running behind newer calls and settles when its own result arrives, instead of showing as running forever.
- Transcript parsing is incremental. A small cache remembers the byte offset, so a refresh does not reread the whole log.
- Zero runtime dependencies beyond Node.js.
- Missing or unknown JSON fields degrade to a dash or a short label. The process still prints a line and exits 0, so `agy` does not disable it after repeated failures.

Preview the sample without starting `agy`:

```bash
node bin/gravity-hud.js preview
node bin/gravity-hud.js preview --preset full --width 96
node bin/gravity-hud.js < fixtures/session.json
```

Flags take `--preset line` or `--preset=line` (likewise `--width`). A missing or malformed value, an unknown preset, or a flag the command does not use is an error naming the flag, instead of silently rendering with a substituted default.

## Comparison

Public projects as of November 2026. This is a feature sketch, not a scoreboard.

| | gravity-hud | [agy-powerline](https://github.com/wassim-azi/agy-powerline) | [antigravity-cli-statusline](https://github.com/AndyAWD/antigravity-cli-statusline) | [agy-hud](https://github.com/franksde/agy-hud) | [antigravity-cli-statusline](https://github.com/weby-homelab/antigravity-cli-statusline) |
| --- | --- | --- | --- | --- | --- |
| Transcript tools and todos | Yes, incremental | Session payload widgets | Large indicator set | Context, quota, model, agent | Payload fields; no transcript checklist |
| Context and quota | Bars, reset countdown, and a local burn-rate forecast | Bars, pace, and run-out forecasts | Several quota pools and locales | Compact bars | Bars, token counts, reset countdown |
| Git | Branch, dirty, ahead/behind | Branch, ahead/behind, stash, links | Branch and dirty | Limited | Branch and dirty, from the payload or local git |
| Themes | 4 presets, 16-color | Many themes and a live editor | Locales and label styles | Icon set | 256-color with Nerd Font glyphs, plus a 16-color classic mode |
| Runtime dependencies | None beyond Node.js | None | Node.js | Node.js (bundled script) | Bash and `jq`, or Windows PowerShell |
| Install | `npx github:sb1733831438-maker/gravity-hud install` | `npx agy-powerline` | `agy plugin install` | Plugin archive | `install.sh` / `install.ps1` edits `settings.json` |
| Network | Never | None claimed by the project | Not required for the status line | Can refresh quota via `agy` | Does not upload the session payload |

The `full` and `line` presets forecast quota pace from samples gravity-hud stores locally, because agy does not send a usage history. Nothing is printed until three samples cover ten minutes of the current reset window. The forecast is attached to the quota it was computed from; when that quota is not among the ones shown, it stands alone under its own label instead of riding on another pool's percent. The forecast is the straight-line burn rate used by [ccusage](https://github.com/ccusage/ccusage) blocks and by [agy-powerline](https://github.com/wassim-azi/agy-powerline)'s `formatQuotaForecast` (both MIT): usage divided by elapsed time, then compared with the reset. [Claude Code Usage Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) (MIT) is the other source of that "wait until the recent rate is real" rule. See [NOTICE](NOTICE). This project still reads the conversation transcript for tools and todos. The [Weby Homelab statusline](https://github.com/weby-homelab/antigravity-cli-statusline) is a separate Bash and PowerShell renderer with host metrics and width-packed rows.

## FAQ

**What does the default show?** Model, project, git branch (with `*` when dirty, and `↑`/`↓` when the branch is ahead or behind), context used, and quota remaining with a reset countdown.

**How do I see tools, todos, cost, and quota pace?** `gravity-hud install --preset full`, or set `"preset": "full"` in the config file. `"preset": "line"` (or `--preset line` on the render command) keeps the same facts on one row and shortens the pace chip to `~1h20m` or `~12% left`. The full preset also shows how long the transcript has been open. Pace stays blank until the local samples cover ten minutes. `"segments": { "pace": false }` turns it off.

**Does it phone home or print my email?** No network calls, and the account email from agy is never printed.

**How do I remove it?** `gravity-hud uninstall` restores the previous status line.

**Which agy versions?** 1.5.18 through 1.5.25. Newer builds should keep working as long as the status-line JSON stays compatible.

<details>
<summary>Install details, flags, and the Antigravity plugin</summary>

Pin v0.1.0:

```bash
npx github:sb1733831438-maker/gravity-hud#v0.1.0 install
```

`node bin/gravity-hud.js install` copies a small launcher to `~/.gemini/antigravity-cli/gravity-hud/`, backs up `~/.gemini/antigravity-cli/settings.json` when the file already exists, and sets:

```json
{
  "statusLine": {
    "type": "command",
    "command": "~/.gemini/antigravity-cli/gravity-hud/statusline.sh"
  }
}
```

On Windows the command is `statusline.cmd`. A leading `~` is expanded by `agy`.

```bash
node bin/gravity-hud.js install --dry-run
node bin/gravity-hud.js install --preset full
node bin/gravity-hud.js install --force    # replace a different status line command
node bin/gravity-hud.js uninstall          # restore the previous statusLine value
```

`install` will not replace an existing `statusLine.command` that is not gravity-hud unless you pass `--force`. Invalid JSON is left untouched: `uninstall` stops before deleting anything when `settings.json` does not parse (it may still point at the launcher), and `install --preset` stops before changing anything when the existing `config.json` does not parse, instead of reporting success while the preset was never saved. The new file is written in one rename and, on Unix, mode `0600`. Re-running `install` from the installed copy itself (to change preset, say) is safe: the runtime is staged and swapped in rather than deleted first. Up to five timestamped backups are kept next to `settings.json`, written `0600` even when the original was looser (older loose backups are tightened on the next install or uninstall).

Plugin install places the files and a `/gravity-hud` skill. The [plugin manifest](https://antigravity.google/docs/build-plugins/) has no status-line field, so it does not edit `settings.json` by itself:

```bash
agy plugin install https://github.com/sb1733831438-maker/gravity-hud
node ~/.gemini/config/plugins/gravity-hud/bin/gravity-hud.js install
```

You can also point `/statusline` at the launcher yourself:

```text
/statusline ~/.gemini/antigravity-cli/gravity-hud/statusline.sh
```

`node bin/gravity-hud.js doctor` reports whether the status line is configured, and names config mistakes (invalid JSON, unknown keys or segments, bad preset/theme/locale values, out-of-range `barWidth`/`gitTimeoutMs`, and color overrides that are not ANSI code strings) that would otherwise fall back to defaults, be clamped, or be ignored silently. It also names a settings command whose launcher target no longer exists (or lives at a custom path) and a launcher that is missing, not a file, or not executable, instead of reporting both as healthy. It does not print the command string or any session field.

</details>

## Configure

The installer writes a config file the first time, and will not overwrite one that already exists.

| Platform | Path |
| --- | --- |
| macOS and Linux | `~/.config/gravity-hud/config.json` |
| Windows | `%APPDATA%\gravity-hud\config.json` |

`GRAVITY_HUD_CONFIG_DIR` and `GRAVITY_HUD_HOME` override those locations. `NO_COLOR` or `GRAVITY_HUD_ASCII=1` overrides the file for a single run.

```json
{
  "preset": "compact",
  "theme": "gravity",
  "ascii": "auto",
  "color": "auto"
}
```

The installer writes those four keys. Add a `segments` object only when you want to override the preset. A `segments` object that is a complete copy of some preset is ignored, so changing `preset` to `full` switches the layout even if an older install had written every flag out.

Presets:

| Preset | Lines |
| --- | --- |
| `minimal` | State, model, git, context, quota |
| `compact` | The default. Adds project, mode, sandbox, and background task count |
| `line` | Compact on one row, plus a short pace chip (`~1h20m` or `~12% left`) |
| `full` | Compact, plus tools, subagents, transcript todos, cost, session age, and a quota pace forecast |

Themes are `gravity` (default), `dawn`, `ember`, and `mono`. They use the 16-color ANSI palette so they survive the `agy` TUI. `colors` can replace individual ANSI codes, for example `{ "model": "95", "good": "96" }`. `bars.width` sets the meter length (4–20). `gitTimeoutMs` clamps the local `git status` (50–2000, default 180).

Individual segment flags still win over the preset. Set `"tools": true` on `compact` if you only want the tool line.

`"glyphs": "nerd"` swaps the git branch mark, the ahead/behind arrows, and the context and quota marks for Nerd Font icons (the git branch icon is the one in [Starship's nerd-font preset](https://github.com/starship/starship/blob/master/docs/public/presets/toml/nerd-font-symbols.toml)). The default is plain text, so an existing config does not change. `"glyphs": "auto"` uses those icons only when `NERD_FONT=1`. ASCII mode and `TERM=dumb` stay on the plain marks. A git segment also appends `stash 2` when `git stash list` is not empty, and hides it at zero. The same status read counts changed tracked files, so a dirty branch reads `main*3` instead of `main*` when three paths changed. Unmerged paths from a merge, rebase, or cherry-pick are named separately (`main*3 conflict 2`) rather than folded into that count, and so are staged paths (`main*2 staged 1`): what the next commit will contain no longer looks the same as worktree-only edits. Untracked paths are named too (`main*2 untracked 2`, a new directory counting once): a tree whose only change is files the agent just created no longer reads as clean. An operation still in progress is named too (`main*1 merge`, `main rebase`), read from the git state files, so a merge whose conflicts are resolved and staged no longer looks like an ordinary edit. A branch whose upstream was deleted — the usual end of a merged PR branch — reads `feature gone` instead of looking fully synced. A detached HEAD reads `HEAD@5251bf5` (the short commit id from `.git/HEAD`) instead of a branch literally named `HEAD`, so it is clear new commits belong to no branch. Your own git config cannot reshape the chip: `color.status=always` and `status.aheadBehind=false` are overridden for the status read, so the branch and ahead/behind counts stay readable. A quota that resets within 24 hours also shows the local clock time, for example `2m 18:33`. A weekly countdown stays `6d11h`.

`"locale": "zh-CN"` translates the fixed labels (`READY`, `ctx`, `quota`, and the other short words). Model names, paths, and branch names stay as agy sent them. Omit `locale` and the labels stay English.

## How todos and tools are read

`agy` does not put the checklist on stdin. The status line reads `transcript_path` from the session JSON. Each line is a step. Tool calls live on `PLANNER_RESPONSE.tool_calls` (`name`, `args`). The following step (`VIEW_FILE`, `RUN_COMMAND`, `CODE_ACTION`, `GENERIC`, …) is the result.

On agy 1.5.18 the checklist is the latest `update_steps` call. `steps` is a JSON string of `{status, title}` objects, with status `pending`, `in_progress`, or `done`. Older transcripts still work:

- `write_to_file` of `task.md` (or `ArtifactMetadata.ArtifactType` of `task`) replaces the checklist from `CodeContent`.
- `replace_file_content` and `multi_replace_file_content` update matching lines from `ReplacementContent` and `ReplacementChunks`.
- `task_boundary` supplies the current task name and status when there is no checklist yet.

Marks follow the task file convention: `[ ]` pending, `[/]` in progress, `[x]` done. Checkboxes in ordinary source files are ignored. A tool chip shows a file basename or the program name, not the full command line.

The cache is a small JSON file under the config directory, mode `0600` on Unix (a looser cache from an older version is tightened on the next hit, and a symlinked cache file is neither read nor written through). It stores the transcript path, the file offset, and those short labels. Files larger than 1.5 MB are tailed (512 KB) on the first read so a refresh stays cheap; later appends are read from the saved offset.

Pace samples live in `cache/pace.json` next to that cache. Each row is a timestamp, a remaining percent, and the reset time for one quota bucket. The file is capped at 48 rows per bucket and mode `0600` on Unix. It is rewritten only every 30 seconds. A new reset window drops the previous rows. Preview renders do not write it.

## Privacy

- Labels from the payload and transcript are stripped of terminal control sequences before printing, so a branch name or todo title cannot move the cursor, clear the screen, or open a hyperlink.
- The account `email` on stdin is deleted before rendering and scrubbed if it still appears in the output. There is no option to show it.
- A tool chip never shows a signed URL's query string or a command's leading env assignments (`VAR=value`, PowerShell `$env:VAR=value`, `export`/`set VAR=value && …`): `read_url_content` shows a file name, a page slug, or the host, and `API_KEY=... npm test` shows `npm`. Targets cached by older versions are scrubbed of those shapes on load.
- The process does not open sockets and does not call `fetch`.
- It does not read `~/.ssh`, cloud credential files, or the keychain. Transcript paths that point at those locations are ignored.
- Nothing is uploaded. Config, cache, and the installed copy stay under your home directory.
- `doctor` reports whether a status line is configured. It does not print the command string, the settings file, or any session field.

See [SECURITY.md](SECURITY.md).

## Limits

- `vcs` in the [status line docs](https://antigravity.google/docs/cli/statusline/) lists `type` (`git`, `jj`, `hg`). The official example script also reads `branch` and `dirty`, which are not in that table. gravity-hud runs `git status` for branch and dirty state, and uses payload `branch` / `dirty` only when git does not return in time. `jj` and `hg` show the type, and a branch only when the payload includes one.
- The transcript step shape is not specified on the status line page. The parser follows captured agy 1.5.18 sessions (`update_steps`, `read_file`, `write_file`, `run_command`, `GENERIC` results) and the [hooks tool list](https://antigravity.google/docs/hooks/). Unknown argument names are skipped.
- The official payload example stores the transcript at `~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl`. On agy 1.5.18 that `transcript_path` is still under `~/.gemini/antigravity/brain/`, and before sign-in the conversation id is empty (`.../brain/.system_generated/logs/transcript.jsonl`), but the CLI writes the real file under `~/.gemini/antigravity-cli/brain/<id>/` (`transcript.jsonl`, with `transcript_full.jsonl` beside it). gravity-hud uses the payload path when that file exists, then the antigravity-cli path with the same id, then either brain directory. A pre-auth path with no id is skipped when the file is not there.
- `thinking` is rendered because the official example handles it. It is not in the documented `agent_state` list (`idle`, `working`, `tool_use`, `reviewing`, `authenticating`, `initializing`, `error`).
- A checklist that exists only in the head of a transcript larger than 1.5 MB can be missed until a later edit falls in the tail.
- Quota bucket ids are not a closed list. The tightest remaining bucket is shown, plus a second bucket when the terminal is at least 120 columns.

## Development

```bash
node scripts/lint.js
node --test
node scripts/render-hero.js
```

CI runs lint and `node --test` on Ubuntu, macOS, and Windows for Node.js 20 and 22. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Copyright (c) 2026 Binbin Sun.
