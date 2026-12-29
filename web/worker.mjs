import { audit, compare, parseList, rehearse, wrapperPair } from '../src/audit.mjs';
import { LIMITS, problem, VERSION } from '../src/rules.mjs';
import { readZip } from '../src/zip.mjs';
import { copyZip, COPY_LIMITS, replayProposal } from '../src/copy.mjs';
import { bindProposal, readProposal } from '../src/proposal.mjs';

let initialPaths = [], currentPaths = [], plan = [], zipInfo;
let zipBlob, activeEncoding, activePrefix, baseline, aligned = false;
const maxHistory = COPY_LIMITS.steps;
let pendingPlan, previewId = 0;

async function loadSource(source, encoding) {
  if (source.kind === 'zip') {
    const { paths, info } = await readZip(source.file, { encoding });
    return { paths, info, file: source.file };
  }
  if (source.kind === 'list') {
    if (source.file.size > LIMITS.listBytes) throw problem('List exceeds 32 MiB.', '清单超过 32 MiB。');
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await source.file.arrayBuffer());
      return { paths: parseList(text) };
    } catch (error) {
      if (error.zh) throw error;
      throw problem('Choose a UTF-8 list or a file ending in .zip.', '请选择 UTF-8 编码的路径清单或扩展名为 .zip 的文件。');
    }
  }
  if (source.kind === 'folder') return { paths: source.paths };
  return { paths: parseList(source.text) };
}

async function readEarlier(source, encoding) {
  const input = await loadSource(source, encoding);
  if (!input.paths.length) throw problem('Choose a non-empty earlier version.', '旧版清单为空，请重新选择。');
  return { ...input, name: source.file?.name };
}

