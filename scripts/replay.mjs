// A deliberately separate, opt-in network example. Both audit entry points
// work offline. Only these pinned public name lists are requested.
import { audit, parseList } from '../src/audit.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const samples = [
  ['x-old', 'xnvme/xnvme', '9b5d1d61c8f094cf0d8ba4e2a774a91b5bd1683d', 791, 'WIN_DEVICE', 3],
  ['x-new', 'xnvme/xnvme', '5c04358882ac44b5563e961633cf8f14aba0d568', 791, 'WIN_DEVICE', 0],
  ['a-old', 'paiml/aprender', 'a2617e241e780fb27399e2c9fb351753ef23b536', 63, 'CASE_CLASH', 1],
  ['a-new', 'paiml/aprender', 'b8de85ee0e7cb2630d576577f167c1612e729bd7', 63, 'CASE_CLASH', 0]
];

async function publicNames(repo, sha) {
  const recursive = repo === 'xnvme/xnvme';
  const endpoint = recursive ? 'git/trees/' + sha + '?recursive=1' : 'contents/docs/specifications/archive?ref=' + sha;
  const response = await fetch('https://api.github.com/repos/' + repo + '/' + endpoint, {
    headers: { 'User-Agent': 'TreeFerry-public-case-replay', Accept: 'application/vnd.github+json' },
    redirect: 'error', signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error('GitHub HTTP ' + response.status + ' for ' + repo + '. Check network or rate limits.');
  const data = await response.json();
  if (!recursive) return data.filter(row => row.type === 'file').map(row => row.path);
  if (data.truncated) throw new Error('Truncated GitHub tree for ' + repo);
  return data.tree.filter(row => row.type !== 'tree').map(row => row.path);
}

async function replay() {
  const [mode, dir] = process.argv.slice(2);
  if (!((mode === '--from' && dir) || mode === '--online')) {
    console.error('Usage: node scripts/replay.mjs --online   OR   --from <manifest directory>');
    return 2;
  }
  for (const [key, repo, sha, expectedEntries, rule, expectedErrors] of samples) {
    const paths = mode === '--online' ? await publicNames(repo, sha) : parseList(await readFile(join(dir, key + '.txt'), 'utf8'));
    const { findings, summary } = audit(paths);
    console.log(repo, sha.slice(0, 10), summary.entries, 'entries,', summary.errors, 'errors,', summary.warnings, 'warnings');
    assert.equal(summary.entries, expectedEntries);
    assert.deepEqual(findings.map(item => item.rule), Array(expectedErrors).fill(rule));
    for (const item of findings) console.log('  ' + item.rule, item.paths.join(' ↔ '));
  }
  return 0;
}
try { process.exitCode = await replay(); }
catch (error) {
  console.error(error.message);
  if (error.cause?.message) console.error(error.cause.message);
  process.exitCode = 1;
}
