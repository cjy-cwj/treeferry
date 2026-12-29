import { audit, rehearse } from './audit.mjs';
import { describe, problem } from './rules.mjs';
import { extraName, zipIndex } from './zip.mjs';

// A deliberate subset of APPNOTE 4.3.7–4.3.16. This writes a different
// archive. It never extracts, interprets or recompresses the payloads.
export const COPY_LIMITS = Object.freeze({
  archive: 128 * 1024 * 1024, expanded: 512 * 1024 * 1024, entries: 5000, steps: 60
});
const copyView = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
const requireCopy = ok => {
  if (!ok) throw problem('ZIP headers, lengths or offsets disagree. No copy was made.',
    'ZIP 文件头、长度或位置不一致，未生成副本。');
};
const unsupportedCopy = () => problem(
  'Copy supports ordinary single-disk ZIP32 files with stored or Deflate entries. Encrypted, linked or special entries are not supported.',
  '仅支持普通单卷 ZIP32，文件须为存储或 Deflate 格式。加密、链接和特殊条目不能另存。');
const copyTooLarge = () => problem(
  'Copies support up to 128 MiB per ZIP, 5,000 entries and 512 MiB of declared contents.',
  '另存支持 128 MiB 以内、最多 5,000 条路径、标称解压大小不超过 512 MiB 的 ZIP。');
const staleProposal = () => problem('This proposal no longer matches the ZIP. Check the file and encoding again.',
  '方案与当前 ZIP 不匹配，请核对原包和读取编码。');
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const sameNames = (a, b) => a.length === b.length && a.every((path, i) => path === b[i]);

// These fields describe timestamps, Unix IDs, or optional Unicode names and
// comments. Rebuild the names and omit the extras. Unknown semantics fail closed.
const copyExtras = new Set([0x000a, 0x5455, 0x5855, 0x7855, 0x7875, 0x7075, 0x6375]);
function checkExtras(raw, bytes, name) {
  const view = copyView(bytes);
  for (let pos = 0; pos < bytes.length;) {
    requireCopy(pos + 4 <= bytes.length);
    const tag = view.getUint16(pos, true), size = view.getUint16(pos + 2, true);
    pos += size + 4;
    requireCopy(pos <= bytes.length);
    if (!copyExtras.has(tag)) {
      if (tag === 1 || tag === 0x9901) throw unsupportedCopy();
      throw problem('An unsupported ZIP extra field prevents copying. Export a report instead.',
        '这个 ZIP 含暂不支持的扩展字段。可改用导出报告。');
    }
  }
  const override = extraName(raw, bytes);
  if (override !== undefined) requireCopy(override === name || override + '/' === name);
}

function proposalNames(source, plan) {
  if (!Array.isArray(plan) || plan.length > COPY_LIMITS.steps) throw staleProposal();
  let paths = source;
  for (const step of plan) {
    if (!step || typeof step.from !== 'string' || typeof step.to !== 'string' ||
        !step.from || !step.to || step.from.length > 4096 || step.to.length > 4096) throw staleProposal();
    const last = step.to.replace(/\/$/u, '').split('/').at(-1);
    const next = rehearse(paths, step.from, last, step.entry);
    if (next.step.to !== step.to || step.affected !== next.step.affected) throw staleProposal();
    paths = next.paths;
  }
  return paths;
}

