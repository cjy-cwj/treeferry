import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodingExample } from '../scripts/skill-archive.mjs';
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
  const report = { ...audit(rename.paths), plan: [rename.step], zip: original.info };
  return { cwd, src, run, write, contents, report };
}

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
