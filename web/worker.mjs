import { audit, compare, parseList, rehearse, wrapperPair } from '../src/audit.mjs';
import { LIMITS, problem } from '../src/rules.mjs';
import { readZip } from '../src/zip.mjs';
import { copyZip } from '../src/copy.mjs';

let initialPaths = [], currentPaths = [], plan = [], zipInfo;
let zipBlob, activeEncoding, activePrefix, baseline, aligned = false;
const maxHistory = 60;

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
    for (let i = 0; i < currentPaths.length && preview.length < 3; i++) {
      if (initialPaths[i] !== currentPaths[i]) preview.push({ before: initialPaths[i], after: currentPaths[i] });
    }
    if (!preview.length) {
      const names = currentPaths.filter(path => /[^\x00-\x7f]/u.test(path));
      for (const after of (names.length ? names : currentPaths).slice(0, 3)) preview.push({ after });
    }
    self.postMessage({ type: 'copy', ...copy, preview });
    return;
  }
  let next = currentPaths, nextPlan = plan, loaded;
  let earlier = baseline, align = aligned;
  const prefix = data.prefix ?? activePrefix;
  const encoding = data.encoding ?? activeEncoding;
  if (data.type === 'load') {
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
    const result = rehearse(next, data.from, data.name);
    next = result.paths;
    nextPlan = [...plan, result.step];
  } else if (data.type === 'undo' || data.type === 'reset') {
    nextPlan = data.type === 'undo' ? plan.slice(0, -1) : [];
    next = initialPaths;
    for (const step of nextPlan) {
      next = next.map(path => (step.from.endsWith('/') ? path.startsWith(step.from) : path === step.from)
        ? step.to + path.slice(step.from.length) : path);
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
    initialPaths = next;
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
  self.postMessage({ type: data.type, report, paths: next, encoding, roots, earlierName: earlier?.name });
}

self.onmessage = event => respond(event.data).catch(error => {
  self.postMessage({ type: 'error', action: event.data.type, en: error.message,
    zh: error.zh || '读取失败，请确认文件仍可访问，并检查文件格式。' });
});
