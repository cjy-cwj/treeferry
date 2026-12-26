import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createContext, Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { audit, parseList, suggestName } from '../src/audit.mjs';
import { markdown } from '../src/report.mjs';
import { VERSION } from '../src/rules.mjs';
import { demos } from '../site/demos.mjs';
import { exampleRoute, pathPosition, prepareLoad, zipCopyName } from '../web/search.mjs';
import { archive, encodingExample, renameExample } from '../scripts/skill-archive.mjs';
import { readZip } from '../src/zip.mjs';
const html = readFileSync(new URL('../TreeFerry.html', import.meta.url), 'utf8');
const sample = readFileSync(new URL('../examples/windows-and-macos.txt', import.meta.url), 'utf8');
const settings = { prefix: 32, encoding: 'auto' };

// Run the code shipped inside the standalone page, including its state machine.
// There is no browser download, filesystem API or network API in this context.
function createWorker() {
  const source = html.match(/<script type="text\/plain" id="worker-src">([\s\S]*?)<\/script>/u)[1];
  const messages = [];
  const self = { postMessage: obj => messages.push(structuredClone(obj)) };
  const scope = createContext({ self, TextDecoder, TextEncoder, Blob });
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

test('only fixed lesson identifiers can open the offline examples', () => {
  const lessons = JSON.parse(html.match(/const lessons = (.*);/u)[1]);
  for (const lang of ['en', 'zh']) {
    for (const key of [undefined, 'demo', 'encoding', ...Object.keys(demos)]) {
      assert.deepEqual(exampleRoute('#' + lang + (key ? '-' + key : ''), lessons), { lang, key });
    }
  }
  for (const key of ['', 'constructor', '__proto__', 'unknown', 'case.txt', 'device%2F', 'demo?path=secret', 'encoding?name=a']) {
    assert.equal(exampleRoute('#zh-' + key, lessons), null);
  }
});

test('demo options stay separate from real files, including a ZIP with the sample name', async () => {
  const user = { prefix: 255, encoding: 'gb18030' };
  const zipName = 'treeferry-encoding.zip';
  const file = new Blob([encodingExample()]);
  const sample = { kind: 'sample', text: 'new/notes.txt' };
  const earlier = { kind: 'sample', text: 'old/notes.txt' };
  for (const [source, base] of [[sample], [sample, earlier], [{ kind: 'zip', file, example: true }]]) {
    const { message, pending } = prepareLoad(source, source.file ? zipName : undefined, base, user);
    assert.deepEqual(pending.previousOptions, user);
    assert.equal(pending.encodingDemo, source.kind === 'zip');
    assert.equal(message.align, Boolean(base));
    const result = await createWorker()(message);
    assert.equal(result.report.prefix, 32);
    assert.equal(result.encoding, 'auto');
    assert.equal(result.report.summary.warnings, 0);
    assert.equal(Boolean(result.report.comparison), Boolean(base));
  }
  const { pending, message } = prepareLoad({ kind: 'zip', file }, zipName, undefined, user);
  assert.equal(pending.previousOptions, undefined);
  assert.equal(pending.encodingDemo, false);
  const real = await createWorker()(message);
  assert.equal(real.report.prefix, 255);
  assert.equal(real.encoding, 'gb18030');
  assert.equal(real.paths[0], '中文.txt');
});

test('the embedded ZIP re-decodes only the unflagged name and survives a failed attempt', async () => {
  const bytes = Buffer.from(JSON.parse(html.match(/const encodingBytes = (.*);/u)[1]));
  assert.deepEqual(bytes, encodingExample());
  const send = createWorker();
  const file = new Blob([bytes]);
  const initial = await send({ type: 'load', ...settings, source: { kind: 'zip', file } });
  assert.deepEqual(initial.paths, ['╓╨╬─.txt', '目录.txt']);
  assert.deepEqual(initial.report.zip.legacyEncodings, ['cp437']);
  assert.equal((await send({ type: 'settings', encoding: 'utf8' })).type, 'error');
  const switched = await send({ type: 'settings', encoding: 'gb18030' });
  assert.deepEqual(switched.paths, ['中文.txt', '目录.txt']);
  assert.equal(switched.report.summary.errors, 0);
  assert.deepEqual(switched.report.zip.legacyEncodings, ['gb18030']);
  const restored = await send({ type: 'settings', encoding: 'auto' });
  assert.deepEqual(restored.paths, initial.paths);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
});

test('a filtered selection tracks the ZIP position even for repeated names on later pages', () => {
  const paths = [...Array.from({ length: 85 }, (_, index) => 'img/' + index), 'Cafe\u0301', 'Café', 'Café'];
  assert.equal(pathPosition(paths, ' café ', 0), 85);
  assert.equal(pathPosition(paths, 'cafe', 2), 87);
  assert.equal(pathPosition(paths, '', 66), 66);
  assert.equal(pathPosition(paths, 'no match', 0), 0);
  assert.equal(pathPosition(paths, 'img', 90), 0);
});

test('ZIP copy names distinguish downloads and never include input directories or unsafe components', () => {
  assert.equal(zipCopyName('第 1 讲.ZIP'), '第 1 讲-utf8.zip');
  assert.equal(zipCopyName('treeferry-utf8.zip'), 'treeferry-utf8-2.zip');
  for (const bad of ['..\\sub.zip', 'aux.notes.zip', 'folder/file.zip', 'a:b.zip', '.hidden.zip',
    'data\u202e.zip', '测'.repeat(90) + '.zip', 'data.jar', '.zip', null]) {
    assert.equal(zipCopyName(bad), 'treeferry-utf8.zip');
  }
});

test('the case demo keeps both distinct notes and restores the user’s settings on exit', async () => {
  const send = createWorker();
  const raw = JSON.parse(html.match(/const copyBytes = (.*);/u)[1]);
  assert.deepEqual(Buffer.from(raw), renameExample());
  const file = new Blob([new Uint8Array(raw)]);
  const user = { prefix: 244, encoding: 'gb18030' };
  const { pending, message } = prepareLoad({ kind: 'zip', file, example: 'case' }, 'treeferry-notes.zip', null, user);
  assert.deepEqual(pending.previousOptions, user);
  assert.equal(pending.copyDemo, true);
  assert.equal(pending.encodingDemo, false);
  const first = await send(message);
  assert.deepEqual(first.paths, demos.case.entries);
  assert.equal(first.report.findings.length, 1);
  assert.equal(first.report.findings[0].rule, 'CASE_CLASH');
  assert.equal((await send({ type: 'copy' })).type, 'error');
  const rename = await send({ type: 'rename', from: demos.case.from, name: demos.case.name });
  assert.equal(rename.report.findings.length, 0);
  const result = await send({ type: 'copy' });
  assert.equal(result.entries, 2);
  assert.equal(result.renamed, 1);
  const reopened = await readZip(result.blob);
  assert.deepEqual(reopened.paths, ['docs/guide.md', 'docs/Guide-2.md']);
  const text = await result.blob.text();
  assert.match(text, /第一份文档/u);
  assert.match(text, /第二份文档/u);
  const real = prepareLoad({ kind: 'zip', file }, 'treeferry-notes.zip', null, user);
  assert.equal(real.pending.copyDemo, undefined);
  assert.equal(real.message.prefix, user.prefix);
});

test('the worker copies the selected encoding and current plan without mutating either', async () => {
  const send = createWorker();
  const file = new Blob([encodingExample()]);
  const source = { kind: 'zip', file };
  await send({ type: 'load', ...settings, source });
  await send({ type: 'settings', encoding: 'gb18030' });
  const first = await send({ type: 'copy' });
  assert.equal(first.type, 'copy');
  assert.equal(first.renamed, 0);
  assert.deepEqual((await readZip(first.blob)).paths, ['中文.txt', '目录.txt']);
  const changed = await send({ type: 'rename', from: '中文.txt', name: '文档 1.txt' });
  assert.equal(changed.report.plan.length, 1);
  const copy = await send({ type: 'copy', encoding: 'cp437', plan: [] });
  assert.equal(copy.renamed, 1);
  assert.deepEqual(copy.preview, [{ before: '中文.txt', after: '文档 1.txt' }]);
  assert.deepEqual((await readZip(copy.blob)).paths, changed.paths);
  assert.deepEqual((await send({ type: 'undo' })).paths, ['中文.txt', '目录.txt']);
  assert.deepEqual((await readZip(file, { encoding: 'gb18030' })).paths, ['中文.txt', '目录.txt']);
});

test('comparison cannot hide a copy blocker, and a list never retains the previous ZIP', async () => {
  const send = createWorker();
  const file = new Blob([archive(new Map([['aux/a.txt', 'new'], ['free.txt', 'read me']]))]);
  const earlier = { kind: 'sample', text: 'aux/a.txt' };
  const result = await send({ type: 'load', ...settings, source: { kind: 'zip', file }, earlier });
  assert.equal(result.report.summary.errors, 0);
  assert.equal(result.report.comparison.ignored, 1);
  const blocked = await send({ type: 'copy' });
  assert.equal(blocked.type, 'error');
  assert.equal(blocked.action, 'copy');
  assert.match(blocked.zh, /WIN_DEVICE/u);
  assert.equal(blocked.blob, undefined);
  await send({ type: 'baseline', source: null });
  await send({ type: 'rename', from: 'aux/', name: 'data' });
  const saved = await send({ type: 'copy' });
  assert.deepEqual((await readZip(saved.blob)).paths, ['data/a.txt', 'free.txt']);
  assert.equal((await send({ type: 'undo' })).report.summary.errors, 1);
  await send({ type: 'load', ...settings, source: earlier });
  assert.equal((await send({ type: 'copy' })).type, 'error');
  await send({ type: 'load', ...settings, source: { kind: 'zip', file: new File([file], 'app.jar') } });
  assert.match((await send({ type: 'copy' })).en, /ordinary \.zip/u);
});

test('each standalone lesson matches the public example and can be undone', async () => {
  const lessons = JSON.parse(html.match(/const lessons = (.*);/u)[1]);
  assert.deepEqual(Object.keys(lessons), Object.keys(demos));
  const send = createWorker();
  for (const [key, item] of Object.entries(demos)) {
    const shot = await send({ type: 'load', ...settings, source: { kind: 'sample', text: lessons[key] } });
    assert.deepEqual(shot.paths, item.entries);
    assert.deepEqual(shot.report.findings.map(f => f.rule), [item.rule]);
    const applied = await send({ type: 'rename', from: item.from, name: item.name });
    assert.equal(applied.report.findings.length, 0);
    assert.equal(applied.report.plan[0].affected, key === 'device' ? 2 : 1);
    assert.deepEqual((await send({ type: 'undo' })).paths, item.entries);
  }
});

test('release comparison demo uses the real worker and never conceals earlier problems in full mode', async () => {
  const send = createWorker();
  const values = html.match(/const demoBefore = (.*?), demoAfter = (.*?);/u);
  const source = { kind: 'sample', text: JSON.parse(values[2]) };
  const earlier = { kind: 'sample', text: JSON.parse(values[1]) };
  const demo = await send({ type: 'load', ...settings, source, earlier, align: true });
  assert.equal(demo.report.comparison.ignored, 1);
  assert.equal(demo.report.findings.length, 1);
  assert.deepEqual(demo.report.findings[0].paths, ['bundle-1.1/docs/Guide.md', 'bundle-1.1/docs/guide.md']);
  assert.equal((await send({ type: 'align', enabled: false })).report.summary.errors, 2);
  assert.equal((await send({ type: 'align', enabled: true })).report.summary.errors, 1);
  const rename = await send({ type: 'rename', from: demo.report.findings[0].paths[0], name: 'Guide-2.md' });
  assert.equal(rename.report.findings.length, 0);
  assert.equal(rename.report.comparison.ignored, 1);
  assert.match(markdown(rename.report), /No new findings/u);
  const all = await send({ type: 'baseline', source: null });
  assert.equal(all.report.comparison, undefined);
  assert.equal(all.report.plan.length, 1);
  assert.equal(all.report.findings[0].rule, 'WIN_DEVICE');
  assert.equal((await send({ type: 'undo' })).report.summary.errors, 2);
});

test('a failed replacement keeps the original baseline and settings recheck both lists', async () => {
  const send = createWorker();
  await send({ type: 'load', ...settings, source: { kind: 'paste', text: 'a/aux/x\na/longer-name' } });
  const file = new Blob(['a/aux/x\na/longer-name']);
  const before = await send({ type: 'baseline', source: { kind: 'list', file } });
  assert.equal(before.report.comparison.ignored, 1);
  for (const source of [{ kind: 'list', file: new Blob([]) }, { kind: 'zip', file: new Blob(['invalid']) }]) {
    assert.equal((await send({ type: 'baseline', source })).type, 'error');
  }
  const changed = await send({ type: 'settings', prefix: 254 });
  assert.equal(changed.report.comparison.ignored, 3);
  assert.equal(changed.report.findings.length, 0);
  const other = await send({ type: 'load', ...settings, source: { kind: 'paste', text: 'b/aux/x' } });
  assert.equal(other.report.comparison, undefined);
  assert.equal(other.report.findings.length, 1);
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
  const pair = await send({ type: 'baseline', source });
  assert.equal(pair.report.comparison.ignored, 1);
  assert.equal(pair.report.findings.length, 0);
  assert.deepEqual(pair.report.comparison.baseZip, result.report.zip);
  const redecoded = await send({ type: 'settings', encoding: 'gb18030', prefix: 32 });
  assert.equal(redecoded.report.comparison.ignored, 1);
  assert.equal((await send({ type: 'baseline', source: null })).report.findings[0].rule, 'WIN_DEVICE');
  const changed = await send({ type: 'rename', from: 'AUX', name: 'assets' });
  assert.equal(changed.report.findings.length, 0);
  assert.equal((await send({ type: 'settings', encoding: 'cp437', prefix: 32 })).type, 'error');
  assert.equal((await send({ type: 'load', ...settings, source: { kind: 'zip', file: new Blob(['not a zip']) } })).type, 'error');
  assert.deepEqual((await send({ type: 'reset' })).paths, ['AUX']);
});