async function respond(data) {
  const post = result => self.postMessage({ ...result, request: data.request });
  const candidate = pendingPlan;
  pendingPlan = undefined;
  if (data.type === 'discardPlan') {
    post({ type: 'discardPlan' });
    return;
  }
  if (data.type === 'savePlan' || data.type === 'previewPlan') {
    if (!zipBlob || (zipBlob.name && !/\.zip$/iu.test(zipBlob.name))) throw problem(
      'Open the original .zip first.', '请先打开原始 .zip 文件。');
    if (zipBlob.size > COPY_LIMITS.archive) throw problem(
      'Restorable plans support ZIPs up to 128 MiB. You can still export a report.',
      '可恢复方案支持不超过 128 MiB 的 ZIP。更大的压缩包仍可导出报告。');
    if (data.type === 'savePlan') {
      if (!plan.length) throw problem('Preview a rename before saving a plan.', '请先试改至少一个名称，再保存方案。');
      const json = await bindProposal({ tool: 'TreeFerry', version: VERSION, prefix: activePrefix,
        summary: { entries: initialPaths.length }, zip: zipInfo, plan }, zipBlob, activeEncoding);
      post({ type: 'savePlan', json });
      return;
    }
    const spec = await readProposal(data.file, zipBlob, { allowLegacy: true });
    const input = await loadSource({ kind: 'zip', file: zipBlob }, spec.encoding);
    if (spec.encoding !== activeEncoding) audit(input.paths, { prefix: spec.prefix });
    const paths = replayProposal(input, spec);
    const checked = audit(paths, { prefix: spec.prefix });
    pendingPlan = { token: ++previewId, input, paths, spec };
    post({ type: 'previewPlan', token: pendingPlan.token, plan: spec.plan, summary: checked.summary,
      prefix: spec.prefix, encoding: spec.encoding, legacy: spec.legacy });
    return;
  }
  if (data.type === 'copy') {
    if (!zipBlob || (zipBlob.name && !/\.zip$/iu.test(zipBlob.name))) {
      throw problem('Open an ordinary .zip file to save a copy.', '请先打开普通 .zip 文件再另存。');
    }
    // Only the active scan and its rehearsed changes may enter a copy. In
    // particular, comparison and search must not drop any hidden entries.
    const copy = await copyZip(zipBlob, {
      encoding: activeEncoding, prefix: activePrefix, plan,
      expectedSource: initialPaths, expectedPaths: currentPaths
    });
    const preview = [];
    // Keep each separated group together, including a copy kept under its
    // original name. A changed path alone cannot identify that member.
    const groups = new Map();
    for (const step of plan) if (step.entry !== undefined) groups.set(initialPaths[step.entry - 1], []);
    const other = [];
    for (const [i, before] of initialPaths.entries()) {
      const after = currentPaths[i];
      if (groups.has(before)) groups.get(before).push({ entry: i + 1, before, after });
      else if (before !== after && other.length < 3) other.push({ before, after });
    }
    for (const group of groups.values()) preview.push(...group);
    preview.push(...other);
    if (!preview.length) {
      const names = currentPaths.filter(path => /[^\x00-\x7f]/u.test(path));
      for (const after of (names.length ? names : currentPaths).slice(0, 3)) preview.push({ after });
    }
    post({ type: 'copy', ...copy, preview });
    return;
  }
  let next = currentPaths, nextPlan = plan, loaded;
  let earlier = baseline, align = aligned;
  let prefix = data.prefix ?? activePrefix;
  let encoding = data.encoding ?? activeEncoding;
  if (data.type === 'restorePlan') {
    if (!candidate || data.token !== candidate.token ||
        (candidate.spec.legacy && data.reviewedLegacy !== true)) throw problem(
      'Review the plan on this ZIP before restoring it.', '请先对照当前 ZIP 预览并核对方案。');
    loaded = candidate.input;
    next = candidate.paths;
    nextPlan = candidate.spec.plan;
    prefix = candidate.spec.prefix;
    encoding = candidate.spec.encoding;
    earlier = undefined;
    align = false;
  } else if (data.type === 'load') {
    loaded = await loadSource(data.source, encoding);
    next = loaded.paths;
    nextPlan = [];
    if (!next.length) throw problem('No entries found. Choose a non-empty source.', '没有可检查的路径，请换一份文件或清单。');
    earlier = data.earlier ? await readEarlier(data.earlier, encoding) : undefined;
    align = Boolean(data.align);
  } else if (data.type === 'baseline') {
    earlier = data.source ? await readEarlier(data.source, encoding) : undefined;
    align = false;
  } else if (data.type === 'align') {
    align = Boolean(data.enabled);
  } else if (data.type === 'rename') {
    if (plan.length >= maxHistory) throw problem('Export this plan before starting another batch (60 steps).', '已试改 60 步，请先导出方案，再开始下一批。');
    if (data.entry === undefined && !data.from.endsWith('/') && next.indexOf(data.from) !== next.lastIndexOf(data.from)) {
      throw problem('Choose a specific file to rename.', '请选择要改名的那一份文件。');
    }
    const result = rehearse(next, data.from, data.name, data.entry);
    next = result.paths;
    nextPlan = [...plan, result.step];
  } else if (data.type === 'undo' || data.type === 'reset') {
    nextPlan = data.type === 'undo' ? plan.slice(0, -1) : [];
    next = initialPaths;
    for (const step of nextPlan) {
      next = next.map((path, i) => {
        if (step.entry !== undefined) return step.entry === i + 1 ? step.to : path;
        const match = step.from.endsWith('/') ? path.startsWith(step.from) : path === step.from;
        return match ? step.to + path.slice(step.from.length) : path;
      });
    }
  } else if (data.type === 'settings' && encoding !== activeEncoding) {
    if (zipBlob) {
      if (plan.length) throw problem('Reset the rename plan before changing the ZIP encoding.', '请先撤销试改，再更换 ZIP 编码。');
      loaded = await loadSource({ kind: 'zip', file: zipBlob }, encoding);
      next = loaded.paths;
    }
    if (earlier?.file) earlier = await readEarlier({ kind: 'zip', file: earlier.file }, encoding);
  }
  // Commit both snapshots together, only after every read and audit has succeeded.
  let report = audit(next, { prefix });
  let roots = null;
  if (earlier) {
    if (earlier.report?.prefix !== prefix) {
      const base = audit(earlier.paths, { prefix });
      if (earlier.info) base.zip = earlier.info;
      earlier = { ...earlier, report: base };
    }
    roots = wrapperPair(next, earlier.paths);
    report = compare(report, earlier.report, align ? roots : null);
  }
  if (loaded) {
    initialPaths = loaded.paths;
    zipInfo = loaded.info;
    zipBlob = loaded.file;
  }
  currentPaths = next;
  plan = nextPlan;
  baseline = earlier;
  aligned = Boolean(align && roots);
  activeEncoding = encoding;
  activePrefix = prefix;
  if (zipInfo) report.zip = zipInfo;
  if (plan.length) report.plan = plan;
  post({ type: data.type, report, paths: next, encoding, roots, earlierName: earlier?.name });
}

// A cancelled file read may finish after a new choice. Preserve message order
// so an old preview can never be applied to a subsequent scan.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(() => respond(data)).catch(error => {
    self.postMessage({ type: 'error', action: data.type, request: data.request, en: error.message,
      zh: error.zh || '读取失败，请确认文件仍可访问，并检查文件格式。' });
  });
  return queue;
};
