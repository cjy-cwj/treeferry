# TreeFerry 跨平台文件名检查

[**在线试用**](https://cjy-cwj.github.io/treeferry/zh/) · [直接体验版本对比](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-demo) · [下载离线版](https://github.com/cjy-cwj/treeferry/releases/latest/download/TreeFerry.html) · [English](README.md)

在发布源码前，找出可能让 Windows 无法创建文件、让 macOS 合并路径，或让 Linux 文件名超过常见长度限制的问题。可以直接对比两份 ZIP，不用解压。普通 ZIP 还可以把试改结果另存为 UTF-8 副本，全程在本机处理。

[![在线试改 Guide.md 和 guide.md，看看两份文件如何避免重名](site/preview-zh.png)](https://cjy-cwj.github.io/treeferry/zh/)

[版本说明](CHANGELOG.md) · [规则与限制](docs/rules.md) · [复现真实案例](docs/cases.md) · [反馈误报或漏报](https://github.com/cjy-cwj/treeferry/issues/new?template=path-report.md)

没有压缩包也可以[试做四道文件名题](https://cjy-cwj.github.io/treeferry/zh/practice/)。改一个目录名，算一次文件名的字节数，试着保留两份同名文件，再看为什么新添一个文件也可能显示零项新增问题。每题都能下载路径清单，在检查器里复现。

## ZIP 里有两份完全同名的文件

先试[第 3 题「重复条目」](https://cjy-cwj.github.io/treeferry/zh/practice/#duplicate)。清单里有两条 `说明.txt`。试试给两条路径都加上 `-2`，再看看把文件分到两个目录会怎样。

**单独改其中一份需要 0.6.0 或更新版本。** 0.5.0 可以查出重名，不能单独改其中一条。在支持此功能的检查器首页，点击「完全同名」载入内置 ZIP，再按下面的步骤操作。

1. 保持选中「第 2 份 · 条目 #2」，用建议名称 `说明-2.txt` 点「试改并复查」。
2. 点「另存 ZIP」，核对哪份保留原名、哪份改名，再下载副本。
3. 打开示例副本，`说明.txt` 里是 `Demo 1`，`说明-2.txt` 里是 `Demo 2`。

请保留自己的原包。条目号表示 ZIP 中央目录里的排列位置，不能据此判断哪份更新、内容是否相同。也可以在「路径」里选中要改的那一份。粘贴清单只能预览名称。若目录本身重复，请回到源文件重新打包。

## 把乱码或改名结果保存为新 ZIP

打开[只有大小写不同的两份文档](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-case)，点「试改并复查」再点「另存 ZIP」。下载后打开 `docs/guide.md` 和 `docs/Guide-2.md`，可以看到两份不同的内容。

1. 打开[旧中文 ZIP 示例](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-encoding)，点「试读 GB18030」。核对 `中文.txt` 和 `目录.txt`。
2. 点「另存 ZIP」，确认预览，再点「下载 UTF-8 副本」。把新包拖回检查器，使用自动编码即可正常显示这两个名称。
3. 使用自己的 ZIP 时，先确认文件名的读取编码，再试改冲突。新版与旧版对比可能隐藏原有问题。退出对比，处理全部错误和提醒后再另存。

副本保留原始压缩数据，去掉注释和扩展字段。原件不会改动，文件内容、代码引用和文档链接也不会随改名自动更新。支持 128 MiB 以内的普通 ZIP32，最多 5,000 条路径，标称解压大小上限 512 MiB。只支持存储和 Deflate。链接、加密、ZIP64 及特殊格式不能另存。签名包请从源文件重建。工具无法判断解压是否安全。

## 保存试改，下次接着改

1. 在[示例页](https://cjy-cwj.github.io/treeferry/zh/#plan)点「下载方案 JSON」，再点[打开示例](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-case)。离线练习可先下载[原始 ZIP](https://cjy-cwj.github.io/treeferry/treeferry-notes.zip)，在检查器里打开。
2. 点「报告与方案」→「从 JSON 恢复方案」。选中刚才下载的 JSON，核对 `docs/Guide.md` → `docs/Guide-2.md` 这一处改名，点「恢复 1 步试改」。点「撤销一步」可以看到原来的冲突。
3. 用自己的 ZIP 时，试改后点「报告与方案」→「保存试改方案」。保留 JSON 和原 ZIP，下次先打开原包再恢复。确认恢复会替换当前试改并退出版本对比。取消会保留现有工作。

保存或恢复时，浏览器在本机核对整个 ZIP 的大小和 SHA-256。只给压缩包改名仍可恢复。重新打包或修改文件内容后需要新建方案。校验值无法证明方案来源，请自行核对改名步骤，分享前注意路径隐私。支持 128 MiB 以内的 ZIP，最多 60 步，方案 JSON 不超过 8 MiB。普通检查报告只供阅读和分析。

也可下载仓库，用 Node.js 22 或更高版本运行以下命令。第一条转换旧中文编码，第二条使用已核对的方案另存副本。目标文件已存在时命令会停止。0.4.x 的旧方案没有原包校验值，请先在网页中自行核实原 ZIP 和每一步，确认恢复后再保存为新方案。

```sh
node bin/copy.mjs --zip old.zip --encoding gb18030 --out utf8.zip --lang zh
node bin/copy.mjs --zip input.zip --plan treeferry-plan.json --out renamed.zip --lang zh
```

## 在 AI 工具里检查

[下载独立 Skill](https://cjy-cwj.github.io/treeferry/treeferry-skill.zip) · [查看说明和脚本](skills/treeferry/SKILL.md)

把 ZIP 里的 `treeferry` 文件夹放到项目根目录的 `.agents/skills/` 中。确认 `.agents/skills/treeferry/SKILL.md` 与 `scripts/` 在同一目录，重新打开项目会话。脚本需要 Node.js 22 或以上版本，无需下载整个仓库。

- Codex CLI 可以输入 `$treeferry 对比暂存区和 HEAD，只列出新增的跨平台文件名冲突。`
- DeepSeek Harness 和 Antigravity 可以输入 `/treeferry 检查 release.zip，列出在 Windows 上无法创建的名称，先不改文件。`
- 初次试用可以让助手「运行 Skill 自带的两版清单，说明新增和原有的问题」。示例会得到 1 项新增冲突，忽略 1 项原有问题。

脚本只读名称。向 AI 提供报告前请先确认其中没有敏感路径。

## 用两条路径试一次

打开[中文乱码示例](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-encoding)，点「试读 GB18030」。第一行会从 `╓╨╬─.txt` 变成 `中文.txt`，第二行的 `目录.txt` 有 UTF-8 标记，保持原样。可以[下载同一份示例 ZIP](https://cjy-cwj.github.io/treeferry/treeferry-encoding.zip)，里面只有两个空文本文件。检查自己的旧 ZIP 时，在「路径」里选中一行，再用「检查选项」切换编码。搜索词会清空，仍选中原来的那条记录。

打开[截图时间示例](https://cjy-cwj.github.io/treeferry/zh/#time)，看看 `截图 14:30.png` 为什么不能直接改成 `截图 14-30.png`。同名文件已存在，试改会建议加上 `-2`。点击「在检查器中打开原始示例」，还可以手动试其他名字。

打开[保留名示例](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-device)，把 `assets/aux/` 试改成 `auxiliary`。点“查看 1 步试改方案”，可以看到这个目录下的两条路径一起变了。点“撤销一步”可还原。

[重音字符示例](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-unicode)中，两行都显示为 `Café.svg`。在“路径”里搜 `Café`，两行都能找到。回到“全部问题”，在试改菜单中用 `U+00E9` 和 `U+0065 + U+0301` 区分两种写法，选一条试改为 `Cafe-alt.svg`。示例使用内置清单，链接不包含你的文件名。

## 只看这次新增的问题

例如，仓库里原来有 `docs/guide.md`，这次提交增加了 `docs/Guide.md`。只看改动文件会漏掉这一对冲突。TreeFerry 先检查完整目录树，再对比旧版本，能单独报出这次新增的问题。

打开[两版清单对比](https://cjy-cwj.github.io/treeferry/TreeFerry.html#zh-demo)，把 `Guide.md` 试改为 `Guide-2.md`，新增错误就从 1 变为 0。点 **退出对比**，可以看到原本就存在的 `assets/aux/` 保留名问题。

检查自己的文件时，先选 **新版 ZIP**，再点 **对比旧版**，选择旧 ZIP 或路径清单。默认按完整路径比较。若两个包分别套着 `bundle-1.0/`、`bundle-1.1/` 这样的版本目录，并且代表同一个项目，可勾选 **对齐顶层目录**。原有问题会单独计数，试改和导出都保留新版本的完整路径。

## 离线使用

1. [下载 TreeFerry.html](https://github.com/cjy-cwj/treeferry/releases/latest/download/TreeFerry.html)，双击后用新版浏览器打开。已有源码压缩包时，先解压，再打开其中的 [TreeFerry.html](TreeFerry.html)。
2. 点 **试用示例**。10 条路径里有 4 项错误和 1 项提醒。点选左侧的问题，右侧会展示涉及的路径和原因。
3. 选中 `python/xnvme-core/aux/`，用 `auxiliary` 试改。该目录下的路径会跟着更新，错误数从 4 降到 3。
4. 点 **导出报告**，保存 Markdown 或 JSON。报告包括试改步骤和剩余问题。实际改名时还需要更新引用并重新测试。

离线页面在本机处理。试改只影响内存中的清单，关闭页面后清空。若解压时已经漏掉文件，检查已解压的文件夹就无法找到它。优先选择原始 ZIP 或 Git 路径清单。

## 用命令行检查

安装 Node.js 22 或更高版本后，在本项目目录运行以下命令。读取 Git 时还需要安装 Git。项目无需安装第三方依赖。

```sh
node bin/treeferry.mjs --list examples/windows-and-macos.txt --lang zh --fail-on never
node bin/treeferry.mjs --list examples/fixed.txt --lang zh
node bin/treeferry.mjs --list examples/after.txt --base-list examples/before.txt --align-roots --lang zh --fail-on never
node bin/treeferry.mjs --zip current.zip --base-zip previous.zip --align-roots --lang zh
node bin/treeferry.mjs --zip release.zip --lang zh --format markdown
node bin/treeferry.mjs --repo ../my-project --staged --lang zh
node bin/treeferry.mjs --repo ../my-project --ref HEAD --base origin/main --lang zh
```

前三行使用自带示例，其余命令需要换成自己的文件或仓库位置。即使当前系统不能检出仓库，也可以先用 `git clone --no-checkout` 下载对象，再用 `--ref HEAD` 读取文件名。查看完整报告时省略旧版和对齐选项。

| 常用操作 | 选项 |
| --- | --- |
| 检查完整暂存区，包括未改动的跟踪文件 | `--staged`，默认模式 |
| 检查指定提交或目录树 | `--ref REV` |
| 仅显示与基准版本相比的新增问题 | `--base REV` |
| 读取文本清单，支持换行或 NUL 分隔 | `--list FILE`，标准输入用 `--list -` |
| 检查 ZIP 目录和尾部信息，不解压 | `--zip FILE` |
| 和旧版 ZIP 或清单比较 | `--base-zip FILE` 或 `--base-list FILE`，配合 `--zip` 或 `--list`，标准输入只能用一次 |
| 对齐两个不同名称的版本目录 | `--align-roots`，需要每份输入都有唯一的外层目录，同名或无需对齐时省略 |
| 老版本中文 ZIP 文件名乱码 | 尝试 `--encoding gb18030`，也可选 `auto`、`utf8` 或 `cp437` |
| 为解压位置预留长度，包含最后的分隔符 | `--prefix 32`，按 UTF-16 单元计，可设为 0 到 259 |
| 选择输出格式 | `--format text`、`json`、`markdown` 或 `github` |
| 让提醒也导致检查失败 | `--fail-on warning`，默认 `error`，只观察用 `never` |

退出码 0 表示未达到失败条件，1 表示发现需处理的问题，2 表示输入或参数错误。报告会列出路径，分享前请去掉敏感名称。

## 给仓库接入检查

把 [工作流示例](examples/pull-request.yml) 放进你维护的仓库的 `.github/workflows/` 目录。示例已固定到 [v0.1.0](https://github.com/cjy-cwj/treeferry/releases/tag/v0.1.0) 的完整提交 SHA，在 Linux 上检出合并结果，与目标分支的基准提交比较。GitHub 注释最多展示前 50 项，退出码仍按全部问题计算。

[真实案例与复现方法](docs/cases.md) 对照了 xNVMe 和 aprender 两次历史修复的前后版本。这些数据用于验证工具，不能据此认定上游项目正在使用 TreeFerry。

## 适用范围

用常见文件系统的规则估算，不能覆盖每种磁盘配置、Unicode 表和解压程序。只查路径名称，不验证代码引用、文件内容、符号链接目标、归档完整性或解压安全性。子模块要单独检查。文件夹模式略过 `.git` 和空目录。

## 参与开发

```sh
node scripts/build.mjs
node scripts/build.mjs --check
node --test
node scripts/site.mjs
```

默认测试只用本地数据和临时 Git 仓库。单独运行 `node scripts/replay.mjs --online` 才会读取两个公开项目的固定版本路径。欢迎提交去除隐私信息后的最小复现清单，详见[贡献说明](CONTRIBUTING.md)。

[MIT 许可](LICENSE)
