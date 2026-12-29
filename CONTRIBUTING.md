# Contributing to TreeFerry

Reports in English or Chinese are welcome. A small, anonymized list of paths is usually more useful than a whole archive.

## Report a mismatch

1. Reduce the problem to two or three relative paths. Replace private names. Use a trailing slash for directories.
2. Specify your operating system, disk behavior if known, Git or archive tool, TreeFerry version and which input mode you used.
3. Include the rule ID and explain what happened on the target system. Give an example of the desired output.

Avoid posting confidential paths, code, tokens or private archives. If a report might expose sensitive data, follow [the security guidance](SECURITY.md).

## Develop

Use Node.js 22 or later and Git. The project has no install step. Work on a branch and keep the change focused.

```sh
node scripts/build.mjs
node scripts/build-skill.mjs
node --test
node bin/treeferry.mjs --staged --fail-on warning
```

- `src/audit.mjs` checks a list of strings, compares reports and rehearses renames.
- `src/zip.mjs` accepts a Blob-like range reader. Avoid payload extraction and unbounded reads.
- `src/rules.mjs` contains the user-facing rule text in both languages.
- `src/report.mjs` formats terminal, Markdown and GitHub output.
- `web/` contains the source of the standalone page. Rebuild and commit `TreeFerry.html` when its inputs change.
- `scripts/build.mjs` and `scripts/site.mjs` share the small bundler in `scripts/pack.mjs`. Keep imports single-line and named, and use named function or constant exports.
- `skills/treeferry/` is a standalone distribution. Update the source modules and run `node scripts/build-skill.mjs` to regenerate the CLI, fixtures and license. The skill test detects drift.
- `site/` contains both languages, interactive examples and link previews. Run `node scripts/site.mjs` after the offline build. Serve `dist/` using a local static server and test both `/` and `/zh/`. The site uses relative asset links. Publish only the allowlisted generated files on the `gh-pages` branch. The skill ZIP is generated from six named files. Do not publish local reports, user archives or credentials.
- `test/` contains in-memory paths, generated ZIPs and temporary repositories. Do not add actual files named `AUX` or files that collide on macOS or Windows.

A useful first contribution is a regression test for a confirmed false positive. For a new rule, include a failing and a passing example, a primary source for the platform behavior, English and Chinese text, and an explanation of whether the rule should fail CI. Preserve the input limits and deterministic JSON format.

For UI changes, try the example, preview a rename, undo it and export a report. Check both languages and narrow screens. Ordinary tests run without network access. The optional case replay uses only fixed public GitHub endpoints.

## Maintainer releases

Run `node scripts/release.mjs` to preview the two download names, byte counts and SHA-256 hashes locally. It takes no file paths. The [TreeFerry checks](https://github.com/cjy-cwj/treeferry/actions/workflows/ci.yml) workflow offers the same preview under **Run workflow** on `main`. Leave `publish_tag` empty for a preview.

For a new stable release after `v0.6.0`, update `package.json`, `src/rules.mjs` and the first `## X.Y.Z` section of `CHANGELOG.md` together. Rebuild both distributions, review the changes and merge them into `main`. The repository owner can then start a fresh run on `main` with the matching `vX.Y.Z` tag. Pushes, pull requests and reruns cannot publish.

Once all six test jobs pass, the release job builds `TreeFerry.html` and `treeferry-skill.zip` from the tested commit. It checks both digests on the draft before publishing. Existing tags and public releases are left alone. If a transfer fails, inspect the draft and start a **new** run on the same commit. Only a matching draft with verified files can resume. Resolve conflicts on GitHub before trying again. The demo site is deployed separately.

## 中文

欢迎用中文提交问题。请给出最短的脱敏路径清单、系统和文件系统、输入方式、工具版本、规则编号，以及目标系统实际表现。建议用字符串、内存 ZIP 或临时 Git 对象复现，不要在仓库中真的创建会导致检出失败的文件。修改网页后请重新构建 `TreeFerry.html`。新增规则要同时提供命中和不命中的例子，并注明平台规则出处。

### 维护者发布新版本

打开 [TreeFerry checks](https://github.com/cjy-cwj/treeferry/actions/workflows/ci.yml)，点 **Run workflow** 并选择 `main`。留空 `publish_tag` 就能预览两个附件的大小和 SHA-256，也可以在本机运行 `node scripts/release.mjs` 预览。

发布入口仅支持高于 `v0.6.0` 的新正式版。先统一 `package.json`、`src/rules.mjs` 和 `CHANGELOG.md` 首节的版本号，重新构建并合入 `main`。仓库所有者再次点 **Run workflow**，填入对应的 `vX.Y.Z`。六项检查全部通过后，GitHub 会从同一提交构建两个附件，核对草稿中的文件和校验值，再公开发布。推送、PR 和重跑旧任务都不会发布。

若传输中断，先检查草稿，再从同一提交新发起一次运行。只有与本次构建完全对应的草稿才能续传。遇到同名标签、其他文件或校验值不符时，流程会停止。演示站另行部署。
