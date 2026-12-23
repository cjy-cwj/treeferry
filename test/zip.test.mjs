import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { readZip } from '../src/zip.mjs';
import { audit } from '../src/audit.mjs';

// Generate tiny, stored ZIPs in memory so tests work on hosts that cannot
// create these very names. No untrusted archives or test fixture downloads.
function archive(records, { comment = '', zip64 = false } = {}) {
  const files = [], directory = [];
  let start = 0;
  for (const item of records) {
    const { name, flags = 0x800, extra = Buffer.alloc(0), attr = 0 } = item;
    const text = Buffer.from(name);
    const body = Buffer.from('Test payload');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(crc32(body), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(text.length, 26);
    local.writeUInt16LE(extra.length, 28);
    files.push(local, text, extra, body);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50);
    header.writeUInt16LE(0x0314, 4);
    local.copy(header, 6, 4, 30);
    header.writeUInt32LE(attr, 38);
    header.writeUInt32LE(start, 42);
    directory.push(header, text, extra);
    start += 30 + text.length + extra.length + body.length;
  }
  const catalog = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(zip64 ? 0xffff : records.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : records.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : catalog.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : start, 16);
  end.writeUInt16LE(Buffer.byteLength(comment), 20);
  const results = [...files, catalog];
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(records.length), 24);
    record.writeBigUInt64LE(BigInt(records.length), 32);
    record.writeBigUInt64LE(BigInt(catalog.length), 40);
    record.writeBigUInt64LE(BigInt(start), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50);
    locator.writeBigUInt64LE(BigInt(start + catalog.length), 8);
    locator.writeUInt32LE(1, 16);
    results.push(record, locator);
  }
  return Buffer.concat([...results, end, Buffer.from(comment)]);
}
const zip = (records, opt) => new Blob([archive(records, opt)]);

test('ZIP handles UTF-8, directory attributes, soft links, duplicate names and comments', async () => {
  const { paths, info } = await readZip(zip([
    { name: '图纸', attr: 0x10 }, { name: '图纸/x.step' }, { name: 'link', attr: 0xa1ff0000 },
    { name: 'X' }, { name: 'X' }, { name: 'x' }
  ], { comment: 'a comment with PK\u0005\u0006 in the middle of the text' }));
  assert.deepEqual(paths, ['图纸/', '图纸/x.step', 'link', 'X', 'X', 'x']);
  assert.equal(info.links, 1);
  assert.equal(audit(paths).summary.errors, 2);
  assert.deepEqual((await readZip(zip([]))).paths, []);
});
test('ZIP64 directory and a maximum-length comment', async () => {
  const { paths } = await readZip(zip([{ name: 'README.md' }], { zip64: true, comment: 'q'.repeat(65535) }));
  assert.deepEqual(paths, ['README.md']);
});
test('legacy encoding overrides never override a flagged UTF-8 name', async () => {
  const blob = zip([{ name: Buffer.from('d6d0cec4', 'hex'), flags: 0 }, { name: 'é.txt' }]);
  const result = await readZip(blob, { encoding: 'gb18030' });
  assert.deepEqual(result.paths, ['中文', 'é.txt']);
  assert.deepEqual(result.info.legacyEncodings, ['gb18030']);
  const legacy = await readZip(zip([{ name: [0x82], flags: 0 }]));
  assert.deepEqual(legacy.paths, ['é']);
  assert.deepEqual(legacy.info.legacyEncodings, ['cp437']);
  const plain = await readZip(zip([{ name: '你好', flags: 0 }]));
  assert.deepEqual(plain.paths, ['你好']);
  await assert.rejects(readZip(blob, { encoding: 'utf8' }));
  await assert.rejects(readZip(blob, { encoding: 'unknown' }));
  await assert.rejects(readZip(zip([{ name: [0xff] }])));
});
test('Info-ZIP Unicode path override requires a matching name checksum', async () => {
  const name = Buffer.from('old.txt');
  const newName = Buffer.from('新.txt');
  const extra = Buffer.alloc(9 + newName.length);
  extra.writeUInt16LE(0x7075);
  extra.writeUInt16LE(5 + newName.length, 2);
  extra[4] = 1;
  extra.writeUInt32LE(crc32(name), 5);
  newName.copy(extra, 9);
  const results = await readZip(zip([{ name, extra, flags: 0 }, { name: 'unaltered', extra, flags: 0 }]));
  assert.deepEqual(results.paths, ['新.txt', 'unaltered']);
});
test('invalid, inconsistent, split and over-budget directories fail explicitly', async () => {
  for (const buffer of [Buffer.alloc(22), Buffer.alloc(0), archive([{ name: 'foo' }]).subarray(0, -1)]) {
    await assert.rejects(readZip(new Blob([buffer])));
  }
  const original = archive([{ name: 'name' }]);
  for (const [relative, value] of [[4, 1], [8, 2], [12, 0x3000000], [16, 0xfffff]]) {
    const changed = Buffer.from(original);
    changed.writeUInt32LE(value, changed.length - 22 + relative);
    await assert.rejects(readZip(new Blob([changed])));
  }
  await assert.rejects(readZip(zip([{ name: 'a', extra: Buffer.from([1]), flags: 0 }])));
  await assert.rejects(readZip(zip([{ name: 'a', flags: 0x2000 }])));
});
test('a large payload needs only bounded tail and directory reads', async () => {
  const raw = archive([{ name: 'a' }]);
  const end = raw.length - 22;
  const before = raw.readUInt32LE(end + 16);
  const padding = Buffer.alloc(1_000_000);
  raw.writeUInt32LE(before + padding.length, end + 16);
  const blob = new Blob([raw.subarray(0, before), padding, raw.subarray(before)]);
  let bytes = 0;
  const tracked = { size: blob.size, slice(start, stop) { bytes += stop - start; return blob.slice(start, stop); } };
  assert.deepEqual((await readZip(tracked)).paths, ['a']);
  assert.ok(bytes <= 65557 + 20 + 47);
});