function copyRecords(index, paths) {
  const { data } = index;
  const directory = copyView(data), encode = new TextEncoder();
  let pos = 0, expanded = 0;
  return paths.map((path, i) => {
    const head = data.subarray(pos, pos + 46);
    const view = copyView(head);
    const madeBy = head[5], flags = view.getUint16(8, true), method = view.getUint16(10, true);
    const compressed = view.getUint32(20, true), size = view.getUint32(24, true);
    const attributes = view.getUint32(38, true), mode = attributes >>> 16;
    const start = view.getUint32(42, true), crc = view.getUint32(16, true);
    const isDir = path.endsWith('/');
    const len = view.getUint16(28, true), ext = view.getUint16(30, true);
    const raw = data.subarray(pos + 46, pos + 46 + len);
    const extra = data.subarray(pos + 46 + len, pos + 46 + len + ext);
    pos += 46 + len + ext + directory.getUint16(pos + 32, true);
    if (![0, 3, 10, 19].includes(madeBy) || view.getUint16(6, true) > 20 ||
        ![0, 8].includes(method) || (flags & ~(method === 8 ? 0x080e : 0x0808)) ||
        [compressed, size, start].includes(0xffffffff) || (attributes & 0x408) ||
        ![0, 0x4000, 0x8000].includes(mode & 0xf000)) throw unsupportedCopy();
    requireCopy(isDir === index.paths[i].endsWith('/'));
    requireCopy(!isDir || (!size && !crc && (mode & 0xf000) !== 0x8000));
    requireCopy(isDir || (mode & 0xf000) !== 0x4000);
    requireCopy(method === 0 ? size === compressed : compressed >= 2);
    requireCopy(size !== 0 || crc === 0);
    if ((expanded += size) > COPY_LIMITS.expanded) throw copyTooLarge();
    checkExtras(raw, extra, index.paths[i]);
    const name = encode.encode(path);
    requireCopy(name.length > 0 && name.length <= 65535);
    return { i, start, flags, compressed, size, crc, head, raw, name, isDir, mode, madeBy };
  });
}

// Read small adjacent headers together. Payloads remain Blob slices, so the
// worker need not materialize large compressed members as JavaScript arrays.
function headerReader(blob) {
  let begin = -1, cache = new Uint8Array();
  return async (pos, length, limit) => {
    requireCopy(pos >= 0 && length >= 0 && pos + length <= limit && limit <= blob.size);
    if (pos < begin || pos + length > begin + cache.length) {
      begin = pos;
      const end = Math.min(blob.size, pos + Math.max(length, 65536));
      cache = new Uint8Array(await blob.slice(pos, end).arrayBuffer());
      requireCopy(cache.length === end - pos);
    }
    return cache.subarray(pos - begin, pos - begin + length);
  };
}

function matchesSizes(view, offset, record, placeholder) {
  const fields = [record.crc, record.compressed, record.size];
  return fields.every((value, i) => {
    const actual = view.getUint32(offset + 4 * i, true);
    return actual === value || (placeholder && !actual);
  });
}

async function checkLocal(record, limit, read, sourceName) {
  const { start, raw, flags, compressed, head } = record;
  const header = await read(start, 30, limit);
  const view = copyView(header);
  const len = view.getUint16(26, true), ext = view.getUint16(28, true);
  const descriptor = Boolean(flags & 8);
  requireCopy(view.getUint32(0, true) === 0x04034b50 && len === raw.length);
  // Source flags, version needed, compression and timestamps must agree.
  requireCopy(sameBytes(header.subarray(4, 14), head.subarray(6, 16)));
  requireCopy(matchesSizes(view, 14, record, descriptor));
  const data = await read(start + 30, len + ext, limit);
  requireCopy(sameBytes(raw, data.subarray(0, len)));
  checkExtras(raw, data.subarray(len), sourceName);
  const payload = start + 30 + len + ext, after = payload + compressed;
  if (descriptor) {
    const n = limit - after;
    requireCopy(n === 12 || n === 16);
    const tail = copyView(await read(after, n, limit));
    requireCopy(n === 12 || tail.getUint32(0, true) === 0x08074b50);
    requireCopy(matchesSizes(tail, n - 12, record, false));
  } else requireCopy(limit === after);
  return payload;
}

function headersFor(record, offset) {
  const { name, flags, isDir, mode, madeBy } = record;
  const central = record.head.slice();
  const cv = copyView(central);
  // Write explicit lengths in the local header instead of a data descriptor.
  cv.setUint16(8, (flags & 6) | 0x0800, true);
  cv.setUint16(28, name.length, true);
  central.fill(0, 30, 38);
  // Keep the DOS read-only, hidden, system and archive bits. Derive the
  // directory bit from the validated name, never from an untrusted type bit.
  const dos = (cv.getUint32(38, true) & 0x27) | (isDir ? 0x10 : 0);
  const unix = (isDir ? 0x4000 : 0x8000) | (mode & 0o777);
  const preserveMode = (madeBy === 3 || madeBy === 19) && mode !== 0;
  cv.setUint32(38, dos | (preserveMode ? unix << 16 : 0), true);
  cv.setUint32(42, offset, true);
  const local = new Uint8Array(30);
  copyView(local).setUint32(0, 0x04034b50, true);
  local.set(central.subarray(6, 30), 4);
  return { local, central };
}

