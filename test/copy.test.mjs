import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { COPY_LIMITS, copyZip } from '../src/copy.mjs';
import { readZip } from '../src/zip.mjs';
import { audit, rehearse, suggestName } from '../src/audit.mjs';
import { bindProposal, readProposal } from '../src/proposal.mjs';
import { encodingExample } from '../scripts/skill-archive.mjs';

// Make real compressed records without depending on host path rules or
// system zip utilities. The writer under test has no compression dependency.
function sample(rows, { reverse = false, comment = '' } = {}) {
  const body = [], index = [];
  let pos = 0;
  for (const row of rows) {
    const { method = 8, descriptor = 0, flags = 0x800, mode = 0x81a4, extra = Buffer.alloc(0) } = row;
    const data = Buffer.from(row.text ?? '春风\n🌱\0'.repeat(16));
    const name = Buffer.from(row.name);
    const packed = method === 8 ? deflateRawSync(data) : data;
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(flags | (descriptor ? 8 : 0), 6);
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(0x5821, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(extra.length, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x0314, 4);
    head.copy(central, 6, 4);
    central.writeUInt32LE((mode * 65536) + (row.dos ?? 0), 38);
    central.writeUInt32LE(pos, 42);
    const tail = Buffer.alloc(descriptor);
    if (descriptor) {
      if (descriptor === 16) tail.writeUInt32LE(0x08074b50, 0);
      head.copy(tail, descriptor - 12, 14, 26);
      head.fill(0, 14, 26);
    }
    index.push(Buffer.concat([central, name, extra]));
    body.push(head, name, extra, packed, tail);
    pos += 30 + name.length + extra.length + packed.length + tail.length;
  }
  if (reverse) index.reverse();
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(rows.length, 8);
  end.writeUInt16LE(rows.length, 10);
  end.writeUInt32LE(Buffer.concat(index).length, 12);
  end.writeUInt32LE(pos, 16);
  end.writeUInt16LE(Buffer.byteLength(comment), 20);
  return Buffer.concat([...body, ...index, end, Buffer.from(comment)]);
}

const input = (rows, options) => new Blob([sample(rows, options)]);
const bytes = async blob => Buffer.from(await blob.arrayBuffer());

// Independently read local headers and actually inflate test data. This catches
// a correct-looking directory pointing at the wrong data after name changes.
function contents(raw) {
  const entries = new Map();
  let pos = 0;
  while (raw.readUInt32LE(pos) === 0x04034b50) {
    const flags = raw.readUInt16LE(pos + 6);
    assert.equal(flags & 0x0808, 0x800);
    const len = raw.readUInt16LE(pos + 26);
    const name = raw.subarray(pos + 30, pos + 30 + len).toString();
    assert.equal(raw.readUInt16LE(pos + 28), 0);
    const start = pos + 30 + len;
    const size = raw.readUInt32LE(pos + 18);
    const packed = raw.subarray(start, start + size);
    const plain = raw.readUInt16LE(pos + 8) === 8 ? inflateRawSync(packed) : packed;
    assert.equal(plain.length, raw.readUInt32LE(pos + 22));
    assert.equal(crc32(plain), raw.readUInt32LE(pos + 14));
    assert.ok(!entries.has(name));
    entries.set(name, { plain, packed, pos });
    pos = start + size;
  }
  assert.equal(raw.readUInt32LE(raw.length - 6), pos);
  for (let i = 0; i < entries.size; i++) {
    assert.equal(raw.readUInt32LE(pos), 0x02014b50);
    const len = raw.readUInt16LE(pos + 28);
    assert.equal(raw.readUInt32LE(pos + 30), 0);
    const name = raw.subarray(pos + 46, pos + 46 + len).toString();
    const file = entries.get(name);
    assert.equal(raw.readUInt32LE(pos + 42), file.pos);
    file.attrs = raw.readUInt32LE(pos + 38);
    pos += 46 + len;
  }
  assert.equal(pos + 22, raw.length);
  return entries;
}

test('a duplicate can be renamed by central-directory number even when the local order is reversed', async () => {
  const path = 'notes/说明.txt';
  const zip = input([
    { name: path, text: 'first physical entry', descriptor: 16 },
    { name: 'notes/说明-2.txt', text: 'occupied' },
    { name: path, text: 'last physical entry', method: 0 }
  ], { reverse: true });
  const original = await bytes(zip);
  const { paths, info } = await readZip(zip);
  assert.deepEqual(paths, [path, 'notes/说明-2.txt', path]);
  await assert.rejects(copyZip(zip), /DUPLICATE/u);
  const name = suggestName(path, 'DUPLICATE', paths);
  assert.equal(name, '说明-3.txt');
  const change = rehearse(paths, path, name, 3);
  assert.deepEqual(change.step, { from: path, to: 'notes/说明-3.txt', affected: 1, entry: 3 });
  assert.deepEqual(change.paths, [path, 'notes/说明-2.txt', 'notes/说明-3.txt']);
  const plan = [change.step];
  const saved = await bindProposal({ ...audit(change.paths), plan, zip: info }, zip, 'auto');
  assert.equal(JSON.parse(saved).schema, 3);
  const options = await readProposal(new Blob([saved]), zip);
  assert.deepEqual(options.plan, plan);
  const output = await copyZip(zip, options);
  assert.equal(output.renamed, 1);
  assert.equal(output.entries, 3);
  assert.deepEqual((await readZip(output.blob)).paths, change.paths);
  const files = contents(await bytes(output.blob));
  assert.equal(files.size, 3);
  assert.equal(files.get(path).plain.toString(), 'last physical entry');
  assert.equal(files.get('notes/说明-3.txt').plain.toString(), 'first physical entry');
  assert.equal(files.get('notes/说明-2.txt').plain.toString(), 'occupied');
  assert.deepEqual(await bytes(zip), original);
});

test('entry numbers cannot target folders, missing rows, unique or different names', async () => {
  const entries = ['a', 'b', 'a', 'd/', 'd/'];
  for (const entry of [0, -1, 2, 4, 6, 1.5, '1', null, true, NaN]) {
    assert.throws(() => rehearse(entries, 'a', 'c', entry));
  }
  assert.throws(() => rehearse(entries, 'b', 'c', 2));
  assert.throws(() => rehearse(entries, 'd/', 'c', 4));
  assert.throws(() => rehearse(entries, 'a', 'b', 1), /occupied/u);
  assert.throws(() => rehearse(entries, 'a', 'd', 1), /occupied/u);
  assert.deepEqual(rehearse(entries, 'a', 'c').paths, ['c', 'b', 'c', 'd/', 'd/']);
  const src = input([{ name: 'r' }, { name: 's' }, { name: 'r' }]);
  const step = { from: 'r', to: 't', affected: 1, entry: 3 };
  for (const edit of [{ entry: 2 }, { entry: undefined }, { affected: 2 }, { to: 'sub/t' }]) {
    await assert.rejects(copyZip(src, { plan: [{ ...step, ...edit }] }));
  }
  await assert.rejects(copyZip(src, { plan: [{ ...step, to: 'R' }] }), /CASE_CLASH/u);
});

test('the mixed GB18030 fixture reopens as UTF-8 without any legacy decoding', async () => {
  const sample = new Blob([encodingExample()]);
  const { blob, renamed, entries } = await copyZip(sample, { encoding: 'gb18030' });
  assert.equal(blob.type, 'application/zip');
  assert.equal(renamed, 0);
  assert.equal(entries, 2);
  const reopened = await readZip(blob, { encoding: 'cp437' });
  assert.deepEqual(reopened, { paths: ['中文.txt', '目录.txt'], info: { legacyEncodings: [], links: 0 } });
  assert.equal(contents(await bytes(blob)).size, 2);
  assert.deepEqual(await bytes(sample), encodingExample());
});

test('changing folder and file names preserves bytes, reverse directory order and execute bits', async () => {
  const large = Buffer.from(Array.from({ length: 180001 }, (_, i) => i % 251));
  const rows = [
    { name: 'aux/', method: 0, mode: 0x41ed, text: '' },
    { name: 'aux/One.md', text: 'Hello world'.repeat(500), descriptor: 16, mode: 0x89ed },
    { name: 'aux/one.md', text: large, method: 0, descriptor: 12 },
    { name: '图:片.txt', text: '📷', descriptor: 12, flags: 0x0802 },
    { name: 'empty.bin', text: '', method: 0 }
  ];
  const src = input(rows, { reverse: true, comment: 'original comment' });
  const initial = (await readZip(src)).paths;
  const first = rehearse(initial, 'aux/', 'docs');
  const second = rehearse(first.paths, 'docs/one.md', 'second.md');
  const third = rehearse(second.paths, '图:片.txt', '图片.txt');
  const plan = [first.step, second.step, third.step];
  const result = await copyZip(src, { plan, expectedPaths: third.paths, expectedSource: initial });
  assert.equal(result.renamed, 4);
  assert.equal(result.entries, 5);
  assert.deepEqual((await readZip(result.blob)).paths, third.paths);
  const data = await bytes(result.blob);
  const files = contents(data);
  assert.deepEqual(files.get('docs/second.md').plain, large);
  assert.equal(files.get('图片.txt').plain.toString(), '📷');
  assert.deepEqual(files.get('docs/One.md').packed, deflateRawSync(rows[1].text));
  assert.equal(files.get('docs/One.md').attrs >>> 16, 0x81ed);
  assert.equal(files.get('docs/').attrs & 0x10, 0x10);
  assert.equal(files.get('empty.bin').plain.length, 0);
  assert.ok(!data.includes(Buffer.from('original comment')));
  assert.deepEqual(data, await bytes((await copyZip(result.blob)).blob));
  assert.deepEqual((await readZip(src)).paths, initial);
});

test('preserve common DOS file attributes and the flag on empty folders', async () => {
  const src = input([
    { name: 'flag.txt', method: 0, mode: 0, dos: 0x23 },
    { name: 'empty', mode: 0, dos: 0x12, text: '', method: 0 }
  ]);
  const data = contents(await bytes((await copyZip(src)).blob));
  assert.equal(data.get('flag.txt').attrs, 0x23);
  assert.equal(data.get('empty/').attrs, 0x12);
});

test('Unicode path overrides are resolved before dropping the original fields', async () => {
  const old = Buffer.from('one.txt'), fresh = Buffer.from('新.txt');
  const extra = Buffer.alloc(9 + fresh.length);
  extra.writeUInt16LE(0x7075);
  extra.writeUInt16LE(5 + fresh.length, 2);
  extra[4] = 1;
  extra.writeUInt32LE(crc32(old), 5);
  fresh.copy(extra, 9);
  const file = input([{ name: old, flags: 0, extra }]);
  const result = await copyZip(file);
  assert.deepEqual([...contents(await bytes(result.blob)).keys()], ['新.txt']);
  await assert.rejects(copyZip(input([{ name: old, flags: 0x0800, extra }])), /disagree/u);
});

test('rechecking all names blocks conflicts and warnings even when no changes were requested', async () => {
  const names = [
    ['Guide.md', 'guide.md'], ['bad:', 'fine'], ['../no'], ['aux/file'], ['x', 'x'], ['folder', 'folder/a'],
    ['A/b', 'a/c'], ['x'.repeat(230)], ['e\u0301.txt', 'é.txt'], ['\u202etest.txt']
  ];
  for (const paths of names) {
    await assert.rejects(copyZip(input(paths.map(name => ({ name })))), /Resolve all|direction/u);
  }
  await copyZip(input([{ name: 'x'.repeat(230) }]), { prefix: 10 });
});

test('a proposal cannot change parents, change its scope or silently follow a different scan', async () => {
  const file = input([{ name: 'docs/a' }, { name: 'docs/b' }]);
  const step = { from: 'docs/', to: 'notes/', affected: 2 };
  for (const change of [{ affected: 1 }, { to: 'other/notes/' }, { to: 'notes' }, { from: null }]) {
    await assert.rejects(copyZip(file, { plan: [{ ...step, ...change }] }));
  }
  for (const opts of [{ plan: [step], expectedPaths: ['old'] }, { expectedSource: ['old'] },
    { plan: null }, { plan: Array(61).fill(step) }]) {
    await assert.rejects(copyZip(file, opts), /proposal/u);
  }
});

test('unrecognized records, links and encryption are scan-only', async () => {
  for (const row of [{ method: 12 }, { flags: 1 }, { mode: 0xa1ff }, { mode: 0x61a4 },
    { dos: 0x400 }, { extra: Buffer.from([1, 0, 0, 0]) }, { extra: Buffer.from([42, 0, 0, 0]) }]) {
    const sample = input([{ name: 'entry', ...row }]);
    assert.equal((await readZip(sample)).paths[0], 'entry');
    await assert.rejects(copyZip(sample), /not supported|extra field/u);
  }
  await assert.rejects(copyZip(input([{ name: 'folder/', text: 'nonempty' }])), /disagree/u);
  await assert.rejects(copyZip(input([])), /ZIP32/u);
});

test('a readable directory is insufficient if the local records or descriptors differ', async () => {
  const raw = sample([{ name: 'file.txt', descriptor: 16 }]);
  const start = raw.readUInt32LE(raw.length - 6);
  for (const offset of [0, 6, 8, 14, 18, 22, 26, 28, 30, start - 16, start - 10, start - 6, start - 2, start + 42]) {
    const changed = Buffer.from(raw);
    changed[offset] ^= 1;
    const src = new Blob([changed]);
    assert.deepEqual((await readZip(src)).paths, ['file.txt']);
    await assert.rejects(copyZip(src), /disagree/u);
  }
});

test('a ZIP at the byte limit fits an equal-length rename but reports a growing output separately', async () => {
  // Reuse the same small Blob for each block instead of allocating 128 MiB.
  const name = 'data.txt';
  const raw = sample([{ name, method: 0, text: '' }]);
  const start = raw.readUInt32LE(raw.length - 6);
  const size = COPY_LIMITS.archive - raw.length;
  const zeros = new Uint8Array(1024 * 1024), block = new Blob([zeros]);
  const parts = [];
  let crc = 0;
  for (let left = size; left > 0; left -= block.size) {
    const n = Math.min(left, block.size);
    crc = crc32(zeros.subarray(0, n), crc);
    parts.push(n === block.size ? block : block.slice(0, n));
  }
  for (const at of [14, start + 16]) {
    raw.writeUInt32LE(crc, at);
    raw.writeUInt32LE(size, at + 4);
    raw.writeUInt32LE(size, at + 8);
  }
  raw.writeUInt32LE(start + size, raw.length - 6);
  const original = new Blob([raw.subarray(0, start), ...parts, raw.subarray(start)]);
  assert.equal(original.size, COPY_LIMITS.archive);
  const rename = to => copyZip(original, { plan: [rehearse([name], name, to).step] });
  const { blob } = await rename('note.txt');
  assert.equal(blob.size, original.size);
  assert.deepEqual((await readZip(blob)).paths, ['note.txt']);
  await assert.rejects(rename('notes.txt'), /copy would exceed 128 MiB/u);
});

test('limits on copying leave the larger read-only scanning budget intact', async () => {
  await assert.rejects(copyZip({ size: COPY_LIMITS.archive + 1 }), /128 MiB/u);
  const tooMany = input(Array.from({ length: COPY_LIMITS.entries + 1 }, (_, i) =>
    ({ name: 'f' + i, method: 0, text: '' })));
  assert.equal((await readZip(tooMany)).paths.length, COPY_LIMITS.entries + 1);
  await assert.rejects(copyZip(tooMany), /5,000/u);
  const bytes = sample([{ name: 'entry' }]);
  const start = bytes.readUInt32LE(bytes.length - 6);
  bytes.writeUInt32LE(COPY_LIMITS.expanded + 1, start + 24);
  await assert.rejects(copyZip(new Blob([bytes])), /512 MiB/u);
});
