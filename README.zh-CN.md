# TreeFerry 跨平台文件名检查

[English](README.md) · [直接下载离线版](https://github.com/cjy-cwj/treeferry/releases/download/v0.1.0/TreeFerry.html) · [版本说明](https://github.com/cjy-cwj/treeferry/releases/tag/v0.1.0) · [规则与限制](docs/rules.md) · [真实案例](docs/cases.md)

在发布源码前，找出会让 Windows 无法创建文件、让 macOS 合并路径，或让 Linux 文件名超过常见长度限制的问题。支持 Git 仓库、ZIP、文件夹和路径清单。

例如，仓库里原来有 `docs/guide.md`，这次提交增加了 `docs/Guide.md`。只看改动文件会漏掉这一对冲突。TreeFerry 先检查完整目录树，再对比旧版本，能单独报出这次新增的问题。

## 不用安装，先试一遍

1. [下载 TreeFerry.html](https://github.com/cjy-cwj/treeferry/releases/download/v0.1.0/TreeFerry.html)，双击后用新版浏览器打开。已有源码压缩包时，先解压，再打开其中的 [TreeFerry.html](TreeFerry.html)。
2. 点 **试用示例**。10 条路径里有 4 项错误和 1 项提醒。点选左侧的问题，右侧会展示涉及的路径和原因。
3. 选中 `python/xnvme-core/aux/`，用 `auxiliary` 试改。该目录下的路径会跟着更新，错误数从 4 降到 3。
4. 点 **导出报告**，保存 Markdown 或 JSON。报告包括试改步骤和剩余问题。实际改名时还需要更新引用并重新测试。

离线页面在本机处理。试改只影响内存中的清单，关闭页面后清空。若解压时已经漏掉文件，检查已解压的文件夹就无法找到它。优先选择原始 ZIP 或 Git 路径清单。

## 用命令行检查

安装 Node.js 22 或更高版本后，在本项目目录运行以下命令。读取 Git 时还需要安装 Git。项目无需安装第三方依赖。

```sh
node bin/treeferry.mjs --list examples/windows-and-macos.txt --lang zh --fail-on never
node bin/treeferry.mjs --list examples/fixed.txt --lang zh
node bin/treeferry.mjs --zip release.zip --lang zh --format markdown
node bin/treeferry.mjs --repo ../my-project --staged --lang zh
node bin/treeferry.mjs --repo ../my-project --ref HEAD --base origin/main --lang zh
```

最后三行需要换成自己的文件或仓库位置。即使当前系统不能检出仓库，也可以先用 `git clone --no-checkout` 下载对象，再用 `--ref HEAD` 读取文件名。查看完整报告时省略 `--base`。

| 常用操作 | 选项 |
| --- | --- |
| 检查完整暂存区，包括未改动的跟踪文件 | `--staged`，默认模式 |
| 检查指定提交或目录树 | `--ref REV` |
| 仅显示与基准版本相比的新增问题 | `--base REV` |
| 读取文本清单，支持换行或 NUL 分隔 | `--list FILE`，标准输入用 `--list -` |
| 检查 ZIP 目录和尾部信息，不解压 | `--zip FILE` |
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
```

默认测试只用本地数据和临时 Git 仓库。单独运行 `node scripts/replay.mjs --online` 才会读取两个公开项目的固定版本路径。欢迎提交去除隐私信息后的最小复现清单，详见[贡献说明](CONTRIBUTING.md)。

[MIT 许可](LICENSE)
