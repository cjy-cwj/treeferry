import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archive, duplicateExample, encodingExample } from '../scripts/skill-archive.mjs';
import { bindProposal } from '../src/proposal.mjs';
import { audit, rehearse } from '../src/audit.mjs';
import { readZip } from '../src/zip.mjs';

const program = fileURLToPath(new URL('../bin/copy.mjs', import.meta.url));
async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'treeferry-copy-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const src = encodingExample();
  await writeFile(join(cwd, 'old.zip'), src);
  const run = (...args) => spawnSync(process.execPath, [program, ...args], {
    cwd, encoding: 'utf8', windowsHide: true, timeout: 20000
  });
  const write = (name, value) => writeFile(join(cwd, name), JSON.stringify(value));
  const contents = name => readFile(join(cwd, name));
  const original = await readZip(new Blob([src]), { encoding: 'gb18030' });
  const rename = rehearse(original.paths, '中文.txt', '说明.txt');
  const report = JSON.parse(await bindProposal({ ...audit(rename.paths), plan: [rename.step], zip: original.info }, new Blob([src])));
  return { cwd, src, run, write, contents, report };
}

test('copy CLI replays a reviewed single-entry plan and refuses a downgraded plan', async t => {
  const { cwd, run, write, contents } = await fixture(t);
  const source = duplicateExample();
  await writeFile(join(cwd, 'same.zip'), source);
  const blob = new Blob([source]);
  const { paths, info } = await readZip(blob);
  const step = rehearse(paths, '说明.txt', 'readme.txt', 1);
  const plan = JSON.parse(await bindProposal({ ...audit(step.paths), zip: info, plan: [step.step] }, blob));
  const args = ['--zip','same.zip','--plan','saved.json','--out','both.zip'];
  await write('saved.json', { ...plan, schema: 2 });
  assert.equal(run(...args).status, 2);
  assert.equal((await readdir(cwd)).includes('both.zip'), false);
  await write('saved.json', plan);
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual((await readZip(new Blob([await contents('both.zip')]))).paths, ['readme.txt', '说明.txt']);
  assert.deepEqual(await contents('same.zip'), source);
});

test('copy CLI converts an ordinary ZIP but never overwrites the source or an earlier result', async t => {
  const { src, run, contents } = await fixture(t);
  const args = ['--zip', 'old.zip', '--encoding', 'gb18030', '--out'];
  const r = run(...args, '副本.zip', '--lang', 'zh');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /UTF-8/u);
  const output = await contents('副本.zip');
  assert.deepEqual((await readZip(new Blob([output]))).paths, ['中文.txt','目录.txt']);
  for (const existing of ['old.zip', '副本.zip']) {
    const blocked = run(...args, existing);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /already exists/u);
  }
  assert.deepEqual(await contents('old.zip'), src);
  assert.deepEqual(await contents('副本.zip'), output);
});

test('copy CLI replays a JSON proposal using the encoding recorded by the browser', async t => {
  const { run, write, contents, report } = await fixture(t);
  await write('plan.json', report);
  const r = run('--zip','old.zip','--out','a.zip','--plan','plan.json');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /renamed 1/u);
  assert.deepEqual((await readZip(new Blob([await contents('a.zip')]))).paths, ['说明.txt','目录.txt']);
});

test('the CLI refuses same-size replacements, renamed payloads and unbound plans before opening the output', async t => {
  const { run, write, cwd, contents } = await fixture(t);
  const sample = (name, value) => archive(new Map([['notes.txt',value],[name,'one']]));
  const bytes = sample('blue.txt','old');
  const blob = new Blob([bytes]);
  const { paths, info } = await readZip(blob);
  const change = rehearse(paths, 'notes.txt', 'minutes.txt');
  const legacy = { ...audit(change.paths), zip: info, plan: [change.step], version: '0.4.0' };
  await write('plan.json', JSON.parse(await bindProposal(legacy, blob)));
  const args = ['--zip','other.zip','--out','output.zip','--plan','plan.json'];
  for (const replacement of [sample('rose.txt','old'),sample('blue.txt','new')]) {
    assert.equal(replacement.length, bytes.length);
    await writeFile(join(cwd, 'other.zip'), replacement);
    const r = run(...args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /different ZIP/u);
    assert.deepEqual(await contents('other.zip'), replacement);
    assert.ok(!(await readdir(cwd)).includes('output.zip'));
  }
  await writeFile(join(cwd, 'other.zip'), bytes);
  await write('plan.json', legacy);
  const rejected = run(...args, '--lang','zh');
  assert.equal(rejected.status, 2);
  assert.match(rejected.stderr, /旧方案/u);
  assert.ok(!(await readdir(cwd)).includes('output.zip'));
  await write('plan.json', JSON.parse(await bindProposal(legacy, blob)));
  const copied = run(...args);
  assert.equal(copied.status, 0, copied.stderr);
  assert.deepEqual((await readZip(new Blob([await contents('output.zip')]))).paths, change.paths);
});

test('bad plans, mismatched scans, non-ZIP extensions and contradictory flags write nothing', async t => {
  const { run, write, cwd, report } = await fixture(t);
  const common = ['--zip','old.zip','--out','output.zip','--plan','plan.json'];
  for (const doc of [
    null, { ...report, plan: [] }, { ...report, summary: { entries: 3 } },
    { ...report, zip: { legacyEncodings: [] } }, { ...report, plan: [{ ...report.plan[0], affected: 2 }] }
  ]) {
    await write('plan.json', doc);
    assert.equal(run(...common).status, 2);
  }
  await write('plan.json', report);
  for (const args of [[...common,'--encoding','auto'], ['--zip','old.zip','--out','data.csv'],
    ['--zip','old.jar','--out','output.zip'], ['--out','output.zip']]) {
    assert.equal(run(...args).status, 2);
  }
  assert.deepEqual((await readdir(cwd)).sort(), ['old.zip','plan.json']);
});
