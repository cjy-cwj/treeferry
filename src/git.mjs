import { execFileSync } from 'node:child_process';
import { LIMITS, problem } from './rules.mjs';

export function decodeUtf8(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw problem('Expected UTF-8 paths. Re-encode the list or rename non-UTF-8 paths.',
    '遇到非 UTF-8 路径，请转换清单编码或修正路径。'); }
}

function git(repo, args) {
  try {
    return execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], {
      cwd: repo, maxBuffer: LIMITS.listBytes, windowsHide: true, timeout: 60_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' }
    });
  } catch (e) {
    if (e.code === 'ENOBUFS') throw problem('Git output exceeds 32 MiB.', 'Git 输出超过 32 MiB。');
    if (e.code === 'ENOENT') throw problem('Check the Git installation and the repository directory.', '请检查 Git 安装和仓库目录。');
    throw problem('Git could not read this repository or revision. Check the path, fetch depth and revision.',
      'Git 无法读取仓库或版本，请检查目录、克隆深度和版本是否存在。');
  }
}

export function gitPaths(repo, ref) {
  let output;
  if (ref !== undefined) {
    if (!ref || ref.startsWith('-') || /[\x00-\x1f]/u.test(ref)) throw problem('Invalid Git revision.', 'Git 版本名无效。');
    const tree = git(repo, ['rev-parse', '--verify', '--end-of-options', ref + '^{tree}']).toString('ascii').trim();
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(tree)) throw problem('No unique Git tree.', '无法确定唯一的 Git 目录树。');
    output = git(repo, ['ls-tree', '--full-tree', '-r', '-z', '--name-only', tree, '--']);
  } else {
    output = git(repo, ['ls-files', '--full-name', '--stage', '-z', '--', ':/']);
  }
  const rows = decodeUtf8(output).split('\0', LIMITS.entries + 2);
  if (rows.length > LIMITS.entries + 1) throw problem('Git index or tree exceeds 100,000 entries.', 'Git 清单超过 100,000 条。');
  if (rows.pop() !== '') throw problem('Truncated Git output.', 'Git 输出不完整。');
  if (ref !== undefined) return rows;
  return rows.map(row => {
    const tab = row.indexOf('\t');
    if (tab === -1 || !row.slice(0, tab).endsWith(' 0')) {
      throw problem('Resolve unmerged Git entries before scanning the index.', '请先解决暂存区中的 Git 合并冲突。');
    }
    return row.slice(tab + 1);
  });
}
