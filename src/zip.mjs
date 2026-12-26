import { LIMITS, problem } from './rules.mjs';

// A Blob or a range reader is enough. Never decompress an entry or follow a link.
// Field offsets match PKWARE APPNOTE sections 4.3.12–4.3.16 and 4.6.9.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const high437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒ' +
  'áíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
const invalid = () => problem('Invalid or unsupported ZIP directory. Use an ordinary single-volume ZIP.',
  'ZIP 目录损坏或格式不支持，请使用普通的单卷 ZIP 文件。');
const encodingError = () => problem('Cannot decode a ZIP name. Check its encoding or export a UTF-8 ZIP.',
  '无法读取 ZIP 中的名称，请检查编码设置，或重新导出为 UTF-8 压缩包。');
const dataView = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
function safe64(view, pos) {
  const n = view.getBigUint64(pos, true);
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid();
  return Number(n);
}
async function range(blob, pos, length) {
  if (!Number.isSafeInteger(pos) || pos < 0 || length < 0 || length > blob.size - pos) throw invalid();
  const bytes = new Uint8Array(await blob.slice(pos, pos + length).arrayBuffer());
  if (bytes.length !== length) throw invalid();
  return bytes;
}

async function directoryInfo(blob) {
  if (!Number.isSafeInteger(blob.size) || blob.size < 22) throw invalid();
  const size = Math.min(blob.size, 65535 + 22);
  const tail = dataView(await range(blob, blob.size - size, size));
  let offset = -1;
  for (let n = size - 22; n >= 0; n--) {
    if (tail.getUint32(n, true) === 0x06054b50 && n + 22 + tail.getUint16(n + 20, true) === size) {
      if (offset !== -1) throw invalid(); // ambiguous end record inside a comment
      offset = n;
    }
  }
  if (offset < 0 || tail.getUint32(offset + 4, true) !== 0) throw invalid();
  let eocd = blob.size - size + offset;
  let count = tail.getUint16(offset + 10, true);
  let bytes = tail.getUint32(offset + 12, true);
  let start = tail.getUint32(offset + 16, true);
  if (tail.getUint16(offset + 8, true) !== count) throw invalid();
  const locator = eocd >= 20 ? dataView(await range(blob, eocd - 20, 20)) : null;
  if (locator?.getUint32(0, true) === 0x07064b50) {
    if (locator.getUint32(4, true) !== 0 || locator.getUint32(16, true) !== 1) throw invalid();
    const end64 = safe64(locator, 8);
    const record = dataView(await range(blob, end64, 56));
    if (record.getUint32(0, true) !== 0x06064b50 || safe64(record, 4) < 44 ||
        end64 + 12 + safe64(record, 4) !== eocd - 20 || record.getUint32(16, true) !== 0 ||
        record.getUint32(20, true) !== 0 || safe64(record, 24) !== safe64(record, 32)) throw invalid();
    count = safe64(record, 32);
    bytes = safe64(record, 40);
    start = safe64(record, 48);
    eocd = end64;
  }
  if (bytes > LIMITS.directoryBytes || count > LIMITS.entries) {
    throw problem('ZIP directory exceeds 32 MiB or 100,000 entries.', 'ZIP 目录超过 32 MiB 或 100,000 条路径。');
  }
  if (start + bytes !== eocd || count * 46 > bytes || (count === 0 && start !== 0)) throw invalid();
  return { start, bytes, count, classic: eocd === blob.size - size + offset };
}

function nameChecksum(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function extraName(raw, extra) {
  const view = dataView(extra);
  let name;
  for (let n = 0; n < extra.length;) {
    if (n + 4 > extra.length) throw invalid();
    const tag = view.getUint16(n, true);
    const length = view.getUint16(n + 2, true);
    n += 4;
    if (n + length > extra.length) throw invalid();
    if (tag === 0x7075 && length > 5 && extra[n] === 1 && view.getUint32(n + 1, true) === nameChecksum(raw)) {
      if (name !== undefined) throw invalid();
      try { name = utf8.decode(extra.subarray(n + 5, n + length)); }
      catch { throw encodingError(); }
    }
    n += length;
  }
  return name;
}

function decodeName(raw, extra, flags, encoding, used) {
  if (flags & 0x0800) {
    try { return utf8.decode(raw); } catch { throw encodingError(); }
  }
  const unicode = extraName(raw, extra);
  if (unicode !== undefined) return unicode;
  if (raw.every(byte => byte < 128)) return utf8.decode(raw);
  if (encoding === 'auto' || encoding === 'utf8') {
    try {
      const name = utf8.decode(raw);
      used.add('utf8');
      return name;
    } catch {
      if (encoding === 'utf8') throw encodingError();
    }
  }
  if (encoding === 'gb18030') {
    used.add('gb18030');
    try { return new TextDecoder('gb18030', { fatal: true }).decode(raw); } catch { throw encodingError(); }
  }
  used.add('cp437');
  let name = '';
  for (const byte of raw) name += byte < 128 ? String.fromCharCode(byte) : high437[byte - 128];
  return name;
}

// The copier needs the original record order and raw names to cross-check
// local headers. Ordinary scans return only the public names and notes.
export async function zipIndex(blob, { encoding = 'auto' } = {}) {
  if (!['auto', 'utf8', 'cp437', 'gb18030'].includes(encoding)) throw problem('Unknown ZIP encoding.', '未知 ZIP 编码。');
  const { start, bytes, count, classic } = await directoryInfo(blob);
  const data = await range(blob, start, bytes);
  const view = dataView(data);
  const paths = [], used = new Set();
  let n = 0, total = 0, links = 0;
  for (let i = 0; i < count; i++) {
    if (n + 46 > bytes || view.getUint32(n, true) !== 0x02014b50) throw invalid();
    const flags = view.getUint16(n + 8, true);
    const size = view.getUint16(n + 28, true);
    const ext = view.getUint16(n + 30, true);
    const note = view.getUint16(n + 32, true);
    const attr = view.getUint32(n + 38, true);
    const pointer = view.getUint32(n + 42, true);
    const end = n + 46 + size;
    if (!size || size > LIMITS.pathUnits * 4 || end + ext + note > bytes || (flags & 0x2000) ||
        view.getUint16(n + 34, true) !== 0 || (pointer !== 0xffffffff && pointer >= start)) throw invalid();
    let name = decodeName(data.subarray(n + 46, end), data.subarray(end, end + ext), flags, encoding, used);
    const mode = data[n + 5] === 3 ? (attr >>> 16) & 0xf000 : 0;
    if (mode === 0xa000) links++;
    if (((attr & 0x10) || mode === 0x4000) && !name.endsWith('/')) name += '/';
    if (!name || name.length > LIMITS.pathUnits || (total += name.length) > LIMITS.totalUnits) {
      throw problem('The ZIP name list is empty or exceeds path limits.', 'ZIP 中有空名称，或名称长度超出限制。');
    }
    paths.push(name);
    n = end + ext + note;
  }
  if (n !== bytes) throw invalid();
  return { paths, info: { legacyEncodings: [...used].sort(), links }, start, data, classic };
}

export async function readZip(blob, options) {
  const { paths, info } = await zipIndex(blob, options);
  return { paths, info };
}
