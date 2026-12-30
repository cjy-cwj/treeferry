# Changelog

## 0.6.0

- Choose **Identical names** in the 0.6.0 checker to try a ZIP containing two files with the same path. Pick one entry, preview a new name and check both files in the saved copy. Original entry numbers stay visible in the plan, Markdown and ZIP preview. [Try the duplicate path exercise](https://cjy-cwj.github.io/treeferry/practice/#duplicate).
- Individual file selections use schema 3 rename plans, supported by the browser and `bin/copy.mjs`. Path-based plans still use schema 2. The scanner and standalone Skill remain read-only.
- Directory records still need a repack. Entry order does not establish age or content equality.

### 中文

在 0.6.0 检查器首页点「完全同名」，选中一份「说明.txt」单独试改。另存前可以核对原包条目号和两份文件的去向。单独改名的方案使用格式 3，需要 0.6.0 或更新版本恢复。原有的格式 2 仍可使用。重复目录需从源文件重新打包。[试做重复条目练习](https://cjy-cwj.github.io/treeferry/zh/practice/#duplicate)。

## 0.5.0

- Save a ZIP rename plan, reopen the same archive, review the steps and pick up where you left off. Restore supports undo and requires confirmation. [Try the example](https://cjy-cwj.github.io/treeferry/#plan).
- Fixed a mix-up where a different ZIP with the same number of entries and matching paths could accept an unrelated plan. Saved plans now include the byte length and SHA-256 of the entire archive. Scanning remains directory-only.
- **CLI change** · `bin/copy.mjs --plan` requires a schema 2 plan. Review older plans on the original ZIP in the browser and save them again. Regular reports stay at schema 1. The scanner, Skill and GitHub Action remain read-only.

### 中文

试改可以保存为方案，下次打开原 ZIP 时逐步预览，确认后接着改。解决了路径相似的另一份 ZIP 可能误用旧方案的问题。新方案会在本机核对原包大小和 SHA-256。命令行只接收新版方案。旧方案请先在浏览器中人工核对，再保存为新方案。普通检查报告格式不变。[试用两份文档的示例](https://cjy-cwj.github.io/treeferry/zh/#plan)。

## 0.4.0

- Save a separate UTF-8 copy of an ordinary ZIP after choosing the encoding and previewing renames. The preview shows up to three names before download. The source stays untouched.
- The separate `node bin/copy.mjs` command accepts the browser's JSON rename proposal or an explicit encoding. It requires a fresh output name. The existing scanner, Action and standalone Skill stay read-only.
- The copy checks all current names, including hidden findings during comparison, and verifies local headers against the central directory. It reuses the compressed data and omits comments and extra fields. See [supported inputs and metadata](docs/rules.md#saving-a-zip-copy).

### 中文

打开普通 ZIP，选好编码并试改名称后，可以点「另存 ZIP」生成 UTF-8 副本。下载前先核对名称。原压缩数据保留，注释和扩展字段会移除。比较模式下隐藏的旧问题也要先解决。另有独立命令可读取网页的 JSON 试改方案，不覆盖已有文件。

## 0.3.1

- Rename suggestions check folders that can merge because of case, Unicode spelling or a trailing dot or space. For example, if `images/14-30.png` exists, the suggested name for `Images/14:30.png` is `14-30-2.png`. The directory warning remains visible.
- Shortened names also skip occupied files and folders. Cutting a name or removing a bad character no longer leaves a reserved name, final dot or space. When no shorter suggestion is available, the checker leaves the field empty and explains the alternatives.
- All built-in examples now use their own settings. Leaving an example restores your root length and ZIP encoding.

### 中文

如果已有 `images/14-30.png`，试改 `Images/14:30.png` 时会建议 `14-30-2.png`，同时保留目录大小写提醒。上级目录只有 Unicode 写法、末尾句点或空格不同，也会检查是否重名。

缩短长名时会避开已占用的文件名和目录名。截断或清理字符后会重新检查 Windows 保留名、末尾句点和空格。没有合适的短名时，可以手动输入或换到更短的解压路径。

内置示例单独使用默认设置。退出任意示例后，恢复原来的根目录预留长度和 ZIP 编码。

## 0.3.0

- Try a mixed-encoding ZIP in the offline checker. Switching the decoding of unflagged names keeps the selected entry in **Paths**, even after a search. Leaving the example restores your previous settings.
- Keep punctuation and extensions in the right order for names that start with symbols. Number suggested replacements when a sibling already uses the cleaned name.
- Open the screenshot time example on the project page. Switch between built-in example links in the same online tab without replacing a user's files or unsaved plan.

### 中文

内置两条记录的 ZIP 示例，可直接对照自动识别与 GB18030 的结果。切换编码后仍选中原来的路径，退出示例后恢复原选项。修复了部分符号开头的文件名在列表里显示顺序颠倒的问题。新增截图时间示例，试改遇到已占用的名字时会建议其他编号。同一网页里可以切换示例，已导入的个人文件和未导出的试改方案会保留。

## 0.2.1

- Search for either Unicode spelling of a name such as `Café.svg` to find both paths. The rename picker, text reports, Markdown and GitHub annotations show the differing code points. Renames and JSON still use the original spelling.
- Open any of the three public examples in the full checker to try a different name, undo the change or export a plan. Switching languages on the project page keeps the selected example.

### 中文

用任一种写法搜索 `Café.svg`，都能找到两条路径。试改菜单和文字报告会标出不同的 Unicode 码位。试改只影响所选写法，JSON 仍保留原始名称。网站上的三个示例都能在完整检查器中打开，支持自选名称、撤销和导出。

## 0.2.0

- Compare an earlier ZIP or path list against the current version in the browser or with `--base-zip` and `--base-list`.
- Optionally align distinct enclosing folders while checking the original names and path lengths. End comparison to view existing findings without losing proposed renames.
- Open a ready-to-run release comparison in English or Chinese. The three live examples use the same audit and rename logic as the offline page.
- Add a static project site, built locally with `node scripts/site.mjs`, and shareable links for public examples only.

### 中文

支持对比两版 ZIP 或路径清单，按需对齐顶层目录，只查看新增问题。试改后可退出对比查看完整结果。本次也增加了中英文在线演示，分享链接只包含固定示例。

## 0.1.0

Initial version.

- Check complete Git trees and indexes, ZIP central directories and UTF-8 path lists.
- Detect case and canonical Unicode aliases, file/directory conflicts, Windows device names and common path limits.
- Compare reports against a Git base revision to isolate new findings.
- Rehearse file and folder renames in a standalone English and Chinese browser page.
- Export JSON or Markdown and annotate pull requests through a read-only GitHub Action.
- Provide an optional replay of two public upstream fixes.
