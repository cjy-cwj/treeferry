# TreeFerry

[**Try it in your browser**](https://cjy-cwj.github.io/treeferry/) · [Compare two releases](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-demo) · [Download offline](https://github.com/cjy-cwj/treeferry/releases/latest/download/TreeFerry.html) · [简体中文](README.zh-CN.md)

Find file names that can break a Windows checkout, merge on macOS or exceed a common Linux name limit. Compare two ZIPs before extracting either one. Preview renames and save a separate UTF-8 ZIP in your browser without uploading your files.

[![Try TreeFerry. Guide.md and guide.md can collide on a case-insensitive volume.](site/preview-en.png)](https://cjy-cwj.github.io/treeferry/)

[Release notes](CHANGELOG.md) · [Rules and limits](docs/rules.md) · [Two historical fixes](docs/cases.md) · [Report a mismatch](https://github.com/cjy-cwj/treeferry/issues/new?template=path-report.md)

[Try four ZIP puzzles](https://cjy-cwj.github.io/treeferry/practice/) without an archive. Rename a folder, count filename bytes, keep duplicate entries apart and see how adding a file can introduce zero new findings. Download each path list to reproduce the result in the checker.

## Keep both files when the ZIP lists the same path twice

Try [exercise 3, Duplicates](https://cjy-cwj.github.io/treeferry/practice/#duplicate). Two files share the path `说明.txt`. See what happens when you add `-2` to both names, then try putting the files in separate folders.

**Renaming just one entry requires 0.6.0 or later.** Version 0.5.0 detects the duplicate but cannot rename a single occurrence. In a supported checker, choose **Identical names** on the start screen to load the built-in ZIP.

1. Leave **Copy 2 · Entry #2** selected. Choose **Preview** with the proposed name `说明-2.txt`.
2. Choose **Save ZIP copy**. Check which entry keeps its name and which changes, then download the copy.
3. Open the two notes in this example. `说明.txt` contains `Demo 1` and `说明-2.txt` contains `Demo 2`.

Entry numbers follow the ZIP central directory. They cannot tell you which file is newer or whether the contents match. Keep the original ZIP. You can also select a repeated file in **Paths**. A text list only previews names. Rebuild duplicate directory entries at the source.

## Save a renamed ZIP

Open [two notes with colliding names](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-case). Choose **Preview** and then **Save ZIP copy**. The new `docs/guide.md` and `docs/Guide-2.md` contain two different messages.

1. Open the [mixed-encoding example](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-encoding) and select **Try GB18030**. Confirm that the two names read `中文.txt` and `目录.txt`.
2. Choose **Save ZIP copy**, review the names and download the UTF-8 copy. The new file opens with those names even on the default encoding setting.
3. For your own ZIP, check the encoding first, then preview any renames. Resolve all findings in the current ZIP before saving. End comparison to see earlier findings that may be hidden.

The original stays untouched. The copy preserves compressed file data and omits comments and extra fields. Update links and imports yourself. A clean name check cannot establish whether extraction is safe. Use ordinary stored or Deflate ZIP32 files up to 128 MiB, 5,000 entries and 512 MiB of declared contents. Links, encrypted entries and ZIP64 are scan-only. Rebuild signed packages at source. See [copy limits](docs/rules.md#saving-a-zip-copy).

## Save and resume a rename plan

1. On [the example page](https://cjy-cwj.github.io/treeferry/#plan), choose **Download plan (JSON)** and then [open the matching two notes](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-case). For offline use, open the [original example ZIP](https://cjy-cwj.github.io/treeferry/treeferry-notes.zip) in TreeFerry.
2. Choose **Reports & plans → Open saved plan**. Select the JSON, review `docs/Guide.md` → `docs/Guide-2.md` and restore it. Undo one step to see the collision again.
3. With your own ZIP, preview at least one rename and choose **Reports & plans → Save rename plan**. Keep the JSON and the original ZIP. Open that ZIP again to resume. Restoring replaces the current edits and ends comparison. Cancel to keep your work.

TreeFerry checks the complete ZIP locally using its byte length and SHA-256. Changing the ZIP's file name is fine. Repacking it or changing the contents requires a new plan. The check does not authenticate the author. Review every step and keep paths private. Plans support ZIPs up to 128 MiB, 60 steps and 8 MiB of JSON. A regular report is for review only. [Format and migration](docs/rules.md#restorable-plans).

With a checkout and Node.js 22+, the separate writer can convert an old ZIP or apply a reviewed plan. Both examples require a new destination. For a 0.4.x plan, check the original ZIP yourself in the browser, confirm the preview and save a new plan first.

```sh
node bin/copy.mjs --zip old.zip --encoding gb18030 --out utf8.zip
node bin/copy.mjs --zip input.zip --plan treeferry-plan.json --out renamed.zip
```

## Use the standalone skill

[Download the skill](https://cjy-cwj.github.io/treeferry/treeferry-skill.zip) · [Inspect the instructions](skills/treeferry/SKILL.md)

Extract the `treeferry` folder under your project's `.agents/skills/`. Keep `SKILL.md` and the adjacent `scripts/` folder together. Start a new session. The helper uses Node.js 22+ and needs no package install or project clone.

- In Codex CLI, try `$treeferry Compare the index to HEAD. Only report new filename issues.`
- In DeepSeek Harness or Antigravity, try `/treeferry Check release.zip for Windows filename conflicts without making changes.`
- To try the bundled example, ask the agent to compare the two included lists. Expect one new collision and one skipped finding.

The script only inspects names. Consider the sensitivity of paths before sharing a report with a model.

## Try two paths

Open the [mixed-encoding ZIP](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-encoding). Click **Try GB18030**. The first name changes from `╓╨╬─.txt` to `中文.txt`. The UTF-8 flag keeps `目录.txt` unchanged. The [same example ZIP](https://cjy-cwj.github.io/treeferry/treeferry-encoding.zip) contains two empty text files. For your own archive, select a row in **Paths** and change the encoding in **Options**. The search clears and the same entry stays selected.

In the [screenshot example](https://cjy-cwj.github.io/treeferry/#time), replacing a colon with a dash would reuse the second file's name. Try the numbered alternative, then open the original sample in the full checker to test a name of your own.

Open the [reserved folder example](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-device). Preview a rename from `assets/aux/` to `auxiliary`. **View proposal** shows that the change affects both entries. Choose **Undo** to restore the example.

In the [Unicode example](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-unicode), both names look like `Café.svg`. Search **Paths** for `Café` to see both spellings. Return to **Findings** and use the code points in the rename picker to distinguish `U+00E9` from `U+0065 + U+0301`. Try changing one name to `Cafe-alt.svg`. These links identify built-in examples and never include your file names.

## Catch a regression

A pull request adds `docs/Guide.md`. An unchanged file is already named `docs/guide.md`. A check limited to the diff sees one path. TreeFerry checks the whole tree and compares the findings with the base revision.

```text
[error] CASE_CLASH · Names differ only by case · Windows · macOS
  "docs/Guide.md"
  "docs/guide.md"
  → Give each file a distinct name, then update imports and links.
```

Open the [interactive comparison](https://cjy-cwj.github.io/treeferry/TreeFerry.html#en-demo). Select **Preview** to try `Guide-2.md`. The new collision disappears. Choose **End comparison** and the earlier issue in `assets/aux/` is still visible.

For your own archives, open the **new ZIP first**, click **Compare**, then choose the earlier ZIP or path list. If the only difference at the top level is a version folder such as `bundle-1.0/` versus `bundle-1.1/`, select **Match enclosing folders**. Use this only for equivalent project roots. Previews and exports keep the current names.

## Try it offline

1. [Download the offline checker](https://github.com/cjy-cwj/treeferry/releases/latest/download/TreeFerry.html), or open [TreeFerry.html](TreeFerry.html) in an extracted source ZIP.
2. Open the file in a current browser, switch to English if needed, then choose **Try example**. The initial list contains ten paths, four errors and one warning.
3. Choose a finding and **Preview** a different name. A folder preview includes its descendants. Undo a step or export the remaining findings and proposed names as Markdown or JSON.

No account, install or server is needed for the page. It also accepts a folder, a ZIP, a UTF-8 path list or pasted paths. Prefer the original archive or Git index when a checkout may already have lost a file. The browser sees only names that survived extraction.

## Run from a terminal

Use Node.js 22 or later. Git is only required for Git inputs and the Git integration tests. No package installation is needed. Run from the TreeFerry source directory.

```sh
node bin/treeferry.mjs --list examples/windows-and-macos.txt --fail-on never
node bin/treeferry.mjs --list examples/fixed.txt
node bin/treeferry.mjs --list examples/after.txt --base-list examples/before.txt --align-roots --fail-on never
node bin/treeferry.mjs --zip /path/to/release.zip --format markdown
node bin/treeferry.mjs --zip current.zip --base-zip previous.zip --align-roots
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
| `--base-zip FILE` or `--base-list FILE` | With a ZIP or list, report only problems introduced since this earlier input. Read stdin on at most one side. |
| `--align-roots` | Match descendants of two different enclosing folders. Omit when paths are already comparable. |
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
node scripts/site.mjs
```

The site build writes a static copy to `dist/`. The normal suite uses local fixtures and temporary Git repositories. Only the optional `node scripts/replay.mjs --online` example requests public path metadata. See [contributing](CONTRIBUTING.md) for a small first change.

[MIT License](LICENSE)
