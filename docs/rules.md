# Rules and report format

[README](../README.md) · [Case replay](cases.md)

## Reading a finding

An **error** is a naming conflict or rejection under at least one target model. A **warning** is a compatibility risk that depends on the application, disk or intended directory layout. All rules run together. A clean result is limited to these checks.

Paths are relative, use `/` as a separator and have a final `/` for directories. Parent directories are inferred even if an archive omits explicit directory entries. A repeated parent is checked once. Identical entries in the input count as duplicates. A single path can trigger several different rules.

| Code | Level | What triggers it |
| --- | --- | --- |
| `CASE_CLASH` | error | File paths share a lowercase key. |
| `CASE_DIR` | warning | Directories share a lowercase key. Different child names can still coexist after a merge. |
| `NORM_CLASH` | error | Distinct lowercase file keys become equal under Unicode NFC. |
| `NORM_DIR` | warning | The same canonical comparison joins directories. |
| `FILE_DIR` | error | A file and an explicit or inferred directory collide by spelling, case, or canonical form. |
| `WIN_ALIAS` | error | Removing trailing spaces and dots from individual parts joins different lowercase keys. |
| `WIN_DEVICE` | error | A device stem such as `NUL`, `PRN`, `CON`, `AUX`, `COM1` or `LPT²`. Extensions do not avoid the rule. `CONIN$` and `CONOUT$` are treated conservatively. |
| `WIN_CHAR` | error | Reserved Win32 punctuation, a literal backslash, or a control character in a component. |
| `WIN_TRAILING` | error | A component ends in an ASCII space or period. |
| `WIN_SEGMENT` | error | A component exceeds 255 UTF-16 code units. |
| `UTF8_SIZE` | warning | A component exceeds 255 UTF-8 bytes, a common limit on Linux file systems. |
| `WIN_LENGTH` | warning | Root allowance plus relative length is at least 260 UTF-16 units. This models legacy Win32 tools. |
| `DUPLICATE` | error | An identical source entry occurs multiple times. |
| `RELATIVE` | error | A leading slash or backslash, initial drive designator, NUL, empty component, `.` or `..` segment. These paths are reported without adding them to the collision index. |

## Comparison model

For normalization collisions the browser, text, Markdown and GitHub output show code points from the differing span, excluding a shared prefix and suffix. A hint shows at most eight code points, with an ellipsis for longer spans. The browser search decomposes both the lowercased query and the candidate to Unicode NFD. Only the search key changes. The preview and JSON report retain exact input spellings.

The scanner groups paths using JavaScript's locale-independent `toLowerCase()`. It separately groups the resulting keys by canonical NFC and Windows suffix trimming. It reports a second-stage collision only when distinct keys join. A file/directory conflict is classified before a same-kind case or normalization conflict. Every retained group is sorted deterministically. No pairwise list of all possible collisions is constructed.

These are approximations. APFS and NTFS can use different tables and versions. Case-sensitive volumes, 8.3 aliases, platform-specific punctuation mapping, reserved Git administrative names, encoding changes, alternate extraction behavior and the distinction between all Unicode case folds are outside this model. The scanner does not resolve links or validate path references in source code.

For `--base`, compare full reports at the same root allowance. A finding is ignored if its rule and target platforms match a previous group containing every current path. An additional copy of a duplicate triggers a new finding. A renamed problem can count as new. When a legacy issue disappears or a group shrinks, it does not contribute to the failure threshold.

## Comparing two archives or lists

Use `--base-zip` or `--base-list` with a current `--zip` or `--list`. The same grouping logic applies to Git and to file pairs. The two snapshots can use different input types. The selected ZIP encoding and root allowance apply to both. Only one list can come from standard input.

Paths match exactly unless you ask to align two enclosing folders. `--align-roots` requires each input to have one distinct top-level folder with at least one descendant, no loose files and no malformed relative paths. It matches `v1/docs/guide.md` against `v2/docs/guide.md` without rewriting either audit. The directory names themselves and actual path lengths are still checked. Alignment is useful for archives of the same project. Applying it to unrelated folders can hide findings that look alike.

The browser enables this option for its paired built-in example. For your own files, select **Compare** after opening the new version. Matching starts in exact mode. Switch on **Match enclosing folders** when offered. A failed file read leaves the prior comparison intact. **End comparison** restores the full report and retains proposed renames. A new input or closing the page discards both lists.

