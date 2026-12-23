import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createContext, Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { audit, parseList, suggestName } from '../src/audit.mjs';
import { markdown } from '../src/report.mjs';
import { VERSION } from '../src/rules.mjs';
const html = readFileSync(new URL('../TreeFerry.html', import.meta.url), 'utf8');
const sample = readFileSync(new URL('../examples/windows-and-macos.txt', import.meta.url), 'utf8');
const settings = { prefix: 32, encoding: 'auto' };

// Run the code shipped inside the standalone page, including its state machine.
// There is no browser download, filesystem API or network API in this context.
function createWorker() {
  const source = html.match(/<script type="text\/plain" id="worker-src">([\s\S]*?)<\/script>/u)[1];
  const messages = [];
  const self = { postMessage: obj => messages.push(structuredClone(obj)) };
  const scope = createContext({ self, TextDecoder, TextEncoder });
  new Script(source).runInContext(scope);
  return async data => {
    await self.onmessage({ data });
    assert.equal(messages.length, 1);
    return messages.pop();
  };
}
test('the browser bundle is deterministic, self-contained and versioned', () => {
  const meta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  assert.equal(VERSION, meta.version);
  assert.ok(html.includes('v' + VERSION));
  assert.ok(html.includes("connect-src 'none'"));
  assert.doesNotMatch(html, /(?:<script\s+src|<link[^>]*\bhref="https?:|@@[A-Z]+@@|\.innerHTML\s*=|document\.write\()/iu);
  new Script(html.match(/<script type="module">([\s\S]*?)<\/script>/u)[1]);
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/build.mjs', import.meta.url)), '--check']);
});
test('the embedded sample can be rehearsed to zero, exported, undone and reset', async () => {
  const send = createWorker();
  let result = await send({ type: 'load', ...settings, source: { kind: 'sample', text: sample } });
  const original = audit(parseList(sample));
  assert.deepEqual(result.report, original);
  for (let count = 5; count > 0; count--) {
    const { rule, paths: [from] } = result.report.findings[0];
    result = await send({ type: 'rename', from, name: suggestName(from, rule) });
    assert.equal(result.report.findings.length, count - 1);
  }
  assert.equal(result.report.plan.length, 5);
  assert.match(markdown(result.report, 'zh'), /auxiliary/u);
  assert.match(markdown(result.report), /no files changed/u);
  const undone = await send({ type: 'undo' });
  assert.equal(undone.report.findings.length, 1);
  assert.equal(undone.report.plan.length, 4);
  assert.deepEqual((await send({ type: 'reset' })).report, original);
});
test('failed operations do not replace the last good preview', async () => {
  const send = createWorker();
  const entries = ['a/a', 'a/b'];
  await send({ type: 'load', ...settings, source: { kind: 'folder', paths: entries } });
  assert.equal((await send({ type: 'rename', from: 'a/a', name: 'b' })).type, 'error');
  assert.equal((await send({ type: 'load', ...settings, source: { kind: 'paste', text: '' } })).type, 'error');
  const result = await send({ type: 'settings', prefix: 258, encoding: 'auto' });
  assert.deepEqual(result.paths, entries);
  assert.equal(result.report.summary.warnings, 2);
});
test('offline worker accepts UTF-8 files with CRLF or NUL separators', async () => {
  const send = createWorker();
  for (const list of ['aux/a\r\nb.txt\r\n', 'aux/a\0b.txt\0']) {
    const result = await send({ type: 'load', ...settings, source: { kind: 'list', file: new Blob([list]) } });
    assert.equal(result.report.findings[0].rule, 'WIN_DEVICE');
    assert.deepEqual(result.paths, ['aux/a', 'b.txt']);
  }
  const invalid = await send({ type: 'load', ...settings, source: { kind: 'list', file: new Blob([new Uint8Array([255])]) } });
  assert.equal(invalid.type, 'error');
});
test('the shipped worker reads a ZIP via the file interface and preserves state on an invalid replacement', async () => {
  const send = createWorker();
  // One zero-length file named AUX, stored as a complete local record and central directory.
  const name = Buffer.from('AUX');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(3, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50);
  local.copy(entry, 6, 4, 30);
  const footer = Buffer.alloc(22);
  footer.writeUInt32LE(0x06054b50);
  footer.writeUInt16LE(1, 8);
  footer.writeUInt16LE(1, 10);
  footer.writeUInt32LE(49, 12);
  footer.writeUInt32LE(33, 16);
  const source = { kind: 'zip', file: new Blob([local, name, entry, name, footer]) };
  const result = await send({ type: 'load', ...settings, source });
  assert.equal(result.report.findings[0].rule, 'WIN_DEVICE');
  assert.deepEqual(result.paths, ['AUX']);
  const changed = await send({ type: 'rename', from: 'AUX', name: 'assets' });
  assert.equal(changed.report.findings.length, 0);
  assert.equal((await send({ type: 'settings', encoding: 'cp437', prefix: 32 })).type, 'error');
  assert.equal((await send({ type: 'load', ...settings, source: { kind: 'zip', file: new Blob(['not a zip']) } })).type, 'error');
  assert.deepEqual((await send({ type: 'reset' })).paths, ['AUX']);
});
