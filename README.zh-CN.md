# gravity-hud

> [English](README.md) | 简体中文

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/sb1733831438-maker/gravity-hud/actions/workflows/ci.yml/badge.svg)](https://github.com/sb1733831438-maker/gravity-hud/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/sb1733831438-maker/gravity-hud)](https://github.com/sb1733831438-maker/gravity-hud/releases)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](package.json)

**非官方项目。** gravity-hud 是独立的开源软件，与 Google 没有附属、背书或赞助关系。Antigravity 是 Google LLC 的商标。

这是 [Antigravity CLI](https://antigravity.google/docs/cli/statusline/)（`agy`）的实时状态栏。默认两行：代理在做什么、当前模型、所在仓库，以及上下文窗口和配额重置还剩多少。需要看到正在运行的工具和任务清单时，再打开 `full` 预设。

**兼容性：** 已在 agy 1.5.18–1.5.25 上验证。

![gravity-hud 在真实 agy 会话中](assets/demo.gif)

## 安装

```bash
npx github:sb1733831438-maker/gravity-hud install
```

这条命令运行本仓库的 `gravity-hud` 可执行文件。npm 包在计划中，目前还没有发布。

也可以从克隆安装：

```bash
git clone https://github.com/sb1733831438-maker/gravity-hud.git
cd gravity-hud
node bin/gravity-hud.js install
```

需要 Node.js 18 或更新版本。安装后重启 `agy`；如果命令被保存成禁用状态，运行 `/statusline enable`。

## 你会看到什么

这是一段真实的 `agy` 1.5.18 会话录像，使用 `full` 预设，可以看到模型、上下文条、正在调用的工具、待办，以及一个子代理。下面的静图是同一套渲染器的输出，来自 [`fixtures/session.json`](fixtures/session.json) 和 [`fixtures/transcript.jsonl`](fixtures/transcript.jsonl)，生成文件为 `assets/hero.svg`。默认安装只显示前两行。`full` 预设额外显示工具、子代理、待办和费用。预览里的 git 状态是示例值 `main*`。

![gravity-hud 预览](assets/hero.svg)

同一段输出去掉颜色后的纯文本：

```text
▸ TOOL · Gemini 4 Argon (Medium) · my-project · main* · plan · tasks 1
ctx █▓░░░░░░░░░░ 14% 149k · week ███████████░ 94% 6d11h · $0.42
tools ▸ run_command git · ▸ grep_search quota · view_file statusline.sh
sub 1 running · 1 done
todos 2/5 · Draw the context bar
```

灵感来自 Jarrod Watts 的 [claude-hud](https://github.com/jarrodwatts/claude-hud)（MIT，Copyright (c) 2026 Jarrod Watts）。gravity-hud 是为 `agy` 另写的程序，不是该项目的分叉或换皮。

- 代理状态、模型与 effort、项目目录（只显示目录名，路径用哪种分隔符都一样——Windows 的 `project_dir` 不会把整条路径印出来），以及本地 git 分支。工作区有未提交改动时，分支名后带 `*`。
- 上下文条（已用）和配额条（剩余），重置倒计时来自 `reset_in_seconds` 或 `reset_time`。
- `full` 和 `line` 预设在本地样本覆盖十分钟后显示节奏：`pace limit in ~1h20m, before reset`，或 `on track, ~12% left`。默认预设保持安静，除非把 `segments.pace` 打开。
- 窄终端会丢掉低优先级片段，而不是把一行拆乱；上下文/配额仪表会先缩短进度条、去掉重置倒计时，再考虑去掉条本身，20 列的分屏里两个百分比都还在。宽度按终端格计算，中文标签和 emoji 与英文共用同一预算，截断不会拆开字素。`TERM=dumb` 或 `--ascii` 时进度条改为 `#` 和 `-`。
- 可选行在默认预设中关闭：当前与最近的工具、子代理，以及从会话 transcript 解析出的待办进度。子代理按真实状态计数（进行中、等待中、失败、已停、完成），只有明确的完成状态才算完成；分隔符与大小写拼写（`in-progress`、`waiting-for-confirmation`、`timed-out`，以及代理状态 `tool-use`）与下划线形态指同一状态，不再读成未知。转入后台的工具（定时器、长命令）在更新的调用之后仍标记为运行中，自己的结果到达时才结算，不会永远显示运行中。只有明确的终态步骤状态才结算工具：中间状态（等待确认、暂停）或没有状态的结果记录不结算任何工具，不会读成成功、把后续每个结果错配到别的工具上。
- transcript 按增量解析。缓存记下文件偏移，刷新时不必重读整份日志。缓存还会给偏移前的字节记指纹：transcript 被替换或原地重写时会重新解析，不会从文件中间续读、把上一份的工具与待办带过来。
- 除 Node.js 之外没有运行时依赖。
- JSON 缺字段或类型不明时，显示短横线或简短标签。进程仍然打印一行并以 0 退出，避免 `agy` 在连续失败后停用状态栏。不可能是计数的数值——负数，或 `1e999` 这类 JSON 数字解析出的 `Infinity`——按未知处理（`ctx —`），不再钳制成看似真实的 0%/100%，也不把 `Infinity` 这个词印出来。

不启动 `agy` 也能看示例：

```bash
node bin/gravity-hud.js preview
node bin/gravity-hud.js preview --preset full --width 96
node bin/gravity-hud.js < fixtures/session.json
```

参数可以写 `--preset line`，也可以写 `--preset=line`（`--width` 同理）。值缺失或写错、preset 不存在、或把某个命令用不上的参数传给它，都会报错并指出是哪个参数，不再悄悄换成默认值照常输出。

## 比较

下面是截至 2026 年 11 月的公开项目，用来说明各自侧重，不是排名。

| | gravity-hud | [agy-powerline](https://github.com/wassim-azi/agy-powerline) | [antigravity-cli-statusline](https://github.com/AndyAWD/antigravity-cli-statusline) | [agy-hud](https://github.com/franksde/agy-hud) | [antigravity-cli-statusline](https://github.com/weby-homelab/antigravity-cli-statusline) |
| --- | --- | --- | --- | --- | --- |
| transcript 工具与待办 | 有，增量解析 | 会话载荷上的小部件 | 大量指标 | 上下文、配额、模型、代理状态 | 载荷字段；不解析 transcript 清单 |
| 上下文与配额 | 进度条、重置倒计时，以及本地消耗速率预测 | 进度条、节奏和耗尽预测 | 多个配额池和多语言 | 紧凑进度条 | 进度条、token 计数、重置倒计时 |
| Git | 分支、脏标记、领先/落后 | 分支、领先/落后、stash、链接 | 分支和脏标记 | 有限 | 分支和脏标记，来自载荷或本地 git |
| 主题 | 4 个预设，16 色 | 多套主题和实时编辑器 | 语言和标签样式 | 图标集 | 256 色加 Nerd Font，另有 16 色经典模式 |
| 运行时依赖 | 除 Node.js 外无 | 无 | Node.js | Node.js（已打包脚本） | Bash 与 `jq`，或 Windows PowerShell |
| 安装 | `npx github:sb1733831438-maker/gravity-hud install` | `npx agy-powerline` | `agy plugin install` | 插件压缩包 | `install.sh` / `install.ps1` 修改 `settings.json` |
| 网络 | 从不访问 | 项目说明中称没有 | 状态栏本身不需要 | 可以通过 `agy` 刷新配额 | 不上传会话载荷 |

`full` 和 `line` 预设会根据 gravity-hud 自己记下的样本预测配额节奏，因为 agy 不提供用量历史。当前重置窗口里凑不满三个、跨度不到十分钟的样本时，不显示任何数字。预测挂在它所依据的那个配额后面；该配额不在当前展示之列时，预测单独带自己的标签显示，不会挂到另一个配额的百分比后面。算法是 [ccusage](https://github.com/ccusage/ccusage) 的 blocks 和 [agy-powerline](https://github.com/wassim-azi/agy-powerline) 的 `formatQuotaForecast` 所用的直线消耗率（均为 MIT）：用量除以经过的时间，再和重置时刻比较。[Claude Code Usage Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor)（MIT）是「近期速率还不够就先不报数字」这条规则的另一个来源。详见 [NOTICE](NOTICE)。本项目仍从会话 transcript 读取工具和待办。[Weby Homelab 的状态栏](https://github.com/weby-homelab/antigravity-cli-statusline)是另一套 Bash 与 PowerShell 渲染器，带主机指标和按宽度打包的行。

## 常见问题

**默认显示什么？** 模型、项目、git 分支（有未提交改动时带 `*`，领先或落后上游时带 `↑` / `↓`）、已用上下文，以及剩余配额和重置倒计时。

**怎样看到工具、待办、费用和配额节奏？** 运行 `gravity-hud install --preset full`，或在配置里把 `"preset"` 设为 `full`。`"preset": "line"`（或渲染命令的 `--preset line`）把同样的信息放在一行，并把节奏收成 `~1h20m` 或 `~12% left`。`full` 还会显示 transcript 已经打开了多久。样本不足十分钟时，节奏一栏留空。`"segments": { "pace": false }` 可以关掉它。

**会联网或打印邮箱吗？** 不联网，也不打印 agy 提供的账户邮箱。

**怎样卸掉？** `gravity-hud uninstall` 会恢复之前的状态栏。

**支持哪些 agy 版本？** 1.5.18 到 1.5.25。只要状态栏 JSON 仍然兼容，更新的版本也可以继续用。

<details>
<summary>安装细节、参数，以及 Antigravity 插件</summary>

固定到 v0.1.0：

```bash
npx github:sb1733831438-maker/gravity-hud#v0.1.0 install
```

`node bin/gravity-hud.js install` 会把一个很小的启动脚本复制到 `~/.gemini/antigravity-cli/gravity-hud/`。如果 `~/.gemini/antigravity-cli/settings.json` 已经存在，会先做备份，然后写入：

```json
{
  "statusLine": {
    "type": "command",
    "command": "~/.gemini/antigravity-cli/gravity-hud/statusline.sh"
  }
}
```

Windows 上对应的命令是 `statusline.cmd`。`agy` 会展开命令开头的 `~`。

```bash
node bin/gravity-hud.js install --dry-run
node bin/gravity-hud.js install --preset full
node bin/gravity-hud.js install --force    # 替换另一套状态栏命令
node bin/gravity-hud.js uninstall          # 恢复之前的 statusLine
```

如果现有的 `statusLine.command` 不是 gravity-hud，不带 `--force` 就不会改它。`config.json`、`settings.json` 与 session 载荷开头的 UTF-8 BOM（Windows 编辑器/ shell 常见）会被接受，不再读成无效 JSON 或空 session。JSON 无法解析时不做任何改动：`settings.json` 解析不了时 `uninstall` 在删除任何文件前停手（它可能仍指向启动脚本）；已有 `config.json` 解析不了时 `install --preset` 也在改动前停手，不会一边报成功、一边 preset 根本没存进去。写入通过一次重命名完成；在 Unix 上权限为 `0600`。从已安装副本本身重跑 `install`（比如改 preset）也安全：运行时文件先暂存再换入，不会先删掉自己。`settings.json` 旁边最多保留五份带时间戳的备份，权限一律 `0600`，哪怕原文件更宽松（旧版本留下的宽松备份会在下次 install/uninstall 时收紧）。

插件安装会放上文件和 `/gravity-hud` 技能。[插件清单](https://antigravity.google/docs/build-plugins/)没有状态栏字段，所以它本身不会改 `settings.json`：

```bash
agy plugin install https://github.com/sb1733831438-maker/gravity-hud
node ~/.gemini/config/plugins/gravity-hud/bin/gravity-hud.js install
```

也可以在 TUI 里把 `/statusline` 指到启动脚本：

```text
/statusline ~/.gemini/antigravity-cli/gravity-hud/statusline.sh
```

`node bin/gravity-hud.js doctor` 说明状态栏是否已配置，并指出配置错误（JSON 损坏、未知键或 segment、preset/theme/locale 取值不对、超出范围的 `barWidth`/`gitTimeoutMs`、不是 ANSI 色号字符串的颜色覆盖）——这些错误原本会静默回落到默认值、被钳制或被忽略。它还会指出 settings 命令指向的 launcher 已不存在（或在自定义路径）、以及 launcher 缺失、不是文件或不可执行，而不是把这些状态报成正常。它不打印命令字符串，也不打印任何会话字段。

</details>

## 配置

安装程序只会在配置文件不存在时创建它，不会覆盖已有文件。

| 平台 | 路径 |
| --- | --- |
| macOS 与 Linux | `~/.config/gravity-hud/config.json` |
| Windows | `%APPDATA%\gravity-hud\config.json` |

`GRAVITY_HUD_CONFIG_DIR` 和 `GRAVITY_HUD_HOME` 可以改这些位置。相对路径的 `XDG_CONFIG_HOME` 或 `APPDATA` 会被忽略（XDG 规范的要求），不会把配置和缓存挪到 agy 当前运行的目录里。单次运行时，`NO_COLOR` 优先于配置文件——按其规范以「是否设置」为准，连 `NO_COLOR=`（空值）也关闭颜色；想把颜色要回来用 `GRAVITY_HUD_NO_COLOR=0`。`GRAVITY_HUD_ASCII` 同样两个方向都优先（`=1` 强制 ASCII 进度条，`=0` 在 `"ascii": true` 配置或 dumb 终端下强制 Unicode 进度条）。`"color": "auto"` 时标准信号也生效：`CLICOLOR=0` 与 `FORCE_COLOR=0` 关闭颜色，`FORCE_COLOR` 或 `CLICOLOR_FORCE` 在 dumb 终端下也能打开颜色；配置文件里显式的 `"color"`（或 `--no-color`）仍优先于这些信号。

```json
{
  "preset": "compact",
  "theme": "gravity",
  "ascii": "auto",
  "color": "auto"
}
```

枚举值不区分大小写（`"preset": "Full"`、`"theme": "Dawn"`、`"ascii": "True"` 都可以，`--preset Full` 同理），`locale` 也接受 `zh-cn`/`zh_CN`/`zh-Hans` 以及 `en_US` 这类英文标签。安装程序只写这四个键。只有在你想覆盖预设时才加 `segments`。如果 `segments` 是某个预设的完整副本，它会被忽略，因此把 `preset` 改成 `full` 仍然会切换布局，即使旧的安装程序曾经把每个开关都写进文件。

预设：

| 预设 | 内容 |
| --- | --- |
| `minimal` | 状态、模型、git、上下文、配额 |
| `compact` | 默认。再加上项目、模式、沙箱和后台任务数 |
| `line` | 把 compact 放在一行，并附上短节奏（`~1h20m` 或 `~12% left`） |
| `full` | 在 compact 之上加上工具、子代理、transcript 待办、估算费用、会话时长，以及配额节奏预测 |

主题有 `gravity`（默认）、`dawn`、`ember`、`mono`。它们只用 16 色 ANSI，以便在 `agy` 的 TUI 里保持可读。`colors` 可以替换单个 ANSI 色号，例如 `{ "model": "95", "good": "96" }`。`bars.width` 设置进度条长度（4–20）。`gitTimeoutMs` 限制本地 `git status` 的时间（50–2000，默认 180）。

单独的片段开关仍然优先于预设。只想在 `compact` 上多看一行工具时，把 `"tools"` 设为 `true`。

`"glyphs": "nerd"` 把 git 分支标记、领先/落后箭头，以及上下文和配额标记换成 Nerd Font 图标（分支图标与 [Starship 的 nerd-font 预设](https://github.com/starship/starship/blob/master/docs/public/presets/toml/nerd-font-symbols.toml) 相同）。默认仍是纯文本，所以已有配置不会变。`"glyphs": "auto"` 只在 `NERD_FONT=1`（或 `GRAVITY_HUD_GLYPHS=1`）时用这些图标；`GRAVITY_HUD_GLYPHS=0` 可以让这个 HUD 不受全 shell 的 `NERD_FONT=1` 影响。ASCII 模式和 `TERM=dumb` 继续用原来的符号。git 片段在 stash 非空时追加 `stash 2` 这样的计数，为零则不显示；计数读自 stash 的 reflog，所以每轮渲染只 spawn 一个 git 进程，而不是两个。同一次 `git status` 会数已跟踪的改动文件，所以三条改动显示为 `main*3`，而不是只有 `main*`。合并、变基或 cherry-pick 留下的未合并路径会单独标出（`main*3 冲突 2`，英文标签为 `conflict`），不混进普通改动计数；已暂存的路径也单独标出（`main*2 已暂存 1`，英文标签为 `staged`），下一次提交会包含什么不再和纯工作区改动长得一样。未跟踪路径同样标出（`main*2 未跟踪 2`，英文标签为 `untracked`，新建目录计一条），只有 agent 新建文件的仓库不再显示为干净。进行中的操作也会标出（`main*1 合并中`、`main 变基中`），状态读自 git 状态文件，所以冲突已解决并暂存的合并不会再伪装成普通改动。上游分支已被删除时（PR 合并后删分支的常态）显示 `feature 上游已删`，不再看起来像已完全同步。分离 HEAD 显示为 `HEAD@5251bf5`（短提交哈希读自 `.git/HEAD`），而不是一条名叫 `HEAD` 的分支，新提交不属于任何分支一目了然。改动清单大到状态探针装不下时（几万条路径，或中途超时），芯片保留并把计数标为下限（`main*15000+ 未跟踪 14998+`），不再在仓库最脏的时候整段消失。你自己的 git 配置也改不了芯片的读数：状态读取会覆盖 `color.status=always` 与 `status.aheadBehind=false`，探针还在 C locale 下运行，所以中文版 `git status` 的表头（`[领先 2]`、`尚无提交，位于 main`）不会让领先的分支读成已同步，也不会把未出生分支的整句当成分支名。24 小时内重置的配额还会附上本地钟点，例如 `2m 18:33`。按周的倒计时仍是 `6d11h`。时长超过一天、一年会换档显示（`2d12h`、`6.5y`），不再印四位数的小时数；会话开始时间远在未来时直接省略，不伪装成 `0s`；巨大的费用或任务数也有界显示（`$1.2m`、`tasks 1.0e21`），不逐位打印；舍入跨过档位边界时会进位（`999500` 个 token 显示 `1m`，而不是 `1000k`；59 分 30 秒的重置倒计时显示 `1h`，而不是 `60m`）。配额 id 里拼写出来的窗口会保留计数（`5-hour` 显示 `5h`，`7-day` 显示 `7d`、不再伪装成日配额，`monthly` 显示 `月`）。两个配额池共用同一窗口时改为标出池名（`claude week` 与 `gemini week` 并列，而不是两个 `week`）；只有一个池时仍用短标签。

`"locale": "zh-CN"` 只翻译固定标签（`READY`、`ctx`、`quota` 以及其他短词）。模型名、路径和分支名保持 agy 传来的原文。不写 `locale` 时标签仍是英文。

## 待办和工具从哪里来

`agy` 不会把清单放进 stdin。状态栏读取会话 JSON 里的 `transcript_path`。每一行是一个 step。工具调用在 `PLANNER_RESPONSE.tool_calls`（`name`、`args`）里，紧随其后的 step（`VIEW_FILE`、`RUN_COMMAND`、`CODE_ACTION`、`GENERIC` 等）是结果。

agy 1.5.18 的清单来自最近一次 `update_steps`。`steps` 是 JSON 字符串，元素为 `{status, title}`，status 为 `pending`、`in_progress` 或 `done`。更早的 transcript 仍然可用：

- 写入 `task.md` 的 `write_to_file`（或 `ArtifactMetadata.ArtifactType` 为 `task`）用 `CodeContent` 替换整份清单。
- `replace_file_content` 和 `multi_replace_file_content` 用 `ReplacementContent` 与 `ReplacementChunks` 更新对应条目。
- 还没有清单时，`task_boundary` 提供当前任务名和状态。

标记沿用任务文件的写法：`[ ]` 未开始，`[/]` 进行中，`[x]` 完成。普通源码文件里的勾选框会被忽略。工具标签只显示文件名或程序名，不显示完整命令行。

缓存是配置目录下的一份小 JSON，在 Unix 上文件模式为 `0600`（旧版本留下的松权限缓存会在下次命中时收紧，符号链接指向的缓存文件既不读也不写穿）。它保存 transcript 路径、文件偏移、偏移前字节的指纹和这些短标签。首次读取超过 1.5 MB 的文件时只扫尾部 512 KB，免得一次刷新太慢；之后的追加内容从保存的偏移继续读。

节奏样本在旁边的 `cache/pace.json`。每一行只有时间戳、剩余百分比和该配额桶的重置时间。每个桶最多 48 行，在 Unix 上文件模式为 `0600`，大约每 30 秒才重写一次。进入新的重置窗口后，旧行会被丢掉。预览渲染不会写这个文件。

## 隐私

- 载荷与 transcript 里的标签在打印前会去掉终端控制序列与不可见格式字符，分支名或待办标题无法移动光标、清屏、打开超链接，也无法用 Unicode Tag 字符夹带隐藏文本。
- stdin 里的账户 `email` 会在渲染前删除；如果它仍然出现在输出里，也会被抹掉——不分大小写，窄终端把标签截断在邮箱中间时留下的残段同样抹掉。没有开关可以把它显示出来。
- 工具标签不会显示签名 URL 的查询串，也不会显示命令开头的环境变量赋值（`VAR=value`、PowerShell 的 `$env:VAR=value`、`export`/`set VAR=value && …`）：`read_url_content` 只显示文件名、页面 slug 或主机名，`API_KEY=... npm test` 只显示 `npm`。被包装的命令显示它真正运行的程序（`timeout 30 npm test`、`bash -c 'npm test'`、`xargs -I{} echo {}` 分别显示 `npm`、`npm`、`echo`），包装层里面的赋值同样会被去掉。Shell 前置准备和开头重定向同样会跳过：`cd /repo && npm test`、`source .venv/bin/activate && pytest`、`>build.log npm test` 分别显示 `npm`、`pytest`、`npm`，而单独的 `cd /repo` 仍显示 `cd`。旧版本缓存里已有的这类标签会在加载时被 scrub 掉。
- 进程不打开网络连接，也不调用 `fetch`。
- 不读取 `~/.ssh`、云凭证文件或系统钥匙串。指向这些位置的 transcript 路径会被忽略。
- 不会上传任何内容。配置、缓存和安装副本都留在用户主目录里。
- `doctor` 只说明状态栏是否已配置。它不打印命令字符串、设置文件内容或任何会话字段。

详见 [SECURITY.md](SECURITY.md)。

## 已知限制

- [状态栏文档](https://antigravity.google/docs/cli/statusline/)里的 `vcs` 只列出 `type`（`git`、`jj`、`hg`）。官方示例脚本还会读 `branch` 和 `dirty`，这两项不在字段表里。gravity-hud 用 `git status` 取得分支和脏标记；只有 git 没有及时返回时，才退回载荷里的 `branch` / `dirty`。`jj` 和 `hg` 显示类型，仅当载荷里带了分支名时才显示分支，并把载荷的 `dirty` 标记显示为同样的 `*`（如 `jj main*`）——它们不跑本地探针，这个标记是其唯一的脏状态信号。
- 状态栏文档没有规定 transcript 的 step 格式。解析器依据已采集的 agy 1.5.18 会话（`update_steps`、`read_file`、`write_file`、`run_command`、`GENERIC` 结果）以及[钩子文档中的工具参数](https://antigravity.google/docs/hooks/)。未知参数名会被跳过。
- 官方载荷示例把 transcript 放在 `~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl`。agy 1.5.18 的 `transcript_path` 仍指向 `~/.gemini/antigravity/brain/`，登录前会话 id 为空（`.../brain/.system_generated/logs/transcript.jsonl`），但 CLI 实际把文件写在 `~/.gemini/antigravity-cli/brain/<id>/`（`transcript.jsonl`，旁边还有 `transcript_full.jsonl`）。载荷路径上的文件存在时用它，否则改用同一 id 的 antigravity-cli 路径，再试两个 brain 目录。没有 id 且文件不存在的登录前路径会被跳过。
- 官方示例脚本处理了 `thinking`，所以这里也会渲染它。它不在文档列出的 `agent_state` 里（`idle`、`working`、`tool_use`、`reviewing`、`authenticating`、`initializing`、`error`）。
- 超过 1.5 MB 的 transcript 如果清单只写在文件头部，第一次读取可能看不到，直到后续编辑落在尾部。
- 配额桶的 id 不是封闭枚举。默认显示剩余比例最低的一桶；终端宽度至少 120 列时再显示第二桶。

## 开发

```bash
node scripts/lint.js
node --test
node scripts/render-hero.js
```

CI 在 Ubuntu、macOS 和 Windows 上对 Node.js 20 与 22 运行 lint 和 `node --test`。见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[MIT](LICENSE)。Copyright (c) 2026 Binbin Sun。
