# Changelog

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
