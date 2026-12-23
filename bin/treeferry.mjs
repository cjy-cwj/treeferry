#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { openAsBlob, createReadStream } from 'node:fs';
import { audit, compare, parseList, wrapperPair } from '../src/audit.mjs';
import { gitPaths, decodeUtf8 } from '../src/git.mjs';
import { readZip } from '../src/zip.mjs';
import { exitStatus, renderReport } from '../src/report.mjs';
import { LIMITS, VERSION, displayPath, problem } from '../src/rules.mjs';

const help = 'TreeFerry ' + VERSION + ' — portable paths for Git and ZIP\n\n' + [
  '  treeferry [--repo DIR] [--staged | --ref REV] [--base REV]',
  '  treeferry --zip FILE [--base-zip OLD] [--encoding auto|utf8|cp437|gb18030]',
  '  treeferry --list FILE [--base-list OLD]  (use - for UTF-8 stdin on one side)',
  '',
  '  --staged         inspect the entire Git index, including staged changes (default)',
  '  --ref REV        read a Git tree without checking it out',
  '  --base REV       report only new findings against another complete tree',
  '  --base-zip OLD   compare with an earlier ZIP without extracting either archive',
  '  --base-list OLD  compare with an earlier UTF-8 path list (newline or NUL)',
  '  --align-roots    match children of two distinct enclosing folders, e.g. v1/ and v2/',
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

async function snapshot(path, zip, encoding) {
  return zip ? readZip(await openAsBlob(path), { encoding }) : { paths: await readList(path) };
}
function inspect(input, options) {
  const report = audit(input.paths, options);
  if (input.info) report.zip = input.info;
  return report;
}

let lang = 'en';
async function main() {
  const str = { type: 'string' };
  const { values: opt } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      staged: { type: 'boolean' }, repo: str, ref: str, base: str, list: str, zip: str, prefix: str,
      format: str, 'fail-on': str, lang: str, encoding: str,
      'base-zip': str, 'base-list': str, 'align-roots': { type: 'boolean' }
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
  const input = opt.list ?? opt.zip;
  const earlier = opt['base-list'] ?? opt['base-zip'];
  if (['staged', 'ref', 'list', 'zip'].filter(key => opt[key] !== undefined).length > 1 ||
      (input !== undefined && (opt.base !== undefined || opt.repo !== undefined)) ||
      (earlier !== undefined && input === undefined) ||
      (opt['base-list'] !== undefined && opt['base-zip'] !== undefined) ||
      (opt['align-roots'] && earlier === undefined) ||
      (opt.encoding !== undefined && opt.zip === undefined && opt['base-zip'] === undefined) ||
      (opt.list === '-' && opt['base-list'] === '-')) {
    throw problem('Incompatible options. Pair --zip or --list with one --base-zip or --base-list. Use --base only for Git.',
      '输入方式冲突。--zip 或 --list 只能搭配一个旧版文件，--base 只适用于 Git。标准输入只能用一次。');
  }
  const options = { prefix: Number(prefix) };
  const repo = opt.repo ?? '.';
  let report;
  if (input !== undefined) {
    const current = await snapshot(input, opt.zip !== undefined, opt.encoding);
    report = inspect(current, options);
    if (earlier !== undefined) {
      const previous = await snapshot(earlier, opt['base-zip'] !== undefined, opt.encoding);
      const base = inspect(previous, options);
      const roots = opt['align-roots'] ? wrapperPair(current.paths, previous.paths) : null;
      if (opt['align-roots'] && !roots) {
        throw problem('Each input must have a single enclosing directory and the two names must differ. Otherwise omit --align-roots.',
          '对齐需要两份清单各有一个名称不同的顶层目录。否则请去掉 --align-roots。');
      }
      report = compare(report, base, roots);
    }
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
