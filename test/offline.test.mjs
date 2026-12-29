import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createContext, Script } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { audit, parseList, suggestName } from '../src/audit.mjs';
import { markdown } from '../src/report.mjs';
import { VERSION } from '../src/rules.mjs';
import { demos } from '../site/demos.mjs';
import { exampleRoute, pathPosition, pathRows, prepareLoad, repeatedFile, searchKey, zipCopyName } from '../web/search.mjs';
import { archive, duplicateExample, encodingExample, renameExample } from '../scripts/skill-archive.mjs';
import { readZip } from '../src/zip.mjs';
const html = readFileSync(new URL('../TreeFerry.html', import.meta.url), 'utf8');
const sample = readFileSync(new URL('../examples/windows-and-macos.txt', import.meta.url), 'utf8');
const settings = { prefix: 32, encoding: 'auto' };

// Run the code shipped inside the standalone page, including its state machine.
// There is no browser download, filesystem API or network API in this context.
function createWorker(crypto = webcrypto) {
  const source = html.match(/<script type="text\/plain" id="worker-src">([\s\S]*?)<\/script>/u)[1];
  const messages = [];
  const self = { postMessage: obj => messages.push(structuredClone(obj)) };
  const scope = createContext({ self, TextDecoder, TextEncoder, Blob, crypto });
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
    for (const key of [undefined, 'demo', 'encoding', 'duplicate', ...Object.keys(demos)]) {
      assert.deepEqual(exampleRoute('#' + lang + (key ? '-' + key : ''), lessons), { lang, key });
    }
  }
  for (const key of ['', 'constructor', '__proto__', 'unknown', 'case.txt', 'device%2F', 'demo?path=secret', 'encoding?name=a']) {
    assert.equal(exampleRoute('#zh-' + key, lessons), null);
  }
});

test('duplicate selection maps a filtered row back to the original entry and excludes folders', () => {
  const paths = ['readme', 'd/', 'd/é', 'd/e\u0301', 'd/É', 'd/', 'd/é', 'd/é'];
  assert.equal(repeatedFile(paths, 'd/'), null);
  assert.equal(repeatedFile(paths, 'readme'), null);
  assert.equal(repeatedFile(paths, 'd/e\u0301'), null);
  assert.deepEqual(repeatedFile(paths, 'd/é'), { entries: [3, 7, 8], occurrence: 2 });
  assert.deepEqual(repeatedFile(paths, 'd/é', pathPosition(paths, 'é', 3)), { entries: [3, 7, 8], occurrence: 2 });
  const hit = pathRows(paths, searchKey('É'));
  assert.deepEqual(hit.indices, [2, 3, 4, 6, 7]);
  assert.deepEqual(hit.rows, hit.indices.map(i => paths[i]));
  assert.deepEqual(pathRows(paths, ''), { rows: paths, indices: null });
  const many = repeatedFile(Array(100000).fill('log.txt'), 'log.txt', 99998);
  assert.equal(many.entries[many.occurrence - 1], 99999);
});

