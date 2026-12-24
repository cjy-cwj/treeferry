import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSkill, skillRoot } from '../scripts/build-skill.mjs';
import { readZip } from '../src/zip.mjs';
import { siteFiles } from '../scripts/site.mjs';

const cli = fileURLToPath(new URL('../bin/treeferry.mjs', import.meta.url));
const helper = fileURLToPath(new URL('scripts/treeferry.mjs', skillRoot));
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'treeferry kit 示例-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'standalone.mjs');
  await writeFile(path, await readFile(helper));
  const run = (binary, argv) => {
    const proc = spawnSync(process.execPath, [binary, ...argv], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.ifError(proc.error);
    return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr };
  };
  return { dir, standalone: (...args) => run(path, args), regular: (...args) => run(cli, args) };
}

test('the standalone skill is current and the download includes exactly the portable files', async () => {
  await checkSkill();
  const files = await siteFiles();
  const zip = await readZip(new Blob([files.get('treeferry-skill.zip')]));
  assert.deepEqual(zip.paths.sort(), ['LICENSE', 'SKILL.md', 'agents/openai.yaml', 'assets/after.txt', 'assets/before.txt',
    'scripts/treeferry.mjs'].map(path => 'treeferry/' + path));
  for (const page of ['index.html', 'zh/index.html']) assert.ok(files.get(page).includes('treeferry-skill.zip'));
});

test('isolated example comparison matches the CLI and does not imply an all-clear', async t => {
  const { dir, standalone, regular } = await fixture(t);
  for (const name of ['after', 'before']) {
    await writeFile(join(dir, name + '.txt'), await readFile(new URL('assets/' + name + '.txt', skillRoot)));
  }
  const args = ['--list', 'after.txt', '--base-list', 'before.txt', '--align-roots', '--format', 'json'];
  const one = standalone(...args);
  assert.equal(one.status, 1, one.stderr);
  assert.deepEqual(one, regular(...args));
  const report = JSON.parse(one.stdout);
  assert.equal(report.comparison.ignored, 1);
  assert.deepEqual(report.findings.map(item => item.rule), ['CASE_CLASH']);
  assert.match(standalone('--list', 'after.txt', '--lang', 'zh').stdout, /WIN_DEVICE/u);
});

test('the isolated helper scans ZIP names and reports invalid inputs separately', async t => {
  const { dir, standalone, regular } = await fixture(t);
  const bytes = (await siteFiles()).get('treeferry-skill.zip');
  await writeFile(join(dir, '名字.zip'), bytes);
  const args = ['--zip', '名字.zip', '--lang', 'zh'];
  const one = standalone(...args);
  assert.equal(one.status, 0, one.stderr);
  assert.deepEqual(one, regular(...args));
  assert.deepEqual(await readFile(join(dir, '名字.zip')), bytes);
  assert.equal(standalone('--zip', 'standalone.mjs').status, 2);
});

test('the isolated helper reads a Git index and leaves unstaged files alone', async t => {
  const { dir, standalone } = await fixture(t);
  const git = (...args) => execFileSync('git', args, { cwd: dir, windowsHide: true });
  git('init', '--quiet');
  await writeFile(join(dir, 'staged.md'), 'test');
  git('add', 'staged.md');
  const original = await readFile(join(dir, '.git', 'index'));
  const one = standalone('--repo', dir, '--staged', '--format', 'json');
  assert.equal(one.status, 0, one.stderr);
  assert.equal(JSON.parse(one.stdout).summary.entries, 1);
  assert.deepEqual(await readFile(join(dir, '.git', 'index')), original);
});
