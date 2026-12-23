import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitPaths } from '../src/git.mjs';

const binary = fileURLToPath(new URL('../bin/treeferry.mjs', import.meta.url));
function cli(args, input = '') {
  const result = spawnSync(process.execPath, [binary, ...args], { input, encoding: 'utf8', timeout: 15000, windowsHide: true });
  assert.ifError(result.error);
  return result;
}
function repoFor(t) {
  const root = mkdtempSync(join(tmpdir(), 'treeferry-test-'));
  t.after(() => {
    if (dirname(resolve(root)) === resolve(tmpdir())) rmSync(root, { recursive: true, force: true });
  });
  const git = (args, input) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args],
    { cwd: root, input, encoding: 'utf8', windowsHide: true }).trim();
  git(['init', '--quiet']);
  mkdirSync(join(root, 'folder'));
  writeFileSync(join(root, 'folder', 'demo.md'), 'docs\n');
  writeFileSync(join(root, 'file.txt'), 'example\n');
  git(['add', '.']);
  git(['commit', '-qm', 'Initial files']);
  return { root, git };
}

test('CLI exit codes and stdin including newlines inside a NUL list', () => {
  assert.equal(cli(['--version']).status, 0);
  assert.equal(cli(['--help']).status, 0);
  const checked = cli(['--list', '-', '--format', 'json'], 'a\nb\0A\nB\0');
  assert.equal(checked.status, 1);
  assert.equal(JSON.parse(checked.stdout).summary.entries, 2);
  assert.equal(cli(['--list', '-', '--fail-on', 'never'], 'aux\n').status, 0);
  assert.equal(cli(['--list', '-', '--fail-on', 'warning'], 'a/b\nA/c\n').status, 1);
  const result = cli(['--list', '-', '--lang', 'zh', '--format', 'markdown'], 'CON.log\n');
  assert.match(result.stdout, /Windows 保留名/u);
});
test('CLI rejects inconsistent inputs and invalid text without emitting a passing JSON report', () => {
  for (const args of [['--list', '-', '--staged'], ['--zip', 'x', '--repo', '.'], ['--encoding', 'gb18030'],
    ['--prefix', '260'], ['--format', 'xml'], ['--listen'], ['--list', '-', '--base', 'HEAD'], ['--ref', '--help']]) {
    const result = cli(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.equal(result.stdout, '');
  }
  assert.equal(cli(['--list', '-'], Buffer.from([0xff, 0xfe])).status, 2);
});
test('Git reads the complete index from a subdirectory, ignores untracked names and honors the selected revision', t => {
  const { root, git } = repoFor(t);
  writeFileSync(join(root, 'ignored'), 'untracked');
  writeFileSync(join(root, 'next'), 'tracked');
  git(['add', 'next']);
  const subdir = join(root, 'folder');
  assert.deepEqual(gitPaths(subdir), ['file.txt', 'folder/demo.md', 'next']);
  assert.deepEqual(gitPaths(subdir, 'HEAD'), ['file.txt', 'folder/demo.md']);
  assert.equal(cli(['--repo', root, '--ref', 'HEAD', '--base', 'HEAD']).status, 0);
  assert.equal(cli(['--repo', root, '--base', 'missing']).status, 2);
  assert.throws(() => gitPaths(root, '--all'));
});
test('Git object database finds old/new collisions even when the host cannot check them out', t => {
  const { root, git } = repoFor(t);
  const oid = git(['rev-parse', 'HEAD:file.txt']);
  const makeTree = paths => git(['mktree', '-z'], paths.map(path => '100644 blob ' + oid + '\t' + path + '\0').join(''));
  const before = makeTree(['README.md', 'legacy?']);
  const after = makeTree(['README.md', 'Readme.md', 'legacy?', '中文.txt']);
  const output = cli(['--repo', root, '--ref', after, '--base', before, '--format', 'json']);
  assert.equal(output.status, 1, output.stderr);
  const report = JSON.parse(output.stdout);
  assert.equal(report.comparison.ignored, 1);
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].rule, 'CASE_CLASH');
  assert.ok(gitPaths(root, after).includes('中文.txt'));
});
test('unmerged index entries are reported as input errors', t => {
  const { root, git } = repoFor(t);
  const oid = git(['rev-parse', 'HEAD:file.txt']);
  git(['update-index', '--index-info'], '100644 ' + oid + ' 1\tconflict.txt\n');
  assert.throws(() => gitPaths(root), /unmerged/u);
});
test('CLI inspects a real ZIP made by git archive', t => {
  const { root, git } = repoFor(t);
  const zip = join(root, 'source.zip');
  git(['archive', '--format=zip', '--output=' + zip, 'HEAD']);
  const result = cli(['--zip', zip, '--format', 'json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).summary.files, 2);
});

test('two git archive ZIPs isolate a case collision with an unchanged member', t => {
  const { root, git } = repoFor(t);
  const oid = git(['rev-parse', 'HEAD:file.txt']);
  function make(name, entries) {
    const tree = git(['mktree', '-z'], entries.map(path => '100644 blob ' + oid + '\t' + path + '\0').join(''));
    const target = join(root, name + '.zip');
    git(['archive', '--format=zip', '--output=' + target, '--prefix=' + name + '/', tree]);
    return target;
  }
  // git archive on Windows refuses reserved device names even in a bare tree.
  const before = make('v1', ['cover.png', 'Cover.png', 'guide.md']);
  const after = make('v2', ['cover.png', 'Cover.png', 'guide.md', 'Guide.md']);
  const args = ['--zip', after, '--base-zip', before, '--format', 'json'];
  const exact = JSON.parse(cli(args).stdout);
  assert.equal(exact.summary.errors, 2);
  const diff = cli([...args, '--align-roots']);
  assert.equal(diff.status, 1, diff.stderr);
  const report = JSON.parse(diff.stdout);
  assert.equal(report.comparison.ignored, 1);
  assert.deepEqual(report.comparison.alignedRoots, { before: 'v1/', after: 'v2/' });
  assert.deepEqual(report.findings.map(f => f.paths), [['v2/Guide.md', 'v2/guide.md']]);
  assert.equal(cli(['--zip', after, '--base-zip', after]).status, 0);
  assert.equal(cli(['--zip', before, '--base-zip', after, '--align-roots']).status, 0);
  const fromList = cli(['--zip', after, '--base-list', '-', '--align-roots', '--format', 'markdown'], 'v1/cover.png\nv1/Cover.png\nv1/guide.md');
  assert.match(fromList.stdout, /Matched enclosing folders/u);
  assert.match(fromList.stdout, /v2\/Guide.md/u);
});

test('CLI supports list pairs and rejects ambiguous baselines', () => {
  const before = fileURLToPath(new URL('../examples/before.txt', import.meta.url));
  const after = fileURLToPath(new URL('../examples/after.txt', import.meta.url));
  assert.equal(cli(['--list', after, '--base-list', before, '--align-roots']).status, 1);
  assert.equal(cli(['--list', before, '--base-list', before]).status, 0);
  for (const args of [
    ['--base-zip', before], ['--base-list', before], ['--list', after, '--align-roots'],
    ['--list', after, '--base-list', before, '--base-zip', before],
    ['--list', '-', '--base-list', '-'], ['--list', before, '--base-list', before, '--align-roots'],
    ['--list', '-', '--base-list', before, '--align-roots'], ['--ref', 'HEAD', '--base-list', before]
  ]) assert.equal(cli(args, 'a/file\nb/file').status, 2, args.join(' '));
});

test('action wrapper uses the specified workspace, comparison and failure threshold', t => {
  const { root, git } = repoFor(t);
  const oid = git(['rev-parse', 'HEAD:file.txt']);
  const tree = git(['mktree', '-z'], '100644 blob ' + oid + '\tAUX.txt\0');
  const action = fileURLToPath(new URL('../scripts/action.mjs', import.meta.url));
  function run(opts) {
    return spawnSync(process.execPath, [action], {
      env: { ...process.env, GITHUB_WORKSPACE: root, INPUT_REVISION: tree, INPUT_BASE: 'HEAD',
        INPUT_LANGUAGE: 'en', INPUT_THRESHOLD: 'error', INPUT_PREFIX: '32', ...opts },
      encoding: 'utf8', windowsHide: true
    });
  }
  const result = run({});
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /::error file=AUX.txt,title=TreeFerry WIN_DEVICE::/u);
  assert.equal(run({ INPUT_THRESHOLD: 'never' }).status, 0);
  assert.equal(run({ INPUT_BASE: tree }).status, 0);
  assert.equal(run({ INPUT_REVISION: '--invalid' }).status, 2);
});
