import { describe, displayPath, LIMITS } from '../src/rules.mjs';
import { canRenamePath, suggestName } from '../src/audit.mjs';
import { markdown, measurement, platformNames, sourceHint, unicodeHints, zipNote } from '../src/report.mjs';
import { defaultOptions, exampleRoute, pathPosition, pathRows, prepareLoad, repeatedFile, searchKey, zipCopyName } from './search.mjs';

const $ = id => document.getElementById(id);
const el = (tag, text, css) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (css) node.className = css;
  return node;
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}
function button(label, action, css = 'outline') {
  const btn = el('button', label, css);
  btn.type = 'button';
  btn.onclick = action;
  return btn;
}
const labels = {
  offline: ['本机处理', 'Runs locally'],
  help: ['使用说明', 'Help'],
  headline: ['跨平台文件名检查', 'Check file names across platforms'],
  lead: ['提前发现可能让 Git 检出或 ZIP 解压失败的路径，试试怎么改名。', 'Find Git checkout and ZIP extraction conflicts. Preview a rename before changing files.'],
  sample: ['试用示例', 'Try example'],
  compareHead: ['只看新版多了哪些问题', 'What changed between releases?'],
  compareHelp: ['先打开新版 ZIP 或清单，再点「对比旧版」。也可以用两份内置清单试一遍。', 'Open the new ZIP or list first, then choose Compare. Or try two built-in lists.'],
  compareSample: ['试用版本对比', 'Try comparison'],
  encodingHead: ['ZIP 里只有部分中文名乱码？', 'Only some ZIP names look wrong?'],
  encodingHelp: ['用两条路径试试 GB18030。示例已内置，无需准备文件。', 'Try GB18030 on a built-in ZIP with two names. No file needed.'],
  encodingSample: ['试读示例 ZIP', 'Try ZIP encoding'],
  compare: ['对比旧版', 'Compare'],
  feedback: ['反馈问题', 'Report an issue'],
  getOffline: ['下载离线版', 'Download offline'],
  drag: ['拖入 ZIP 文件或路径清单', 'Drop a ZIP or a path list here'],
  formats: ['支持 ZIP、TXT 和 Git 路径清单，最多 10 万条路径', 'ZIP, TXT or Git path list · up to 100,000 entries'],
  browse: ['选择文件', 'Choose file'],
  folder: ['选择文件夹', 'Choose folder'],
  paste: ['粘贴路径', 'Paste paths'],
  privacy: ['本机处理，不上传文件，不改动原件', 'Processed locally. No uploads or changes to your files.'],
  settings: ['检查选项', 'Options'],
  footer: ['适用于 Windows、macOS 和 Linux', 'Windows, macOS and Linux'],
  back: ['重新选择', 'New scan'],
  download: ['导出报告', 'Export report'],
  reportsPlans: ['报告与方案', 'Reports & plans'],
  savePlan: ['保存试改方案', 'Save rename plan'],
  openPlan: ['从 JSON 恢复方案', 'Open saved plan'],
  saveCopy: ['另存 ZIP', 'Save ZIP copy'],
  copyHead: ['同名的两份文档，都能留下吗？', 'Can you keep both documents?'],
  copyHelp: ['给其中一份改名，再下载两份都保留的 ZIP 副本。', 'Rename one file and download a ZIP containing both.'],
  copySample: ['仅大小写不同', 'Different case'],
  duplicateSample: ['完全同名', 'Identical names'],
  undo: ['撤销一步', 'Undo'],
  reset: ['全部还原', 'Reset all'],
  simulation: ['改名仅供预览，原文件保持不变。', 'Preview only. Your files remain unchanged.'],
  cancel: ['取消', 'Cancel'],
  busy: ['正在检查路径…', 'Checking names…']
};

// Recognize only fixed example identifiers. No visitor-supplied paths in URLs.
const route = exampleRoute(location.hash, lessons);
let lang = route?.lang ?? (/^zh/iu.test(navigator.language) ? 'zh' : 'en');
const tr = (zh, en) => lang === 'zh' ? zh : en;
const label = key => tr(...labels[key]);
const pretty = n => n.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US');
const languageName = value => value === 'auto' ? tr('自动识别', 'Auto') : value === 'utf8' ? 'UTF-8' : value.toUpperCase();
let options = defaultOptions;
let worker, activeSource, pendingSource, report, paths = [], tab = 'all', selected = 0, page = 0, filtered = [];
let busyTimer, toastTimer, earlierName, roots;
let pathIndices = null;
let requestId = 0, operation, previewToken;
const pageSize = 40;
const mobile = () => matchMedia('(max-width:760px)').matches;