test('embedded duplicate demo restores the chosen record and never writes over a namesake', async () => {
  const zip = new Blob([Uint8Array.from(JSON.parse(html.match(/const duplicateBytes = (.*);/u)[1]))]);
  assert.deepEqual(Buffer.from(await zip.arrayBuffer()), duplicateExample());
  const ownOptions = { encoding: 'gb18030', prefix: 244 };
  const name = 'treeferry-duplicate.zip';
  const real = prepareLoad({ kind: 'zip', file: zip }, name, undefined, ownOptions);
  assert.equal(real.pending.duplicateDemo, undefined);
  assert.equal(real.message.prefix, ownOptions.prefix);
  const { pending, message } = prepareLoad({ kind: 'zip', file: zip, example: 'duplicate' }, name, undefined, ownOptions);
  assert.ok(pending.duplicateDemo);
  assert.deepEqual(pending.previousOptions, ownOptions);
  const send = createWorker();
  const start = await send(message);
  const from = '说明.txt';
  assert.deepEqual(start.paths, [from, from]);
  assert.equal(start.report.findings[0].rule, 'DUPLICATE');
  assert.equal((await send({ type: 'copy' })).type, 'error');
  assert.equal((await send({ type: 'rename', from, name: 'all.txt' })).type, 'error');
  const step = await send({ type: 'rename', from, name: '说明-2.txt', entry: 2 });
  assert.deepEqual(step.paths, [from, '说明-2.txt']);
  assert.equal(step.report.findings.length, 0);
  assert.match(markdown(step.report), /entry #2/u);
  assert.match(markdown(step.report, 'zh'), /条目 #2/u);
  const saved = await send({ type: 'savePlan' });
  const doc = JSON.parse(saved.json);
  assert.equal(doc.schema, 3);
  assert.equal(doc.plan[0].entry, 2);
  const preview = data => send({ type: 'previewPlan', file: new Blob([JSON.stringify(data)]) });
  for (const edit of [{schema: 2}, {schema: 1, version: '0.4.0', sourceZip: undefined},
    {zip: {...doc.zip, encoding: 'bogus'}},
    ...[0, null, '1', undefined, 3, 1.5].map(entry => ({plan: [{...doc.plan[0], entry}]})),
    {plan: [{...doc.plan[0], affected: 2}]}, {plan: [{...doc.plan[0], from: 'missing.txt'}]}]) {
    assert.equal((await preview({...doc, ...edit})).type, 'error');
  }
  const other = await send({ type: 'rename', from, name: 'first.txt' });
  assert.deepEqual(other.paths, ['first.txt', '说明-2.txt']);
  assert.deepEqual((await send({ type: 'undo' })).paths, step.paths);
  assert.deepEqual((await send({ type: 'undo' })).paths, start.paths);
  const pendingPlan = await preview(doc);
  assert.equal(pendingPlan.plan[0].entry, 2);
  const restored = await send({ type: 'restorePlan', token: pendingPlan.token });
  assert.deepEqual(restored.paths, step.paths);
  const copy = await send({ type: 'copy' });
  assert.equal(copy.renamed, 1);
  assert.deepEqual(copy.preview, [
    {entry: 1, before: from, after: from},
    {entry: 2, before: from, after: '说明-2.txt'}
  ]);
  assert.deepEqual((await readZip(copy.blob)).paths, step.paths);
  assert.deepEqual((await send({type: 'reset'})).paths, start.paths);
  assert.deepEqual((await send({type: 'rename', from, entry: 1, name: 'one.txt'})).paths, ['one.txt', from]);
});

test('entry selections survive earlier folder steps, a shrinking group and undo', async () => {
  const send = createWorker();
  const input = ['d/a', 'd/b', 'd/a', 'd/a'];
  await send({ type: 'load', source: {kind: 'list', file: new Blob([input.join('\n')])}, ...settings });
  await send({ type: 'rename', from: 'd/', name: 'p' });
  const first = await send({ type: 'rename', from: 'p/a', entry: 1, name: 'a-1' });
  assert.deepEqual(first.paths, ['p/a-1', 'p/b', 'p/a', 'p/a']);
  const blocked = await send({ type: 'rename', from: 'p/a', entry: 2, name: 'other' });
  assert.equal(blocked.type, 'error');
  const second = await send({ type: 'rename', from: 'p/a', entry: 4, name: 'a-4' });
  assert.deepEqual(second.paths, ['p/a-1', 'p/b', 'p/a', 'p/a-4']);
  assert.deepEqual((await send({ type: 'undo' })).paths, first.paths);
  assert.deepEqual((await send({ type: 'reset' })).paths, input);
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

test('plan preview is reversible, rechecks all paths and commits only its own reviewed steps', async () => {
  const send = createWorker();
  const raw = archive(new Map([['aux/a.txt','a'], ['aux/b.txt','b'], ['n.txt','c'], ['secret.txt','d']]));
  const source = { kind: 'zip', file: new Blob([raw]) };
  const original = await send({ type: 'load', ...settings, source, prefix: 9 });
  assert.equal((await send({ type: 'savePlan' })).type, 'error');
  const first = await send({ type: 'rename', from: 'aux/', name: 'docs' });
  const second = await send({ type: 'rename', from: 'docs/a.txt', name: 'one.txt' });
  const saved = await send({ type: 'savePlan', plan: [], prefix: 261, request: 31 });
  assert.equal(saved.request, 31);
  assert.equal(saved.type, 'savePlan');
  assert.doesNotMatch(saved.json, /secret\.txt|"findings"|"comparison"/u);
  const json = JSON.parse(saved.json);
  assert.deepEqual(json.plan, second.report.plan);
  assert.equal(json.prefix, 9);
  assert.deepEqual(json.zip, { encoding: 'auto', legacyEncodings: [] });
  const file = new Blob([saved.json]);
  const pick = () => send({ type: 'previewPlan', file });
  const earlier = { kind: 'sample', text: 'aux/a.txt\naux/b.txt' };
  await send({ type: 'load', source, earlier, ...settings });
  const current = await send({ type: 'rename', from: 'n.txt', name: 'mine.txt' });
  assert.equal(current.report.comparison.ignored, 1);
  const preview = await pick();
  assert.equal(preview.type, 'previewPlan');
  assert.deepEqual(preview.summary, second.report.summary);
  assert.equal(preview.prefix, 9);
  assert.equal(preview.legacy, false);
  await send({ type: 'discardPlan' });
  assert.equal((await send({ type: 'restorePlan', token: preview.token })).type, 'error');
  const afterCancel = await send({ type: 'settings', ...settings });
  assert.deepEqual(afterCancel.report, current.report);
  assert.deepEqual(afterCancel.paths, current.paths);
  const stale = await pick();
  const newer = await pick();
  assert.notEqual(stale.token, newer.token);
  assert.equal((await send({ type: 'restorePlan', token: stale.token })).type, 'error');
  const ready = await pick();
  const result = await send({ type: 'restorePlan', token: ready.token, plan: [], encoding: 'cp437', prefix: 2 });
  assert.deepEqual(result.report, second.report);
  assert.deepEqual(result.paths, second.paths);
  assert.equal(result.report.comparison, undefined);
  assert.equal(result.encoding, 'auto');
  assert.equal((await send({ type: 'restorePlan', token: ready.token })).type, 'error');
  const output = await send({ type: 'copy' });
  assert.equal(output.renamed, 2);
  assert.deepEqual((await readZip(output.blob)).paths, second.paths);
  assert.deepEqual((await send({ type: 'undo' })).report, first.report);
  assert.deepEqual((await send({ type: 'reset' })).report, original.report);
  assert.deepEqual(Buffer.from(await source.file.arrayBuffer()), raw);
});

test('wrong ZIP, edited destinations and invented counts cannot replace the active plan', async () => {
  const send = createWorker();
  const source = value => ({ kind: 'zip', file: new Blob([archive(new Map([['notes.txt',value],['aux/a.txt','a']]))]) });
  await send({ type: 'load', source: source('old'), ...settings });
  await send({ type: 'rename', from: 'notes.txt', name: 'old.txt' });
  const saved = JSON.parse((await send({ type: 'savePlan' })).json);
  const preview = data => send({ type: 'previewPlan', file: new Blob([JSON.stringify(data)]) });
  const hidden = await preview({ ...saved, summary: { entries: 2, errors: 0 }, findings: [] });
  assert.equal(hidden.summary.errors, 1);
  const change = saved.plan[0];
  for (const bad of [
    { ...saved, summary: { entries: 3 } }, { ...saved, zip: { encoding: 'auto', legacyEncodings: ['utf8'] } },
    ...[{ to: '../new.txt' },{ to: 'elsewhere/to.txt' },{ affected: 2 },{ from: 'missing.txt' }].map(edit =>
      ({ ...saved, plan: [{ ...change, ...edit }] }))
  ]) assert.equal((await preview(bad)).type, 'error');
  const token = (await preview(saved)).token;
  await send({ type: 'load', source: source('new'), ...settings });
  assert.equal((await send({ type: 'restorePlan', token })).type, 'error');
  const mine = await send({ type: 'rename', from: 'aux/', name: 'mine' });
  const bad = await preview(saved);
  assert.equal(bad.type, 'error');
  assert.match(bad.zh, /内容不一致/u);
  assert.deepEqual((await readZip((await send({ type: 'copy' })).blob)).paths, mine.paths);
  await send({ type: 'load', source: { kind: 'sample', text: 'notes.txt' }, ...settings });
  assert.equal((await preview(saved)).type, 'error');
  assert.equal((await send({ type: 'savePlan' })).type, 'error');
});

test('plans restore GB18030, prefix and undo history. Legacy requires a separate acknowledgement', async () => {
  const send = createWorker();
  const source = { kind: 'zip', file: new Blob([encodingExample()]) };
  await send({ type: 'load', source, prefix: 7, encoding: 'gb18030' });
  const original = await send({ type: 'rename', from: '中文.txt', name: '报告.txt' });
  const json = (await send({ type: 'savePlan' })).json;
  const legacy = new Blob([JSON.stringify({ ...original.report, version: '0.4.0' })]);
  for (const file of [new Blob([json]), legacy]) {
    await send({ type: 'load', source, ...settings });
    const preview = () => send({ type: 'previewPlan', file });
    const pick = await preview();
    assert.equal(pick.legacy, file === legacy);
    assert.equal(pick.encoding, 'gb18030');
    if (pick.legacy) assert.equal((await send({ type: 'restorePlan', token: pick.token })).type, 'error');
    const restored = await send({ type: 'restorePlan', token: (await preview()).token, reviewedLegacy: pick.legacy });
    assert.deepEqual(restored.report, original.report);
    assert.equal(restored.encoding, 'gb18030');
    assert.equal((await send({ type: 'savePlan' })).json, json);
    assert.deepEqual((await send({ type: 'undo' })).paths, ['中文.txt','目录.txt']);
  }
});

test('unavailable Web Crypto affects only plan checks, leaving scans, reports, edits and ZIP copies usable', async () => {
  const send = createWorker(null);
  const source = { kind: 'zip', file: new Blob([encodingExample()]) };
  await send({ type: 'load', source, ...settings, encoding: 'gb18030' });
  const current = await send({ type: 'rename', from: '中文.txt', name: '文档.txt' });
  const denied = await send({ type: 'savePlan' });
  assert.equal(denied.type, 'error');
  assert.match(denied.en, /HTTPS/u);
  assert.deepEqual((await readZip((await send({ type: 'copy' })).blob)).paths, current.paths);
  assert.deepEqual((await send({ type: 'undo' })).paths, ['中文.txt','目录.txt']);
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