## Input details

- **Git** reads NUL-separated output from [git ls-tree](https://git-scm.com/docs/git-ls-tree) or [git ls-files](https://git-scm.com/docs/git-ls-files). An unmerged index or a non-UTF-8 name fails explicitly. No submodule recursion or working-tree traversal is performed. Use a local repository you trust.
- **ZIP scans** read at most 65,557 trailing bytes, optional ZIP64 records and the central directory of a single-volume archive. The scanner never decompresses a member. It does not verify payloads, local headers, link targets or the integrity of the archive. Multi-volume, encrypted directories, some self-extracting and signed archives are unsupported.
- **Encoding** respects the UTF-8 flag and a valid Info-ZIP Unicode path field. For other non-ASCII names, automatic mode tries strict UTF-8 and then CP437. You can select GB18030 for a legacy Chinese archive. Decoding is a guess when metadata is missing. The report records the fallback encodings used.
- **Path lists** accept UTF-8 LF, CRLF and NUL separation. Blank lines are ignored for line lists. Whitespace in names is preserved. Prefer NUL format for names containing line breaks. A backslash is literal, not a path separator.
- **Folder input** uses browser-provided relative names, omits the chosen top-level folder and skips `.git` segments and empty directories. A browser may omit other files. The file picker can display an upload prompt even though this offline page does not transmit the files.
- **Preview** changes the exact selected file or the exact directory prefix, case-sensitively. Overwriting an occupied destination is refused. Previewing the same spelling as an existing directory may combine distinct children. Review the resulting plan manually. Undo and reset are in memory. No underlying path is edited.

## Saving a ZIP copy

The browser and the separate `bin/copy.mjs` command can produce a new archive. The scan CLI, GitHub Action and standalone Skill only inspect names. A normal scan reads the directory. Saving also checks the local headers, entry boundaries, sizes, descriptors and directory order before constructing a new ZIP. It reads back all output names. The worker keeps both the original scan and the proposal available for undo.

- Use an ordinary single-disk ZIP32, up to 128 MiB for each archive, 5,000 entries and 512 MiB total declared uncompressed size. Longer names or a switch to UTF-8 can take the output over that limit even if the input fits. Stored and Deflate entries may use 32-bit descriptors with or without a signature.
- Every current name must pass the audit, including warnings and earlier problems hidden by comparison. Resolve directory aliases and repeat the check with a realistic root length. Unresolved duplicate names, ambiguous records, links, unsupported extensions, encrypted entries and ZIP64 are rejected. The browser only offers this action on `.zip` inputs.
- For repeated file paths, choose the occurrence and review its one-based entry number. The number follows central-directory order (input order for a list) and stays fixed through earlier renames, searches and undo. The occurrence within a shrinking group may change. The preview defaults to its second copy. Check the retained name and renamed entries before saving. The tool never decides which file to keep or compares payloads. Repeated directories cannot be split this way. Repack at the source if more than 60 steps are necessary.
- Output names use UTF-8 in both local and central headers. The copy reuses compressed member bytes and the recorded CRCs. It does not decompress, recompute payload checksums, validate file contents, resolve links inside documents or guarantee extraction safety. Check any references affected by renaming.
- Copies retain DOS modification times, common DOS attributes and ordinary Unix permission bits when present. Archive and entry comments, extra fields, special permission bits and metadata such as Unix owner IDs are omitted. Extended timestamps can therefore lose precision. Rebuild signed packages and application bundles with their original tools.
- The separate writer never replaces an existing output. With `--plan` it requires a reviewed schema 2 or 3 plan. A wrong ZIP or invalid plan fails with exit 2 before any output is opened.

## Restorable plans

Choose **Reports & plans → Save rename plan** after a ZIP rename. Path-based plans use schema 2. Plans with an individual repeated file use schema 3 and require TreeFerry 0.6.0 or later. Both are independent of schema 1 reports. See [the path-based example plan](https://cjy-cwj.github.io/treeferry/treeferry-notes-plan.json) and its [source ZIP](https://cjy-cwj.github.io/treeferry/treeferry-notes.zip).

- Schema 3 adds a one-based `entry` to at least one step. For instance `{"from":"说明.txt","to":"说明-2.txt","affected":1,"entry":2}` selects the second record of the entire archive. At that step this file path must still be repeated, match the record and have `affected` equal to 1. Steps without `entry` keep the path-based semantics. Old plan formats cannot carry this field.

- `sourceZip.bytes` and `sourceZip.sha256` describe the exact input bytes. The digest is lowercase hexadecimal. Reopening an identical archive under a new file name works. A repack, an edited member or an altered comment changes the input. The plan contains rename paths, root length, encoding, entry count and those checks. It omits the ZIP payload, the original archive file name, other findings and comparison data.
- The browser and the writer read the full ZIP locally when checking a bound plan. Use a current browser with Web Crypto in a secure context. If unavailable, ordinary checks and reports still work. The ZIP limit is 128 MiB. Plans allow 1–60 steps and up to 8 MiB of UTF-8 JSON.
- `zip.encoding` captures the selected decoding mode. `zip.legacyEncodings` lists the actual fallback decoders. `summary.entries` counts all source entries. Every `plan` step must have an existing `from`, a valid same-parent `to` and an exact `affected` count. Replay uses the same rename rules as a manual edit and recalculates all findings. Always check the steps. A matching checksum cannot authenticate a plan or establish that an archive is safe to extract.
- Open the original ZIP and choose **Reports & plans → Open saved plan**. The preview leaves the current state intact. Confirming replaces the rename history and root/encoding options, ends comparison and restores the normal undo controls. This does not create a ZIP. Saving a ZIP remains a separate action with the additional limits above.
- The browser can preview a pre-0.5 schema 1 ZIP rename plan after checking its structure, paths and encodings. Those older plans lack a ZIP checksum. Verify the original archive yourself and acknowledge the warning before restoring. Save a new bound plan before using the CLI. There is no CLI override for a missing or mismatched checksum. Current schema 1 scan reports cannot be imported as plans.

## Resource limits

The default release processes up to 100,000 input entries, 4,096 UTF-16 units per path, 128 components per path and 12 million units in the entry list. Inferred parents count toward a separate limit of 250,000 nodes and 32 million units across expanded paths. The ZIP directory, Git command output and input text files are capped at 32 MiB each. The browser allows 60 rename steps per session. It displays the first 100 members of an individual collision group. Exports retain the full group.

## JSON schema 1

```json
{
  "tool": "TreeFerry",
  "version": "0.2.0",
  "schema": 1,
  "prefix": 32,
  "summary": {
    "entries": 2, "files": 2, "directories": 1,
    "longest": 13, "prefixBudget": 246, "errors": 1, "warnings": 0
  },
  "findings": [
    {
      "rule": "CASE_CLASH", "level": "error",
      "platforms": ["windows", "macos"],
      "paths": ["docs/Guide.md", "docs/guide.md"]
    }
  ]
}
```

- `entries` counts input records, including duplicates. `files` and `directories` count unique valid nodes, including inferred parents. `longest` excludes any final directory slash. `prefixBudget` equals 259 minus that maximum and may be negative.
- `errors` and `warnings` count emitted findings. In comparison mode these counts exclude existing findings. `comparison` gives `ignored`, `baseEntries`, `priorErrors` and `priorWarnings`.
- `comparison.alignedRoots` records the optional `before` and `after` folders with a trailing slash. `comparison.baseZip` gives encoding and link notes for an earlier ZIP. Both fields are optional in schema 1.
- A finding may have `copies`, `units`, `bytes` or `characters`. JSON preserves the original strings. Display and Markdown output make control characters and trailing spaces visible.
- Optional `zip` includes `legacyEncodings` and `links`. Optional `plan` lists ordered steps with `from`, `to`, `affected` and, for a single repeated file, `entry`. When a plan exists, the reported findings describe its simulated result. Exports contain path names, so check for private information before posting.

## References

- [Microsoft naming conventions](https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file) and [maximum path length](https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation)
- [Apple File System FAQ](https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/APFS_Guide/FAQ/FAQ.html)
- [Linux kernel documentation for ext4 directory entries](https://docs.kernel.org/filesystems/ext4/directory.html)
- [PKWARE ZIP format specification](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT), especially the central directory and Unicode path extra field
