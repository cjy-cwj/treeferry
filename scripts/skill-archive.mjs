import { crc32 } from 'node:zlib';

// Keep the distribution path checks separate from the fixed legacy-name demo.
export function archive(files) {
  const entries = [], folded = new Set();
  if (files.size > 1000 || !files.size) throw Error('Invalid archive size.');
  for (const path of [...files.keys()].sort()) {
    if (path.length > 230 || !/^[a-z0-9_.\-/]+$/iu.test(path) ||
      path.split('/').some(s => !s || s === '..' || s === '.' || s.endsWith('.')) || folded.has(path.toLowerCase()))
      throw Error('Unexpected release path ' + path);
    folded.add(path.toLowerCase());
    entries.push({ name: Buffer.from(path), body: Buffer.from(files.get(path)), flags: 0x0800 });
  }
  return storedZip(entries);
}

// Two empty text files. 中文.txt uses unflagged GB18030 bytes and 目录.txt
// explicitly declares UTF-8. No host filesystem or extra codec is required.
export function encodingExample() {
  return storedZip([
    { name: Buffer.from('d6d0cec42e747874', 'hex'), body: Buffer.alloc(0), flags: 0 },
    { name: Buffer.from('目录.txt'), body: Buffer.alloc(0), flags: 0x0800 }
  ]);
}

// The case example stays inside the checker. Users can download only the
// reviewed copy, after giving these two distinct documents portable names.
export function renameExample() {
  return storedZip([
    { name: Buffer.from('docs/guide.md'), flags: 0x0800,
      body: Buffer.from('# 第一份文档 / First note\n\n保留原来的小写文件名。\nKeep the lowercase name.\n') },
    { name: Buffer.from('docs/Guide.md'), flags: 0x0800,
      body: Buffer.from('# 第二份文档 / Second note\n\n这是另一份文档。改名后请核对两份内容。\nA distinct note. Check both files after renaming.\n') }
  ]);
}

// The two records exist only inside the example. Distribution archives
// continue to reject duplicate names in archive().
export function duplicateExample() {
  return storedZip(['Demo 1', 'Demo 2'].map(text => ({
    name: Buffer.from('说明.txt'), body: Buffer.from(text + '\n'), flags: 0x0800
  })));
}

// Deterministic ZIP32 for the small, allowlisted builds above.
function storedZip(entries) {
  const local = [], central = [];
  let start = 0, directorySize = 0;
  for (const { name, body, flags } of entries) {
    if (start + body.length > 16 * 1024 * 1024) throw Error('Release too large.');
    const entry = Buffer.alloc(30), index = Buffer.alloc(46);
    entry.writeUInt32LE(0x04034b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(flags, 6);
    entry.writeUInt16LE(0x5821, 12); // fixed 2024-01-01
    entry.writeUInt32LE(crc32(body), 14);
    entry.writeUInt32LE(body.length, 18);
    entry.writeUInt32LE(body.length, 22);
    entry.writeUInt16LE(name.length, 26);
    index.writeUInt32LE(0x02014b50);
    index.writeUInt16LE(20, 4);
    entry.copy(index, 6, 4);
    index.writeUInt32LE(start, 42);
    local.push(entry, name, body);
    central.push(index, name);
    directorySize += index.length + name.length;
    start += entry.length + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(start, 16);
  return Buffer.concat([...local, ...central, end]);
}
