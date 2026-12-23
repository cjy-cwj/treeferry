# TreeFerry

[简体中文](README.zh-CN.md) · [Download TreeFerry.html](https://github.com/cjy-cwj/treeferry/releases/download/v0.1.0/TreeFerry.html) · [Release notes](https://github.com/cjy-cwj/treeferry/releases/tag/v0.1.0) · [Rules](docs/rules.md) · [Reproduce two fixes](docs/cases.md)

Catch file names that can break a Windows checkout, merge on macOS or exceed a common Linux name limit. Check **a Git tree before checkout** or **the names in a ZIP before extraction**. Rehearse renames on a copy of the path list.

A pull request adds `docs/Guide.md`. An unchanged file is already named `docs/guide.md`. A check limited to the diff sees one path. TreeFerry checks the whole tree and compares the findings with the base revision.

```text
[error] CASE_CLASH · Names differ only by case · Windows · macOS
  "docs/Guide.md"
  "docs/guide.md"
  → Give each file a distinct name, then update imports and links.
```

## Try it offline

1. [Download the offline checker](https://github.com/cjy-cwj/treeferry/releases/download/v0.1.0/TreeFerry.html), or open [TreeFerry.html](TreeFerry.html) in an extracted source ZIP.
2. Open the file in a current browser, choose **English**, then **Try example**. The initial list contains ten paths, four errors and one warning.
3. Choose a finding and **Preview** a different name. A folder preview includes its descendants. Undo a step or export the remaining findings and proposed names as Markdown or JSON.

No account, install or server is needed for the page. It also accepts a folder, a ZIP, a UTF-8 path list or pasted paths. Prefer the original archive or Git index when a checkout may already have lost a file. The browser sees only names that survived extraction.

## Run from a terminal

Use Node.js 22 or later. Git is only required for Git inputs and the Git integration tests. No package installation is needed. Run from the TreeFerry source directory.

```sh
node bin/treeferry.mjs --list examples/windows-and-macos.txt --fail-on never
node bin/treeferry.mjs --list examples/fixed.txt
node bin/treeferry.mjs --zip /path/to/release.zip --format markdown
node bin/treeferry.mjs --repo /path/to/project --staged
node bin/treeferry.mjs --repo /path/to/project --ref HEAD --base origin/main
```

To inspect a repository that cannot be checked out locally, use `git clone --no-checkout`, then run the last command with `--ref HEAD` and no `--base` for a full report. Fetch the desired references first.

| Option | Effect |
| --- | --- |
| `--staged` | Read the complete Git index, including previously tracked paths. Default input. |
| `--ref REV` | Inspect the named commit or tree, even in a bare repository. |
| `--base REV` | Ignore findings already present in the base tree. An enlarged collision group still counts. |
| `--list FILE` | Accept a UTF-8 list separated by LF, CRLF or NUL. Use `-` for standard input. |
| `--zip FILE` | Inspect the ZIP directory and footer. No extraction. |
| `--encoding auto` | For unflagged ZIP names, try UTF-8 then CP437. Choose `gb18030`, `utf8` or `cp437` explicitly when needed. |
| `--prefix 32` | Reserve 32 UTF-16 units for the target root including the final separator. Range 0–259. |
| `--format text` | Also `json`, `markdown` or `github`. Use `--lang zh` for Chinese explanations. |
| `--fail-on error` | Choose `warning` for stricter checks or `never` for observation only. Input errors always fail. |

Exit codes are **0** below threshold, **1** for findings at or above threshold, **2** for input or usage errors. Reports include file names. Review them before sharing.

## Check pull requests

Copy [examples/pull-request.yml](examples/pull-request.yml) into your repository's `.github/workflows/` directory. The example uses a Linux runner, read-only repository access and the base commit supplied by GitHub. It pins TreeFerry to the exact commit for [v0.1.0](https://github.com/cjy-cwj/treeferry/releases/tag/v0.1.0).

A full history checkout in that example makes both revisions available. Run on a case-sensitive runner so checkout itself can succeed. The action reads the Git tree and does not execute the inspected project's files. It emits at most 50 annotations. The exit status considers every finding.

| Action input | Default | Meaning |
| --- | --- | --- |
| `revision` | `HEAD` | Tree to check |
| `base` | empty | Optional comparison tree |
| `threshold` | `error` | `error`, `warning` or `never` |
| `prefix` | `32` | Root allowance |
| `language` | `en` | `en` or `zh` |

## Real examples

The [case replay](docs/cases.md) compares public name lists immediately before and after two historical fixes. The xNVMe sample goes from three reserved directories to zero. The aprender archive directory goes from one collision to zero. These are test cases. They imply no adoption or endorsement by the upstream projects.

## Scope

TreeFerry uses practical comparison rules. Volume settings, application behavior and Unicode tables vary. It checks names only. It cannot certify extraction safety, link targets, file contents, imports or archive integrity. Submodules are opaque. Inspect a submodule as its own repository. See [rules, input limits and report fields](docs/rules.md).

## Development

```sh
node scripts/build.mjs
node scripts/build.mjs --check
node --test
```

The normal suite uses local fixtures and temporary Git repositories. Only the optional `node scripts/replay.mjs --online` example requests public path metadata. See [contributing](CONTRIBUTING.md) for a small first change.

[MIT License](LICENSE)