function translate() {
  document.documentElement.lang = tr('zh-CN', 'en');
  document.title = 'TreeFerry · ' + label('headline');
  document.querySelectorAll('[data-i]').forEach(node => { node.textContent = label(node.dataset.i); });
  $('language').textContent = tr('English', '中文');
  $('getOffline').hidden = location.protocol === 'file:';
  $('compare').querySelector('span').textContent = report?.comparison ? tr('更换旧版', 'Replace base') : label('compare');
  $('close').setAttribute('aria-label', tr('关闭', 'Close'));
  $('search').placeholder = tr('搜索路径或问题类型', 'Search paths or rules');
  $('search').setAttribute('aria-label', $('search').placeholder);
  $('settingSummary').textContent = tr('根目录预留 ' + options.prefix + ' 个单元 · ZIP 编码' + languageName(options.encoding),
    'Root length ' + options.prefix + ' · ZIP ' + languageName(options.encoding));
  if (report) render();
}
function toast(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}
function dialog(title, ...children) {
  $('modalTitle').textContent = title;
  $('modalBody').replaceChildren(...children);
  $('modal').showModal();
  $('modal').scrollTop = 0;
}
function abandonPreview() {
  if (previewToken !== undefined) worker?.postMessage({ type: 'discardPlan' });
  previewToken = undefined;
}
function closeModal() {
  abandonPreview();
  $('modal').close();
}
function focusNote(note) {
  note.tabIndex = -1;
  note.focus({ preventScroll: true });
}
function errorBox(message) {
  const note = el('p', message, 'planWarning');
  note.setAttribute('role', 'alert');
  dialog(tr('暂时无法完成', 'Unable to continue'), note, button(tr('知道了', 'OK'), closeModal, 'primary'));
  focusNote(note);
}
function help() {
  dialog(label('help'),
    el('h3', tr('怎么接着上次试改', 'Resume a rename plan')),
    el('p', tr('打开 .zip 并试改，点「报告与方案」→「保存试改方案」。下次先打开同一份原包，点「报告与方案」→「从 JSON 恢复方案」。整包核对通过后，逐步检查改名，再决定是否恢复。老版本没有原包校验值，需要自己确认。检查报告不能恢复。', 'Open a .zip, preview a rename and use Reports & plans → Save rename plan. Next time, open the same original ZIP and choose Reports & plans → Open saved plan. Review each change after the ZIP check. Older plans require manual verification. Reports cannot be restored.')),
    el('h3', tr('怎样另存 ZIP', 'Save a separate ZIP')),
    el('p', tr('打开普通 .zip，核对编码，试改到全部问题消失，再点「另存 ZIP」。支持 128 MiB 以内的普通 ZIP32，最多 5,000 条路径、标称解压后不超过 512 MiB。只支持存储和 Deflate。链接、加密与特殊格式只能检查。', 'Open a .zip, confirm the encoding and resolve all findings before selecting Save ZIP copy. Ordinary stored or Deflate ZIP32 only. Maximum 128 MiB, 5,000 entries and 512 MiB declared contents. Links, encryption and special formats are scan-only.')),
    el('h3', tr('从哪里开始', 'Choose a source')),
    el('p', tr('选择 ZIP、纯文本清单或本地文件夹。清单每行一条相对路径，用 / 分隔。目录以 / 结尾。也可以直接读取 git ls-files -z 生成的 UTF-8 清单。', 'Choose a ZIP, a text file or a folder. Use one relative path per line, with / between parts and a final / for directories. UTF-8 output from git ls-files -z also works.')),
    el('h3', tr('为什么推荐 ZIP 或 Git 清单', 'Why prefer a ZIP or Git list?')),
    el('p', tr('已经解压到本机的文件夹可能丢失冲突文件。文件夹模式只检查浏览器列出的文件名，略过 .git 和空目录。常规检查仅读取 ZIP 尾部与目录。保存或核对方案会在本机读取整个原包，另存副本会读取压缩数据，均不解压。', 'Your file system may already have merged names. Folder mode sees the files your browser lists, excluding .git and empty directories. A scan reads the ZIP tail and central directory. Saving or checking plans reads the whole ZIP locally. Saving a copy reads compressed data. Nothing is extracted.')),
    el('h3', tr('如何处理结果', 'Review and rehearse')),
    el('p', tr('点选问题，填写一个新名字并试改。试改目录时会同步更新下面的路径。可导出 Markdown 或 JSON 报告，在原仓库中自行改名并更新引用。', 'Select a finding and preview a new name. Renaming a folder also updates descendants. Export a Markdown or JSON report and update the names and references in your repository.')),
    el('h3', label('compareHead')),
    el('p', tr('先检查新版，再选择旧版 ZIP 或清单。默认按完整路径匹配。两个版本各自只有一个外层目录且目录名不同时，可勾选对齐目录。仅在它们代表同一个项目时使用。试改、导出和错误统计都以新版为准。', 'Check the current version, then select an earlier ZIP or list. Paths match exactly by default. If each version has one enclosing folder with a different name, align the folders only if they represent the same project. Previews and exports use current paths.')),
    el('h3', tr('检查范围', 'Scope')),
    el('p', tr('按常见文件系统的规则估算。不同磁盘、编码和程序可能表现不同。无法验证文件内容、链接目标、归档完整性或解压安全性。', 'These are portability heuristics. File systems, encodings and applications vary. Contents, link targets, archive integrity and extraction safety are outside this check.')),
    button(tr('返回', 'Close'), closeModal, 'primary'));
}
function chooseSettings() {
  const length = el('input', undefined, 'field');
  Object.assign(length, { type: 'number', id: 'prefix', min: '0', max: '259', step: '1', required: true, value: String(options.prefix) });
  const rootLabel = el('label', tr('根目录预留长度（0–259）', 'Root length (0–259)'));
  rootLabel.htmlFor = 'prefix';
  const encoding = el('select', undefined, 'field');
  encoding.id = 'encoding';
  for (const code of ['auto', 'utf8', 'gb18030', 'cp437']) encoding.add(new Option(languageName(code), code));
  encoding.value = options.encoding;
  encoding.disabled = Boolean(report?.plan?.length && report.zip);
  const encLabel = el('label', tr('ZIP 文件名编码', 'ZIP name encoding'));
  encLabel.htmlFor = 'encoding';
  const encHint = encoding.disabled ? tr('还原试改后可以切换编码。', 'Reset your plan to change the encoding.')
    : tr('旧版中文 ZIP 出现乱码时可选 GB18030。已标记为 UTF-8 的名称始终按 UTF-8 读取。', 'Try GB18030 for older Chinese ZIP files. Names flagged as UTF-8 always use UTF-8.');
  const save = () => {
    if (!length.reportValidity()) return;
    const next = { prefix: Number(length.value), encoding: encoding.value };
    closeModal();
    if (report) send({ type: 'settings', ...next });
    else { options = next; translate(); }
  };
  dialog(label('settings'), rootLabel, length,
    el('p', tr('按 UTF-16 单元计，包含最后的分隔符。C:\\src\\ 共 7 个单元。加上相对路径达到 260 时提醒。', 'Count UTF-16 units including the last separator. C:\\src\\ uses 7. We warn at a combined length of 260.'), 'note'),
    encLabel, encoding, el('p', encHint, 'note'), button(tr('应用选项', 'Apply options'), save, 'primary'));
}
function paste() {
  const box = el('textarea', undefined, 'field');
  box.placeholder = 'src/Guide.md\nsrc/guide.md\nassets/aux/icon.svg';
  box.spellcheck = false;
  box.setAttribute('aria-label', label('paste'));
  function run() {
    if (!box.value.replace(/[\n\r]/gu, '')) { box.focus(); return; }
    closeModal();
    load({ kind: 'paste', text: box.value });
  }
  dialog(label('paste'), el('p', tr('每行一条相对路径，用 / 分隔。名称末尾的空格会保留。', 'One relative path per line. Use forward slashes. Trailing spaces are preserved.')),
    box, button(tr('开始检查', 'Check paths'), run, 'primary'));
  box.focus();
}
function confirmPlan(action) {
  if (!report?.plan?.length) return action();
  dialog(tr('放弃当前试改方案？', 'Discard your rename plan?'),
    el('p', tr('未导出的试改记录会清空。原文件不受影响。', 'Unsaved proposals will be lost. The original files are unchanged.')),
    button(tr('放弃方案', 'Discard plan'), () => { closeModal(); action(); }, 'primary'),
    button(tr('取消', 'Cancel'), closeModal));
}
function stepRows(plan) {
  return plan.map((step, i) => {
    const row = el('div', undefined, 'step');
    const hint = sourceHint(step.from);
    const scope = step.entry !== undefined
      ? tr('仅改条目 #', 'Only entry #') + step.entry
      : tr('影响 ' + step.affected + ' 条路径',
        step.affected + (step.affected === 1 ? ' affected entry' : ' affected entries'));
    row.append(el('span', (i + 1) + ' · ' + scope), el('code', displayPath(step.from)));
    if (hint) row.append(el('code', hint, 'unicode'));
    row.append(el('code', '→ ' + displayPath(step.to)));
    return row;
  });
}
function showPlan() {
  dialog(tr('试改记录', 'Proposed renames'), el('p', label('simulation')), ...stepRows(report.plan),
    button(label(canPlan() ? 'reportsPlans' : 'download'), () => { closeModal(); exportChoices(); }, 'primary'));
}
function canPlan() {
  return activeSource?.kind === 'zip' && /\.zip$/iu.test(activeSource.name);
}
function previewRestore(message) {
  previewToken = message.token;
  const { entries, errors, warnings } = message.summary;
  const state = el('p', message.legacy
    ? tr('旧版方案没有原包校验值。请自行确认这是导出时的原 ZIP，并核对下面每一步。', 'Older plan without a ZIP checksum. Confirm this is the original archive and review every step.')
    : tr('原 ZIP 的大小和 SHA-256 一致。请核对下面的改名步骤，校验值无法证明方案来源。', 'ZIP size and SHA-256 match. Check each proposed rename. A match cannot verify the author.'),
    message.legacy ? 'planWarning' : 'planMatch');
  state.setAttribute('role', message.legacy ? 'alert' : 'status');
  const info = el('p', tr('恢复后，' + pretty(entries) + ' 条路径有 ' + errors + ' 项错误、' + warnings + ' 项提醒。',
    'After restore · ' + pretty(entries) + ' entries · ' + errors + ' errors · ' + warnings + ' warnings'));
  const settings = el('p', tr('根目录预留 ' + message.prefix + ' 个单元 · 编码 ' + languageName(message.encoding),
    'Root length ' + message.prefix + ' · Encoding ' + languageName(message.encoding)), 'note');
  const review = el('input');
  review.type = 'checkbox';
  const ack = el('label', undefined, 'confirmLegacy');
  ack.append(review, tr(' 已确认原 ZIP 和全部改名步骤', ' I checked the original ZIP and every step'));
  const accept = button(tr('恢复 ' + message.plan.length + ' 步试改', 'Restore plan (' + message.plan.length + ')'), () => {
    const token = previewToken;
    previewToken = undefined;
    closeModal();
    send({ type: 'restorePlan', token, reviewedLegacy: review.checked });
  }, 'primary');
  accept.disabled = message.legacy;
  review.onchange = () => { accept.disabled = !review.checked; };
  const effects = [tr('仅更新预览，不会写入文件。', 'Updates the preview only. No files are written.')];
  if (report.plan?.length) effects.push(tr('会替换当前 ' + report.plan.length + ' 步试改。', 'Replaces the current ' + report.plan.length + ' rename step(s).'));
  if (report.comparison) effects.push(tr('会退出版本对比。', 'Ends comparison.'));
  dialog(tr('确认恢复方案', 'Review saved plan'), state,
    el('code', displayPath(activeSource.name), 'originalZip'), info, settings,
    ...stepRows(message.plan), el('p', effects.join(tr('', ' ')), 'note'),
    ...(message.legacy ? [ack] : []), accept, button(label('cancel'), closeModal));
  focusNote(state);
}
function saveBlob(blob, name) {
  const link = el('a');
  link.download = name;
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function previewCopy(copy) {
  const preview = el('div', undefined, 'copyPreview');
  for (const { before, after, entry } of copy.preview) {
    const row = el('div', undefined, 'step');
    if (entry) row.append(el('span', tr('原包条目 #', 'Original entry #') + entry +
      (before === after ? tr(' · 保留原名', ' · Name kept') : tr(' · 改名', ' · Renamed'))));
    const changed = before && before !== after;
    if (changed) row.append(el('code', displayPath(before)));
    row.append(el('code', (changed ? '→ ' : '') + displayPath(after)));
    preview.append(row);
  }
  const encodings = report.zip.legacyEncodings;
  const hint = encodings.length
    ? tr('本次按 ' + encodings.join('、').toUpperCase() + ' 读取未标注的名称。若仍有乱码，请返回「检查选项」核对编码。',
      'Unmarked names were read as ' + encodings.join(', ').toUpperCase() + '. If names look wrong, check Options before saving.')
    : tr('请先核对名称。副本使用 UTF-8，原包保持不变。', 'Check the names first. This copy uses UTF-8. The original stays unchanged.');
  const name = zipCopyName(activeSource.name);
  const save = button(tr('下载 UTF-8 副本', 'Download UTF-8 copy'), () => {
    saveBlob(copy.blob, name);
    closeModal();
  }, 'primary');
  dialog(label('saveCopy'),
    el('p', copy.renamed
      ? tr('已复查全部 ' + pretty(copy.entries) + ' 条路径，其中 ' + pretty(copy.renamed) + ' 条已改名。',
        'Checked all ' + pretty(copy.entries) + ' entries. Names changed for ' + pretty(copy.renamed) + '.')
      : tr('已复查全部 ' + pretty(copy.entries) + ' 条路径。副本会按当前显示的名称写入 UTF-8。',
        'Checked all ' + pretty(copy.entries) + ' entries. The copy uses the displayed names, encoded in UTF-8.')),
    el('h3', tr('名称预览', 'Name preview')), preview, el('p', hint),
    el('p', tr('副本包含当前 ZIP 的全部文件。压缩数据不变，文档内的链接不会更新。注释和扩展字段会移除。未验证文件内容或解压安全性，签名包请从源文件重建。',
      'Includes all current files with their original compressed data. Links inside files stay unchanged. Comments and extra fields are omitted. Contents and extraction safety are not checked. Rebuild signed packages at source.'), 'note'),
    el('p', tr('另存为 ', 'Save as ') + displayPath(name), 'note'),
    save, button(tr('返回检查', 'Back to scan'), closeModal));
  // Do not retain the generated archive after Escape, Cancel or Download.
  $('modal').addEventListener('close', () => {
    save.onclick = null;
    if ($('modalBody').contains(save)) $('modalBody').replaceChildren();
  }, { once: true });
}

function exportChoices() {
  const zip = canPlan();
  function save(format) {
    const md = format === 'md';
    const bytes = md ? markdown(report, lang) : JSON.stringify(report, null, 2) + '\n';
    const blob = new Blob([bytes], { type: md ? 'text/markdown;charset=utf-8' : 'application/json' });
    saveBlob(blob, 'treeferry-' + (report.plan?.length && !zip ? 'plan' : 'report') + '.' + format);
    closeModal();
  }
  const choices = [];
  if (zip) {
    choices.push(el('p', tr('用同一份 ZIP 接着试改。保存或恢复方案会在本机核对整个原包，支持 128 MiB 以内的 ZIP。方案含改名前后的路径和原包校验值，请妥善保管。',
      'Resume with the same ZIP. Saving or opening a plan checks the complete archive locally, up to 128 MiB. Plans include the changed paths and a ZIP checksum. Keep them private.')));
    if (report.plan?.length) choices.push(button(label('savePlan'), () => {
      closeModal();
      send({ type: 'savePlan' });
    }, 'primary'));
    choices.push(button(label('openPlan'), () => $('planPicker').click(), report.plan?.length ? 'outline' : 'primary'),
      el('h3', tr('检查报告', 'Scan reports')),
      el('p', tr('下面的报告供阅读和分析，不能恢复试改。', 'These reports are for review and cannot be restored.'), 'note'));
  }
  dialog(label(zip ? 'reportsPlans' : 'download'), ...choices,
    ...(report.comparison ? [el('p', tr('当前只导出新增问题。需要列出全部问题时，请先退出版本对比。', 'This export lists new findings only. End comparison to include existing findings.'))] : []),
    el('p', tr('导出包含试改记录，不受搜索和分类筛选影响。报告包含路径名称，分享前请留意隐私。', 'Exports include proposed renames and ignore search and category filters. Review path names before sharing.')),
    button(tr('下载 Markdown 报告', 'Download Markdown'), () => save('md'), zip ? 'outline' : 'primary'),
    button(zip ? tr('下载 JSON 报告', 'Download JSON report') : tr('下载 JSON 数据', 'Download JSON'), () => save('json')));
}

function setBusy(value) {
  clearTimeout(busyTimer);
  $('busy').hidden = true;
  document.querySelector('main').inert = value;
  $('help').disabled = value;
  $('language').disabled = value;
  if (value) {
    $('toast').hidden = true;
    busyTimer = setTimeout(() => { $('busy').hidden = false; }, 240);
  }
}
function home() {
  worker?.terminate();
  previewToken = operation = undefined;
  if (activeSource?.previousOptions) options = activeSource.previousOptions;
  worker = pendingSource = activeSource = report = earlierName = roots = undefined;
  paths = []; filtered = []; pathIndices = null;
  setBusy(false);
  $('search').value = '';
  $('workspace').hidden = true;
  $('welcome').hidden = false;
  if (location.protocol !== 'file:' && exampleRoute(location.hash, lessons)?.key) history.replaceState(null, '', '#' + lang);
  $('toast').hidden = true;
  for (const id of ['rows', 'detail', 'fileTitle', 'notices', 'modalBody', 'comparison']) $(id).replaceChildren();
  translate();
  $('browse').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function send(data) {
  if (!worker) {
    const url = URL.createObjectURL(new Blob([$('worker-src').textContent], { type: 'text/javascript' }));
    try {
      worker = new Worker(url);
    } catch {
      return errorBox(tr('浏览器无法启动本机检查。请在新版 Edge、Chrome 或 Firefox 中打开这个文件。', 'Cannot start the local checker. Open this file in a recent Edge, Chrome or Firefox.'));
    } finally { URL.revokeObjectURL(url); }
    worker.onerror = () => {
      home();
      errorBox(tr('检查中断。请使用新版浏览器或缩小输入。', 'The checker stopped. Try a current browser or a smaller input.'));
    };
    worker.onmessage = ({ data: message }) => {
      if (message.request !== requestId) return;
      operation = undefined;
      setBusy(false);
      // Making main inert clears focus. Give native dialogs an opener to
      // return to on Escape, Cancel and acknowledgement of an error.
      const action = message.action ?? message.type;
      if (action === 'copy') $('copyZip').focus({ preventScroll: true });
      if (action === 'savePlan' || action === 'previewPlan') $('download').focus({ preventScroll: true });
      if (message.type === 'copy') return previewCopy(message);
      if (message.type === 'savePlan') {
        saveBlob(new Blob([message.json], { type: 'application/json' }), 'treeferry-plan.json');
        return toast(tr('请保留原 ZIP。下次打开它，从「报告与方案」恢复。', 'Keep the original ZIP. Reopen it and use Reports & plans to resume.'));
      }
      if (message.type === 'previewPlan') return previewRestore(message);
      if (message.type === 'error') {
        if (message.action === 'load') pendingSource = undefined;
        return errorBox(message[lang]);
      }
      const old = report?.findings.length;
      const keepPath = message.type === 'settings' && tab === 'paths' && report?.zip
        && options.encoding !== message.encoding;
      const position = keepPath ? pathPosition(paths, $('search').value, selected) : 0;
      if (message.type === 'load') {
        activeSource = pendingSource; pendingSource = undefined;
      }
      report = message.report; paths = message.paths;
      earlierName = message.earlierName; roots = message.roots;
      options = { prefix: report.prefix, encoding: message.encoding };
      $('workspace').hidden = false;
      $('welcome').hidden = true;
      $('search').value = '';
      const showExample = activeSource.encodingDemo && (message.type === 'load' || message.type === 'settings');
      tab = keepPath || showExample ? 'paths' : 'all';
      selected = position;
      page = Math.floor(position / pageSize);
      translate();
      if (keepPath) {
        const row = $('rows').querySelector('[aria-current=true]');
        if (row) $('rows').scrollTop = row.getBoundingClientRect().top - $('rows').getBoundingClientRect().top;
      }
      if (message.type === 'restorePlan') toast(tr('试改已恢复，可继续修改或撤销。原 ZIP 未变。', 'Plan restored. Continue or undo. Original ZIP unchanged.'));
      if (message.type === 'rename') {
        const delta = old - report.findings.length;
        toast(tr('已试改，' + (delta >= 0 ? '减少 ' + delta : '新增 ' + (-delta)) + ' 项问题。原文件未变。',
          'Preview updated. Findings ' + old + ' → ' + report.findings.length + '. No files changed.'));
      }
      $('fileTitle').focus({ preventScroll: true });
      if (mobile() || message.type === 'load') window.scrollTo(0, 0);
    };
  }
  operation = data.type;
  $('busy').querySelector('[data-i="busy"]').textContent = ['savePlan', 'previewPlan'].includes(operation)
    ? tr('正在本机核对 ZIP…', 'Checking ZIP locally…') : label('busy');
  setBusy(true);
  worker.postMessage({ ...data, request: ++requestId });
}
function load(source, name, earlier) {
  const { pending, message } = prepareLoad(source, name, earlier, options);
  pendingSource = pending;
  send(message);
}
function tryComparison() {
  load({ kind: 'sample', text: demoAfter }, 'after.txt', { kind: 'sample', text: demoBefore });
}
function tryEncoding() {
  const file = new Blob([new Uint8Array(encodingBytes)], { type: 'application/zip' });
  load({ kind: 'zip', file, example: true }, 'treeferry-encoding.zip');
}
function tryZipCopy() {
  const file = new Blob([new Uint8Array(copyBytes)], { type: 'application/zip' });
  load({ kind: 'zip', file, example: 'case' }, 'treeferry-notes.zip');
}
function tryDuplicate() {
  const file = new Blob([new Uint8Array(duplicateBytes)], { type: 'application/zip' });
  load({ kind: 'zip', file, example: 'duplicate' }, 'treeferry-duplicate.zip');
}
function chooseFile(file, earlier = false) {
  if (!file) return;
  let kind;
  if (/\.(zip|jar|whl)$/iu.test(file.name)) kind = 'zip';
  else if (/\.(txt|lst|paths|list|nul)$/iu.test(file.name)) kind = 'list';
  else return errorBox(tr('请选择 .zip、.jar、.whl 或 UTF-8 清单（.txt、.paths、.lst、.list、.nul）。文件夹请用“选择文件夹”。',
    'Choose a .zip, .jar, .whl or a UTF-8 list (.txt, .paths, .lst, .list, .nul). Use the folder button for directories.'));
  if (earlier) send({ type: 'baseline', source: { kind, file } });
  else load({ kind, file }, file.name);
}
function renderComparison() {
  const panel = $('comparison');
  panel.replaceChildren();
  const info = report.comparison;
  panel.hidden = !info;
  if (!info) return;
  const row = el('div', undefined, 'compareRow');
  const heading = el('div');
  heading.append(el('strong', tr('只看新增问题', 'New findings only')),
    el('span', tr('上版 ', 'Earlier file ')), el('code', displayPath(earlierName || 'before.txt')),
    el('span', tr(' · 已忽略 ' + info.ignored + ' 项原有问题',
      ' · ' + info.ignored + (info.ignored === 1 ? ' existing finding omitted' : ' existing findings omitted'))));
  row.append(heading, button(tr('退出对比', 'End comparison'), () => send({ type: 'baseline', source: null }), 'quiet'));
  panel.append(row);
  if (roots) {
    const labelNode = el('label');
    const check = el('input');
    check.type = 'checkbox';
    check.checked = Boolean(info.alignedRoots);
    check.onchange = () => send({ type: 'align', enabled: check.checked });
    labelNode.append(check, el('span', tr('对齐顶层目录', 'Match enclosing folders')),
      el('code', displayPath(roots.before) + ' → ' + displayPath(roots.after)));
    panel.append(labelNode);
  }
  const note = zipNote(info.baseZip, lang);
  if (note) panel.append(el('p', tr('旧版 ZIP · ', 'Earlier ZIP · ') + note));
}

function render() {
  const source = activeSource;
  const name = source.name || (source.kind === 'sample' ? tr('示例清单', 'Example list') : tr('粘贴的路径', 'Pasted paths'));
  $('fileTitle').textContent = displayPath(name);
  $('fileTitle').title = displayPath(name);
  const canCopy = canPlan();
  $('download').querySelector('span').textContent = label(canCopy ? 'reportsPlans' : 'download');
  $('copyZip').hidden = !canCopy;
  $('copyZip').parentElement.classList.toggle('zipActions', canCopy);
  $('download').classList.toggle('primary', !canCopy);
  $('download').classList.toggle('outline', canCopy);
  const { entries, errors, warnings, longest, prefixBudget } = report.summary;
  $('summary').replaceChildren();
  const delta = report.comparison ? tr('项新增', 'new ') : tr('项', '');
  for (const [value, title, css] of [[entries, tr('条路径', entries === 1 ? 'entry' : 'entries'), ''], [errors, delta + tr('错误', errors === 1 ? 'error' : 'errors'), 'error'],
    [warnings, delta + tr('提醒', warnings === 1 ? 'warning' : 'warnings'), 'warning']]) {
    const metric = el('div', undefined, 'metric ' + (value ? css : ''));
    metric.append(el('b', pretty(value)), el('span', title));
    $('summary').append(metric);
  }
  const notice = source.kind === 'folder'
    ? tr('只检查浏览器列出的文件。已解压的目录可能丢失冲突文件，建议也检查原 ZIP。', 'Your file system may have merged files already. Check the original ZIP when available.')
    : zipNote(report.zip, lang);
  $('notices').textContent = notice;
  $('notices').hidden = !notice;
  if (source.encodingDemo && !report.plan?.length && !report.comparison) {
    const decoded = options.encoding === 'gb18030';
    const tip = decoded
      ? tr('第一行读作「中文.txt」。第二行标记了 UTF-8，仍是「目录.txt」。', 'The first name now reads 中文.txt. The second, 目录.txt, is marked UTF-8 and stays the same.')
      : tr('第一行使用旧中文编码。试试 GB18030，观察两行文件名的变化。', 'The first name uses a legacy Chinese encoding. Try GB18030 and compare both names.');
    const action = decoded ? tr('切回自动识别', 'Restore Auto') : tr('试读 GB18030', 'Try GB18030');
    $('notices').replaceChildren(el('span', tip), button(action, () => {
      send({ type: 'settings', prefix: options.prefix, encoding: decoded ? 'auto' : 'gb18030' });
    }, 'quiet'));
  }
  if (source.copyDemo && !report.comparison) {
    $('notices').hidden = false;
    $('notices').textContent = report.findings.length
      ? tr('两份文档内容不同。先用建议名称「试改并复查」，再另存 ZIP。', 'Two documents, different contents. Preview the suggested rename, then save a ZIP copy.')
      : tr('两个名称已区分。点「另存 ZIP」下载副本，解压后可看到两份不同的文档。', 'The names are now distinct. Save a ZIP copy and open both notes to compare them.');
  }
  if (source.duplicateDemo && !report.comparison) {
    $('notices').hidden = false;
    $('notices').textContent = report.findings.length
      ? tr('示例里两份文件都叫「说明.txt」。选中一份，点「试改并复查」。', 'Both entries in this example are named 说明.txt. Choose one and preview the rename.')
      : tr('现在可以另存 ZIP。示例的条目 #1 写着 Demo 1，条目 #2 写着 Demo 2。', 'Save a ZIP copy and compare the two notes. Entry #1 contains Demo 1 and entry #2 contains Demo 2.');
  }
  renderComparison();
  $('history').hidden = !report.plan?.length;
  if (report.plan) $('viewPlan').textContent = tr('查看 ' + report.plan.length + ' 步试改方案', 'View proposal (' + report.plan.length + ')');
  $('rootBudget').textContent = tr('最长相对路径 ' + longest + ' 个 UTF-16 单元 · ' +
    (prefixBudget >= 0 ? '兼容旧工具时，根目录最多可占 ' + prefixBudget + ' 个单元' : '请缩短路径或使用支持长路径的工具'),
    'Longest path ' + longest + ' UTF-16 units · ' + (prefixBudget >= 0 ? 'Legacy root budget ' + prefixBudget : 'Exceeds the legacy limit'));
  renderFilters();
  filterRows();
}
function renderFilters() {
  $('filters').replaceChildren();
  for (const [key, text] of [['all', tr('全部问题', 'Findings')], ['error', tr('错误', 'Errors')],
    ['warning', tr('提醒', 'Warnings')], ['paths', tr('路径', 'Paths')]]) {
    const btn = button(text, () => {
      tab = key; page = selected = 0;
      renderFilters();
      filterRows();
      $('filters').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    }, '');
    btn.setAttribute('aria-pressed', String(tab === key));
    $('filters').append(btn);
  }
}
function filterRows() {
  const term = searchKey($('search').value.trim());
  pathIndices = null;
  if (tab === 'paths') ({ rows: filtered, indices: pathIndices } = pathRows(paths, term));
  else filtered = report.findings.filter(item => (tab === 'all' || item.level === tab) &&
    (!term || searchKey(item.rule + ' ' + describe(item.rule, lang).title + ' ' + platformNames(item)).includes(term) ||
      item.paths.some(p => searchKey(p).includes(term))));
  if (selected >= filtered.length) selected = page = 0;
  renderRows();
  detail();
}

function renderRows() {
  const rows = $('rows');
  rows.replaceChildren();
  const pages = Math.ceil(filtered.length / pageSize);
  const from = page * pageSize;
  if (!filtered.length) {
    const clean = !report.findings.length && tab === 'all' && !$('search').value.trim();
    const placeholder = el('div', undefined, 'empty');
    placeholder.append(el('p', clean ? (report.comparison ? tr('没有新增问题', 'No new findings') :
      tr('没有待处理的问题', 'No open findings')) : tr('没有匹配结果', 'No matches')));
    if (!clean) placeholder.append(button(tr('清除筛选', 'Clear filters'), () => {
      $('search').value = ''; tab = 'all'; selected = page = 0; renderFilters(); filterRows();
    }, 'quiet'));
    rows.append(placeholder);
  }
  for (const [i, item] of filtered.slice(from, from + pageSize).entries()) {
    const index = from + i;
    const plain = typeof item === 'string';
    const btn = button('', () => {
      selected = index;
      for (const row of rows.querySelectorAll('button')) row.setAttribute('aria-current', String(row === btn));
      detail();
      if (mobile()) {
        $('detail').focus({ preventScroll: true });
        $('detail').scrollIntoView({ block: 'start' });
      }
    }, 'row' + (plain ? ' plain' : ''));
    const token = icon(plain ? (item.endsWith('/') ? 'folder' : 'file') : item.level === 'error' ? 'error' : 'alert');
    if (!plain) token.classList.add(item.level);
    const words = el('div');
    if (!plain) words.append(el('strong', describe(item.rule, lang).title));
    const path = plain ? item : item.paths[0];
    const extra = !plain && item.paths.length > 1 ? '  +' + (item.paths.length - 1) : '';
    const short = displayPath(path);
    const code = el('code');
    // The plain row clips on the left. Isolate the actual name so that a
    // leading digit or box-drawing character cannot move the extension.
    const spelling = el('bdi', (short.length > 47 ? '…' + short.slice(-46) : short) + extra);
    spelling.dir = 'ltr';
    code.append(spelling);
    code.title = short;
    words.append(code);
    btn.setAttribute('aria-current', String(index === selected));
    btn.append(token, words);
    if (plain) btn.append(el('span', '#' + ((pathIndices?.[index] ?? index) + 1), 'entryNumber'));
    rows.append(btn);
  }
  $('pager').hidden = pages < 2;
  if (pages > 1) {
    function jump(delta) { page += delta; selected = page * pageSize; renderRows(); detail(); }
    const prev = button(tr('上一页', 'Previous'), () => jump(-1), 'quiet');
    const next = button(tr('下一页', 'Next'), () => jump(1), 'quiet');
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    $('pager').replaceChildren(prev, el('span', (page + 1) + ' / ' + pages), next);
  }
  rows.scrollTop = 0;
}

const filename = path => path.replace(/\/$/u, '').split('/').at(-1);
function pathLine(path, rule, hint) {
  const row = el('div', undefined, 'path');
  const isFolder = path.endsWith('/');
  const body = el('div');
  const code = el('code');
  const name = filename(path);
  const prefix = path.slice(0, path.length - name.length - (isFolder ? 1 : 0));
  code.append(document.createTextNode(displayPath(prefix)));
  if (rule) code.append(el('mark', displayPath(name) + (isFolder ? '/' : '')));
  else code.append(document.createTextNode(displayPath(name) + (isFolder ? '/' : '')));
  body.append(code);
  if (hint) body.append(el('code', hint, 'unicode'));
  row.append(icon(isFolder ? 'folder' : 'file'), body);
  return row;
}

function renameControls(group, rule, hints = [], selectedIndex) {
  const form = el('div', undefined, 'try');
  form.append(el('h3', tr('试改名称', 'Preview a rename')));
  let target = group[0];
  let copies, occurrence;
  const choice = el('div', undefined, 'copyChoice');
  const entryNote = el('p', undefined, 'note');
  entryNote.id = 'entryNote';
  entryNote.setAttribute('aria-live', 'polite');
  const entry = () => copies?.entries[Number(occurrence.value) - 1];
  const input = el('input', undefined, 'field');
  input.type = 'text'; input.id = 'proposal'; input.autocomplete = 'off'; input.spellcheck = false;
  const hint = el('p', tr('没有合适的短名。可手动输入，或换到更短的解压路径。',
    'No shorter suggestion available. Enter a name or try a shorter extraction path.'), 'note');
  function checkInput() {
    action.disabled = !input.value || Boolean(copies && !entry());
    hint.hidden = rule !== 'WIN_LENGTH' || Boolean(input.value);
    if (!copies) return;
    const where = report.zip ? tr(' ZIP 目录', 'ZIP directory') : tr('原清单', 'original list');
    entryNote.textContent = entry()
      ? tr('只改' + where + '中的条目 #' + entry() + '。编号表示位置，不能判断哪份更新。',
        'Only entry #' + entry() + ' in the ' + where + ' changes. Position does not indicate which file is newer.')
      : tr('请输入 1 到 ' + copies.entries.length + ' 之间的整数。', 'Enter a whole number from 1 to ' + copies.entries.length + '.');
  }
  function refresh() {
    copies = repeatedFile(paths, target, selectedIndex);
    choice.hidden = !copies;
    if (copies) {
      const n = copies.entries.length;
      const label = el('label', tr('给哪一份改名？共 ' + n + ' 份', 'Which copy should change? ' + n + ' copies'));
      label.htmlFor = 'occurrence';
      // Bound DOM work for a long pasted list of identical records.
      occurrence = el(n <= 100 ? 'select' : 'input', undefined, 'field');
      occurrence.id = 'occurrence';
      occurrence.setAttribute('aria-describedby', entryNote.id);
      if (n <= 100) {
        for (const [i, number] of copies.entries.entries()) {
          occurrence.add(new Option(tr('第 ' + (i + 1) + ' 份 · 条目 #', 'Copy ' + (i + 1) + ' · Entry #') + number, String(i + 1)));
        }
      } else {
        occurrence.type = 'number';
        occurrence.min = '1'; occurrence.max = String(n); occurrence.step = '1';
      }
      occurrence.value = String(copies.occurrence);
      occurrence.onchange = occurrence.oninput = checkInput;
      choice.replaceChildren(label, occurrence, entryNote);
    }
    input.value = rule || copies ? suggestName(target, rule ?? 'DUPLICATE', paths) : filename(target);
    input.setAttribute('aria-label', tr('新名称', 'New name'));
    checkInput();
  }
  if (group.length > 1) {
    const choose = el('select', undefined, 'field');
    choose.id = 'target';
    for (const [i, path] of group.slice(0, 100).entries()) {
      const label = (i + 1) + '. ' + (hints[i] ? hints[i] + ' · ' : '') + displayPath(path);
      choose.add(new Option(label, String(i)));
    }
    const selectLabel = el('label', tr('选择要改的路径', 'Path to rename'));
    selectLabel.htmlFor = 'target';
    choose.onchange = () => { target = group[Number(choose.value)]; refresh(); };
    form.append(selectLabel, choose);
  }
  const title = el('label', tr('新名称（不含上级路径）', 'New name only'));
  title.htmlFor = 'proposal';
  const controls = el('div', undefined, 'rename');
  const rename = () => {
    checkInput();
    if (!action.disabled) send({ type: 'rename', from: target, name: input.value, entry: entry() });
  };
  const action = button(tr('试改并复查', 'Preview'), rename, 'primary small');
  input.oninput = checkInput;
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && !action.disabled) { event.preventDefault(); rename(); }
  };
  refresh();
  controls.append(input, action);
  form.append(choice, title, controls, hint);
  if (rule !== 'DUPLICATE') form.append(el('p', tr('仅修改当前清单的副本。试改目录会同步更新下级路径。', 'Affects this preview only. Folder changes include descendants.'), 'note'));
  return form;
}

