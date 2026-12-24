import { crc32 } from 'node:zlib';

// Deterministic ZIP32, stored entries. This writer is only for our small, allowlisted distributions.
export function archive(files) {
  const local = [], central = [], folded = new Set();
  let start = 0, directorySize = 0;
  if (files.size > 1000 || !files.size) throw Error('Invalid archive size.');
  for (const path of [...files.keys()].sort()) {
    if (path.length > 230 || !/^[a-z0-9_.\-/]+$/iu.test(path) ||
      path.split('/').some(s => !s || s === '..' || s === '.' || s.endsWith('.')) || folded.has(path.toLowerCase()))
      throw Error('Unexpected release path ' + path);
    folded.add(path.toLowerCase());
    const name = Buffer.from(path), body = Buffer.from(files.get(path));
    if (start + body.length > 16 * 1024 * 1024) throw Error('Release too large.');
    const entry = Buffer.alloc(30), index = Buffer.alloc(46);
    entry.writeUInt32LE(0x04034b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(0x0800, 6);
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
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(start, 16);
  return Buffer.concat([...local, ...central, end]);
}