function endOfCopy(count, directoryLength, offset) {
  const bytes = new Uint8Array(22);
  const view = copyView(bytes);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, directoryLength, true);
  view.setUint32(16, offset, true);
  return bytes;
}

export function replayProposal(index, { plan, expectedCount, expectedEncodings }) {
  if (expectedCount !== undefined && expectedCount !== index.paths.length) throw staleProposal();
  if (expectedEncodings && !sameNames(index.info.legacyEncodings, expectedEncodings)) throw staleProposal();
  return proposalNames(index.paths, plan);
}

export async function copyZip(blob, {
  encoding = 'auto', prefix = 32, plan = [], expectedSource, expectedPaths, expectedCount, expectedEncodings
} = {}) {
  if (blob.size > COPY_LIMITS.archive) throw copyTooLarge();
  const index = await zipIndex(blob, { encoding });
  if (!index.classic || !index.paths.length || index.info.links) throw unsupportedCopy();
  if (index.paths.length > COPY_LIMITS.entries) throw copyTooLarge();
  if (expectedSource && !sameNames(index.paths, expectedSource)) throw staleProposal();
  const paths = replayProposal(index, { plan, expectedCount, expectedEncodings });
  if (expectedPaths && !sameNames(paths, expectedPaths)) throw staleProposal();
  // Recheck every entry, including earlier findings hidden by comparison mode.
  const check = audit(paths, { prefix });
  if (check.findings.length) {
    const code = check.findings[0].rule;
    throw problem('Resolve all findings before copying. Start with “' + describe(code).title +
      '” (' + code + '). End comparison to see earlier issues.',
      '当前 ZIP 还有 ' + check.findings.length + ' 项问题。请先处理「' + describe(code, 'zh').title +
      '」（' + code + '）。如果正在对比，退出对比后可以看到原有问题。');
  }
  if (paths.some(path => /[\x7f-\x9f\u061c\u202a-\u202e\u2066-\u2069\ufeff]/u.test(path))) {
    throw problem('Remove invisible direction or control marks from names before copying.',
      '文件名里仍有不可见的方向或控制字符，请先试改。');
  }
  const records = copyRecords(index, paths);
  const sorted = records.slice().sort((a, b) => a.start - b.start);
  requireCopy(sorted[0].start === 0);
  const read = headerReader(blob);
  const body = [], directory = new Array(records.length);
  let offset = 0, length = 0, renamed = 0;
  for (const [i, rec] of sorted.entries()) {
    const limit = sorted[i + 1]?.start ?? index.start;
    const pos = await checkLocal(rec, limit, read, index.paths[rec.i]);
    const { local, central } = headersFor(rec, offset);
    body.push(local, rec.name, blob.slice(pos, pos + rec.compressed));
    directory[rec.i] = [central, rec.name];
    offset += local.length + rec.name.length + rec.compressed;
    length += central.length + rec.name.length;
    if (paths[rec.i] !== index.paths[rec.i]) renamed++;
  }
  if (offset + length + 22 > COPY_LIMITS.archive) throw problem(
    'The UTF-8 copy would exceed 128 MiB. Try shorter names or split the source ZIP.',
    '改名或转换为 UTF-8 后，副本将超过 128 MiB。请缩短文件名或拆分原包。');
  const end = endOfCopy(records.length, length, offset);
  const result = new Blob([...body, ...directory.flat(), end], { type: 'application/zip' });
  requireCopy(result.size === offset + length + end.length);
  const checked = await zipIndex(result, { encoding: 'utf8' });
  requireCopy(sameNames(checked.paths, paths) && !checked.info.links && !checked.info.legacyEncodings.length);
  return { blob: result, renamed, entries: paths.length };
}