function detail() {
  const panel = $('detail');
  const item = filtered[selected];
  panel.replaceChildren();
  if (!item) {
    const clean = report.findings.length === 0 && tab === 'all' && !$('search').value.trim();
    const center = el('div', undefined, 'empty');
    const solved = report.comparison ? tr('未发现新增问题', 'No new findings') : tr('未发现路径问题', 'No names flagged');
    const note = report.comparison ? tr('对比只显示新增问题。退出对比后可查看原有问题。', 'Existing findings may remain. End comparison to view the full report.')
      : tr('当前清单通过了已启用的规则。检查范围仅限名称，不包含内容或链接目标。', 'The current list passes these rules. File contents and link targets were not checked.');
    center.append(icon(clean ? 'check' : 'search'), el('h2', clean ? solved : tr('没有匹配的问题', 'No matching findings')),
      el('p', clean ? note
        : tr('请换一个关键词，或清除筛选。', 'Try a different search term or filter.')));
    if (clean) center.append(button(tr('查看路径清单', 'View paths'), () => {
      tab = 'paths'; $('search').value = ''; selected = page = 0; renderFilters(); filterRows();
    }, 'outline small'));
    panel.append(center);
    return;
  }
  if (typeof item === 'string') {
    const match = report.findings.find(f => f.rule.startsWith('NORM_') && f.paths.includes(item));
    const other = match?.paths.find(path => path !== item);
    const hint = other && unicodeHints([item, other])[0];
    panel.append(el('h2', tr('路径详情', 'Path details')), pathLine(item, undefined, hint),
      el('p', item.replace(/\/$/u, '').length + tr(' 个 UTF-16 单元', ' UTF-16 units')));
    if (canRenamePath(item) && !(item.endsWith('/') && paths.indexOf(item) !== paths.lastIndexOf(item))) {
      panel.append(renameControls([item], undefined, [], pathIndices?.[selected] ?? selected));
    }
    return;
  }
  const { title, why, fix } = describe(item.rule, lang);
  const top = el('div', undefined, 'topline');
  top.append(el('span', item.level === 'error' ? tr('错误', 'Error') : tr('提醒', 'Warning'), 'tag ' + item.level),
    el('span', platformNames(item)), el('code', item.rule));
  panel.append(top, el('h2', title), el('p', why));
  const list = el('div', undefined, 'pathlist');
  const shown = item.paths.slice(0, 100);
  const hints = item.rule.startsWith('NORM_') ? unicodeHints(shown) : [];
  for (const [i, path] of shown.entries()) list.append(pathLine(path, item.rule, hints[i]));
  panel.append(list);
  if (item.paths.length > 100) panel.append(el('p', tr('显示前 100 条，其余请导出报告查看。', 'First 100 shown. Export to view all.')));
  if (measurement(item, lang)) panel.append(el('p', measurement(item, lang)));
  const separate = item.rule === 'DUPLICATE' && canRenamePath(shown[0]) && !shown[0].endsWith('/');
  const advice = separate ? (canPlan()
    ? tr('先保留原包。逐份改名，通过检查后另存 ZIP，再核对文件内容。', 'Keep the original. Rename each extra copy, save a new ZIP and check the files.')
    : tr('选择一份试改。要另存文件，请在检查器里打开原始 ZIP。', 'Choose one copy to rename. To save the files, open the original ZIP in the checker.')) : fix;
  panel.append(el('p', advice, 'advice'));
  if (item.rule === 'WIN_LENGTH') {
    const path = item.paths[0];
    const choices = [path];
    for (let n = 0; n < path.length - 1; n++) if (path[n] === '/') choices.push(path.slice(0, n + 1));
    choices.sort((a, b) => filename(b).length - filename(a).length);
    panel.append(renameControls(choices, item.rule));
  } else if (item.rule === 'DUPLICATE') {
    if (separate) panel.append(renameControls(shown, item.rule));
  } else if (item.rule !== 'RELATIVE') panel.append(renameControls(shown, item.rule, hints));
}

