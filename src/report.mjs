import { describe, displayPath } from './rules.mjs';

const operatingSystems = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };
export const platformNames = item => item.platforms.map(p => operatingSystems[p]).join(' · ');

// Locate the differing span in code points, so long shared directories don't
// bury the accent and UTF-16 surrogate pairs never get split in the label.
export function unicodeHints(paths) {
  if (paths.length < 2) return [];
  const first = [...paths[0]];
  let left = first.length, right = first.length;
  for (let n = 1; n < paths.length; n++) {
    const points = [...paths[n]];
    let i = 0;
    while (i < left && points[i] === first[i]) i++;
    left = i;
    i = 0;
    while (i < right && points.at(-1 - i) === first.at(-1 - i)) i++;
    right = i;
  }
  return paths.map(path => {
    const points = [...path];
    const end = points.length - right;
    const diff = points.slice(left, Math.min(left + 8, end));
    const hex = diff.map(ch => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
    return (hex.join(' + ') || '∅') + (end - left > 8 ? ' …' : '');
  });
}

function labelsFor(issue) {
  return issue.rule.startsWith('NORM_') ? unicodeHints(issue.paths) : [];
}

// Once the conflict is fixed, the other spelling may no longer appear in
// the report. Keep the source spelling identifiable in the proposed plan.
export function sourceHint(path) {
  const nfc = path.normalize('NFC');
  const alternate = nfc === path ? path.normalize('NFD') : nfc;
  return alternate === path ? '' : unicodeHints([path, alternate])[0];
}

export function measurement(item, lang = 'en') {
  const zh = lang === 'zh';
  if (item.copies) return zh ? item.copies + ' 个副本' : item.copies + ' copies';
  if (item.units) return item.units + (zh ? ' 个 UTF-16 单元' : ' UTF-16 units');
  if (item.bytes) return item.bytes + (zh ? ' 个 UTF-8 字节' : ' UTF-8 bytes');
  if (item.characters) return item.characters.map(displayPath).join(' ');
  return '';
}

export function summaryText(report, lang = 'en') {
  const { entries, errors, warnings } = report.summary;
  const ignored = report.comparison?.ignored;
  if (lang === 'zh') return entries + ' 条路径，' + errors + ' 项错误，' + warnings + ' 项提醒' +
    (ignored !== undefined ? '。已忽略 ' + ignored + ' 项原有问题' : '');
  return entries + (entries === 1 ? ' entry, ' : ' entries, ') + errors + (errors === 1 ? ' error, ' : ' errors, ') +
    warnings + (warnings === 1 ? ' warning' : ' warnings') +
    (ignored !== undefined ? '. Skipped ' + ignored + (ignored === 1 ? ' existing finding' : ' existing findings') : '');
}

export function zipNote(info, lang = 'en') {
  if (!info) return '';
  const zh = lang === 'zh';
  const notes = [];
  if (info.legacyEncodings.length) {
    const labels = info.legacyEncodings.map(e => e === 'utf8' ? 'UTF-8' : e.toUpperCase()).join(', ');
    notes.push(zh ? '未标记编码的名称按 ' + labels + ' 解读。如有乱码，请切换 ZIP 编码。'
      : 'Unflagged names decoded as ' + labels + '. Change the ZIP encoding if names look wrong.');
  }
  if (info.links) notes.push(zh ? '发现 ' + info.links + ' 个符号链接，仅检查名称。'
    : info.links + (info.links === 1 ? ' symlink' : ' symlinks') + ' detected. Only names were checked.');
  return notes.join(' ');
}

// Use a separate indented block for each path. User-controlled names cannot
// terminate a code fence, add a Markdown link or become a workflow command.
function line(path) {
  return '    ' + JSON.stringify(displayPath(path));
}

export function markdown(report, lang = 'en') {
  const zh = lang === 'zh';
  const out = ['# TreeFerry · ' + (zh ? '跨平台路径报告' : 'Path portability report'), '',
    summaryText(report, lang), '',
    zh ? '根目录预留 ' + report.prefix + ' 个 UTF-16 单元。仅检查路径名称。'
      : 'Root allowance is ' + report.prefix + ' UTF-16 units. Only path names were checked.', ''];
  if (report.zip) out.push(zipNote(report.zip, lang), '');
  const roots = report.comparison?.alignedRoots;
  if (roots) out.push(zh ? '比对时已对齐顶层目录（旧版 → 新版）' : 'Matched enclosing folders (earlier → current)',
    '', line(roots.before) + ' → ' + line(roots.after).trimStart(), '');
  const prior = zipNote(report.comparison?.baseZip, lang);
  if (prior) out.push((zh ? '旧版 ZIP · ' : 'Earlier ZIP · ') + prior, '');
  if (report.plan?.length) {
    out.push(zh ? '## 试改方案（原文件未修改）' : '## Proposed renames (no files changed)', '');
    for (const step of report.plan) {
      const hint = sourceHint(step.from);
      const entry = step.entry === undefined ? '' : (zh ? '  [条目 #' : '  [entry #') + step.entry + ']';
      out.push(line(step.from) + entry + (hint ? '  [' + hint + ']' : '') + ' → ' + line(step.to).trimStart() + '  (' + step.affected + ')');
    }
    out.push('', zh ? '以下是应用上述方案后的模拟结果。' : 'Findings below reflect the simulation.', '');
  }
  if (!report.findings.length) {
    out.push(report.comparison
      ? (zh ? '没有发现新增问题。' : 'No new findings.')
      : (zh ? '本次规则未发现问题。' : 'No findings under these rules.'), '');
  }
  for (const issue of report.findings) {
    const { title, why, fix } = describe(issue.rule, lang);
    const level = zh ? (issue.level === 'error' ? '错误' : '提醒') : issue.level;
    const hints = labelsFor(issue);
    out.push('## ' + level + ' · ' + title + ' (' + issue.rule + ')', '', platformNames(issue), '');
    for (const [i, path] of issue.paths.entries()) out.push(line(path) + (hints[i] ? '  [' + hints[i] + ']' : ''));
    if (measurement(issue, lang)) out.push(line(measurement(issue, lang)));
    out.push('', why, '', fix, '');
  }
  return out.join('\n') + '\n';
}

function escCommand(value) {
  return value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}
function escProperty(value) {
  return escCommand(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
}

export function renderReport(report, { format = 'text', lang = 'en' } = {}) {
  if (format === 'json') return JSON.stringify(report, null, 2) + '\n';
  if (format === 'markdown') return markdown(report, lang);
  if (!['github', 'text'].includes(format)) throw new Error('Unknown format.');
  const out = ['TreeFerry ' + report.version + ' · ' + summaryText(report, lang)];
  if (report.zip && zipNote(report.zip, lang)) out.push(zipNote(report.zip, lang));
  const roots = report.comparison?.alignedRoots;
  if (roots) out.push(lang === 'zh' ? '比较时已对齐两个顶层目录。' : 'Enclosing folders aligned for comparison.');
  const prior = zipNote(report.comparison?.baseZip, lang);
  if (prior) out.push((lang === 'zh' ? '旧版 ZIP · ' : 'Earlier ZIP · ') + prior);
  const max = format === 'github' ? 50 : report.findings.length;
  for (const issue of report.findings.slice(0, max)) {
    const { title, fix } = describe(issue.rule, lang);
    const hints = labelsFor(issue);
    const files = issue.paths.map(displayPath);
    const suffix = i => hints[i] ? ' [' + hints[i] + ']' : '';
    const extra = measurement(issue, lang);
    if (format === 'github') {
      const file = issue.paths[0];
      const where = !file.endsWith('/') && issue.rule !== 'RELATIVE' && file === files[0] && file.length < 512
        ? 'file=' + escProperty(file) + ',' : '';
      const message = [title, files.slice(0, 4).map((name, i) => name + suffix(i)).join(' ↔ ').slice(0, 1200), extra, fix].filter(Boolean).join(' · ');
      out.push('::' + issue.level + ' ' + where + 'title=TreeFerry ' + issue.rule + '::' + escCommand(message));
    } else {
      out.push('', '[' + issue.level + '] ' + issue.rule + ' · ' + title + ' · ' + platformNames(issue));
      for (const [i, name] of files.entries()) out.push('  ' + JSON.stringify(name) + suffix(i));
      if (extra) out.push('  ' + extra);
      out.push('  → ' + fix);
    }
  }
  if (report.findings.length > max) out.push(lang === 'zh' ? '只显示前 50 项，使用 JSON 获取完整结果。'
    : 'Showing the first 50 findings. Use JSON for the full report.');
  return out.join('\n') + '\n';
}

export function exitStatus(report, failOn = 'error') {
  if (failOn === 'never') return 0;
  return (report.summary.errors || (failOn === 'warning' && report.summary.warnings)) ? 1 : 0;
}
