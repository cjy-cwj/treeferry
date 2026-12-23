#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { openAsBlob, createReadStream } from 'node:fs';
import { audit, compare, parseList } from '../src/audit.mjs';
import { gitPaths, decodeUtf8 } from '../src/git.mjs';
import { readZip } from '../src/zip.mjs';
import { exitStatus, renderReport } from '../src/report.mjs';
import { LIMITS, VERSION, displayPath, problem } from '../src/rules.mjs';

const help = 'TreeFerry ' + VERSION + ' — portable paths for Git and ZIP\n\n' + [
  '  treeferry [--repo DIR] [--staged | --ref REV] [--base REV]',
  '  treeferry --zip FILE [--encoding auto|utf8|cp437|gb18030]',
  '  treeferry --list FILE  (use - for UTF-8 stdin, newline or NUL separated)',
  '',
  '  --staged         inspect the entire Git index, including staged changes (default)',
  '  --ref REV        read a Git tree without checking it out',
  '  --base REV       report only new findings against another complete tree',
  '  --prefix N       UTF-16 units reserved for the target root, including slash (default 32)',
  '  --format FORMAT  text (default), json, markdown, github',
  '  --fail-on LEVEL  error (default), warning, never',
  '  --lang LANG      en (default), zh',
  '  -h, --help       show help',
  '  -v, --version    print version',
  '',
  'Exit codes: 0 below threshold, 1 findings, 2 input or usage error.',
  'No extraction, working-tree edits, or uploads. Reports can contain private paths.'
].join('\n');

async function readList(file) {
  const stream = file === '-' ? process.stdin : createReadStream(file);
  const chunks = [];
  let len = 0;
  for await (const chunk of stream) {
    len += chunk.length;
    if (len > LIMITS.listBytes) throw problem('List exceeds 32 MiB.', '清单超过 32 MiB。');
    chunks.push(chunk);
  }
  return parseList(decodeUtf8(Buffer.concat(chunks)));
}

let lang = 'en';
async function main() {
  const str = { type: 'string' };
  const { values: opt } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      staged: { type: 'boolean' }, repo: str, ref: str, base: str, list: str, zip: str, prefix: str,
      format: str, 'fail-on': str, lang: str, encoding: str
    },
    strict: true, allowPositionals: false
  });
  if (opt.help || opt.version) { console.log(opt.help ? help : VERSION); return 0; }
  lang = opt.lang ?? 'en';
  const prefix = opt.prefix ?? '32';
  const format = opt.format ?? 'text';
  const failOn = opt['fail-on'] ?? 'error';
  if (!['en', 'zh'].includes(lang) || !['json', 'text', 'markdown', 'github'].includes(format) ||
      !['error', 'warning', 'never'].includes(failOn) || !/^[0-9]{1,3}$/u.test(prefix) || Number(prefix) > 259) {
    throw problem('Invalid option value. Run --help.', '选项值无效，使用 --help 查看说明。');
  }
  if (['staged', 'ref', 'list', 'zip'].filter(key => opt[key] !== undefined).length > 1 ||
      ((opt.list !== undefined || opt.zip !== undefined) && (opt.base !== undefined || opt.repo !== undefined)) ||
      (opt.encoding !== undefined && opt.zip === undefined)) {
    throw problem('Incompatible options. Choose one source. --base and --repo require Git.', '输入方式冲突。--base 和 --repo 只适用于 Git。');
  }
  const options = { prefix: Number(prefix) };
  const repo = opt.repo ?? '.';
  let report;
  if (opt.zip !== undefined) {
    const { paths, info } = await readZip(await openAsBlob(opt.zip), { encoding: opt.encoding });
    report = { ...audit(paths, options), zip: info };
  } else if (opt.list !== undefined) {
    report = audit(await readList(opt.list), options);
  } else {
    report = audit(gitPaths(repo, opt.ref), options);
    if (opt.base !== undefined) report = compare(report, audit(gitPaths(repo, opt.base), options));
  }
  process.stdout.write(renderReport(report, { format, lang }));
  return exitStatus(report, failOn);
}

try { process.exitCode = await main(); }
catch (err) {
  const message = lang === 'zh' && err.zh ? err.zh : err.message;
  console.error('TreeFerry · ' + displayPath(String(message)).replaceAll('##[', '# #['));
  process.exitCode = 2;
}