$('help').onclick = help;
$('language').onclick = () => { lang = tr('en', 'zh'); translate(); };
$('close').onclick = closeModal;
$('modal').oncancel = abandonPreview;
$('initialSettings').onclick = $('resultSettings').onclick = chooseSettings;
$('browse').onclick = () => $('filePicker').click();
$('folder').onclick = () => $('folderPicker').click();
$('folder').hidden = !('webkitdirectory' in $('folderPicker'));
$('filePicker').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  chooseFile(file);
};
$('folderPicker').onchange = event => {
  const files = event.target.files;
  const name = files[0]?.webkitRelativePath.split('/')[0];
  const names = [];
  for (const file of files) {
    const parts = file.webkitRelativePath.split('/').slice(1);
    if (!parts.length || parts.includes('.git')) continue;
    names.push(parts.join('/'));
    if (names.length > LIMITS.entries) break;
  }
  event.target.value = '';
  if (name) load({ kind: 'folder', paths: names }, name);
};
$('paste').onclick = paste;
$('sample').onclick = () => load({ kind: 'sample', text: exampleList });
$('compareSample').onclick = tryComparison;
$('encodingSample').onclick = tryEncoding;
$('renameSample').onclick = tryZipCopy;
$('duplicateSample').onclick = tryDuplicate;
$('compare').onclick = () => $('earlierPicker').click();
$('earlierPicker').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  chooseFile(file, true);
};
$('back').onclick = () => confirmPlan(home);
$('undo').onclick = () => send({ type: 'undo' });
$('reset').onclick = () => confirmPlan(() => send({ type: 'reset' }));
$('viewPlan').onclick = showPlan;
$('download').onclick = exportChoices;
$('planPicker').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  closeModal();
  send({ type: 'previewPlan', file });
};
$('copyZip').onclick = () => send({ type: 'copy' });
$('cancel').onclick = () => {
  if (!['previewPlan','savePlan','copy'].includes(operation)) return home();
  // Ignore the result of the outstanding, read-only operation. Keep edits,
  // selection and comparison while the worker finishes the current read.
  const opener = operation === 'copy' ? 'copyZip' : 'download';
  requestId++;
  operation = undefined;
  worker.postMessage({ type: 'discardPlan' });
  setBusy(false);
  $(opener).focus({ preventScroll: true });
  toast(tr('已取消，保留当前检查和试改。', 'Cancelled. Your scan and edits are unchanged.'));
};
$('search').oninput = () => { selected = page = 0; filterRows(); };
for (const event of ['dragover', 'drop']) {
  window.addEventListener(event, e => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
}
$('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('dragging'); };
$('drop').ondragleave = e => { if (!$('drop').contains(e.relatedTarget)) $('drop').classList.remove('dragging'); };
$('drop').ondrop = e => {
  e.preventDefault();
  $('drop').classList.remove('dragging');
  if (e.dataTransfer.files.length !== 1 || e.dataTransfer.items[0]?.webkitGetAsEntry?.()?.isDirectory) {
    return errorBox(tr('请拖入一个文件。检查目录请用“选择文件夹”。', 'Drop one file, or use Choose folder for directories.'));
  }
  chooseFile(e.dataTransfer.files[0]);
};
function openExample(key) {
  if (key === 'demo') tryComparison();
  else if (key === 'encoding') tryEncoding();
  else if (key === 'case') tryZipCopy();
  else if (key === 'duplicate') tryDuplicate();
  else if (key) load({ kind: 'sample', text: lessons[key] });
}
translate();
openExample(route?.key);

// Pasting a second link in the same tab changes only its fragment. An example
// may replace another example, never a person's inputs or unsaved proposals.
if (location.protocol !== 'file:') window.addEventListener('hashchange', event => {
  const hash = location.hash;
  const next = exampleRoute(hash, lessons);
  if (!next) return;
  const ownInput = activeSource && !activeSource.previousOptions;
  if (ownInput || earlierName || report?.plan?.length || $('modal').open || $('help').disabled) {
    const old = new URL(event.oldURL).hash;
    history.replaceState(null, '', exampleRoute(old, lessons) ? old : '#' + lang);
    toast(tr('已保留当前内容。请在新标签页打开示例。', 'Your work is still here. Open the example in a new tab.'));
    return;
  }
  lang = next.lang;
  home();
  history.replaceState(null, '', hash);
  openExample(next.key);
});
