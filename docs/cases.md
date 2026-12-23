# Replaying two upstream fixes

[English README](../README.md) · [中文说明](../README.zh-CN.md)

We compared file names from GitHub at the revisions below. These are independent reproductions of historical issues. Upstream maintainers made the fixes, and the upstream repositories have no stated affiliation with TreeFerry.

## Observed results

| Scope and rule | Before | After | Inputs per revision |
| --- | --- | --- | ---: |
| xNVMe, recursive tree · `WIN_DEVICE` | [9b5d1d6](https://github.com/xnvme/xnvme/tree/9b5d1d61c8f094cf0d8ba4e2a774a91b5bd1683d) · 3 errors | [5c04358](https://github.com/xnvme/xnvme/commit/5c04358882ac44b5563e961633cf8f14aba0d568) · 0 errors | 791 non-tree entries |
| aprender, files directly in `docs/specifications/archive/` · `CASE_CLASH` | [a2617e2](https://github.com/paiml/aprender/tree/a2617e241e780fb27399e2c9fb351753ef23b536/docs/specifications/archive) · 1 error | [b8de85e](https://github.com/paiml/aprender/commit/b8de85ee0e7cb2630d576577f167c1612e729bd7) · 0 errors | 63 files |

The second measurement covers one directory, not the full aprender repository. The default 32-unit prefix produced no warnings in either comparison.

## Reproduce with Node.js 22+

```sh
node scripts/replay.mjs --online
```

This optional command makes four unauthenticated GET requests to the public GitHub API, using the pinned commit IDs. It requests no source file contents. It checks the number of inputs, rule IDs and findings, and exits nonzero if the observations change. GitHub rate limits apply. Normal use of the offline page and CLI does not run this script.

For an offline replay of previously saved lists, use `node scripts/replay.mjs --from PATH`. The directory should contain `x-old.txt`, `x-new.txt`, `a-old.txt` and `a-new.txt`, respectively. Store paths relative to each repository root, using one UTF-8 path per line or NUL separators. The [ten-path demo](../examples/windows-and-macos.txt) is a shorter mixed example, with additional synthetic inputs.

## What the fixes changed

### xNVMe

Six Python paths used three separate parent directories named `aux`. Windows treats AUX as a device name. TreeFerry reports each affected parent only once, so the list contains three findings. Upstream replaced these directory components with `auxiliary` and adjusted references in build files.

A [separate report in Microsoft SPTAG](https://github.com/microsoft/SPTAG/issues/438) describes a checkout failure when a nested submodule pinned an older xNVMe revision. That report uses a different commit from the before/after pair. Checking a parent repository alone does not inspect its submodules.

### aprender

[Issue 1038](https://github.com/paiml/aprender/issues/1038) shows two spellings in one directory. On a case-insensitive volume those files can share a destination.

```text
docs/specifications/archive/APR-SPEC.md
docs/specifications/archive/apr-spec.md
```

The upstream fix renamed the uppercase file to `APR-SPEC-v2-draft.md` and updated references. The remaining lowercase path is unchanged.

## 中文摘要

xNVMe 里 6 个文件分属 3 个 `aux` 目录。按目录归并后，修复前报告 3 项，改为 `auxiliary` 后为 0。aprender 的文档归档目录里有两份仅大小写不同的文件，修复前报告 1 组，改名后为 0。上表列出了实际对比的提交和取样范围。复现脚本只取公开的文件名元数据。这些案例不表示上游已经采用本工具。
