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

## 中文

欢迎用中文提交问题。请给出最短的脱敏路径清单、系统和文件系统、输入方式、工具版本、规则编号，以及目标系统实际表现。建议用字符串、内存 ZIP 或临时 Git 对象复现，不要在仓库中真的创建会导致检出失败的文件。修改网页后请重新构建 `TreeFerry.html`。新增规则要同时提供命中和不命中的例子，并注明平台规则出处。
