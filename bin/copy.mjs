#!/usr/bin/env node
// Explicit, separate writer. The scanner and standalone Skill remain read-only.
import { parseArgs } from 'node:util';
import { openAsBlob } from 'node:fs';
import { writeFile, stat } from 'node:fs/promises';
import { copyZip } from '../src/copy.mjs';
import { displayPath, problem } from '../src/rules.mjs';

const usage = [
  'node bin/copy.mjs --zip INPUT.zip --out NEW.zip [--encoding auto|utf8|cp437|gb18030]',
  'node bin/copy.mjs --zip INPUT.zip --plan treeferry-plan.json --out NEW.zip',
  '',
  'Use only with the original ZIP and its own exported TreeFerry JSON proposal.',
  'Copies stored or Deflate data without extraction. Omits comments and extra fields.',
  'Existing files are never replaced. Rebuild signed packages from source.',
  '仅配合同一份普通 ZIP 与它导出的 JSON 试改方案使用。保留压缩数据，去除注释和扩展字段。',
  '输出必须是新文件。签名包请从源文件重建。'
].join('\n');

async function ordinaryFile(path) {
  if (!(await stat(path)).isFile()) throw problem('Expected a regular file.', '请选择普通文件。');
  return openAsBlob(path);
}

async function proposal(file) {
  const invalid = () => problem('Choose the JSON rename proposal exported for this ZIP.',
    '请选择当前 ZIP 导出的 JSON 试改方案。');
  const input = await ordinaryFile(file);
  if (input.size > 8 * 1024 * 1024) throw problem('Proposal exceeds 8 MiB.', '试改方案超过 8 MiB。');
  let value;
  try { value = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(await input.arrayBuffer())); }
  catch { throw invalid(); }
  const used = value?.zip?.legacyEncodings;
  if (value?.tool !== 'TreeFerry' || value.schema !== 1 || !Number.isInteger(value.prefix) ||
      !Array.isArray(used) || !used.every(x => ['cp437','utf8','gb18030'].includes(x)) ||
      !Number.isSafeInteger(value.summary?.entries) || !Array.isArray(value.plan) || !value.plan.length) {
    throw invalid();
  }
  return {
    expectedCount: value.summary.entries, expectedEncodings: used,
    encoding: used.length === 1 ? used[0] : 'auto', prefix: value.prefix, plan: value.plan
  };
}

let lang = 'en';
async function main() {
  const str = { type: 'string' };
  const { values } = parseArgs({ options: {
    zip: str, out: str, plan: str, lang: str, encoding: str, help: { type: 'boolean', short: 'h' }
  } });
  if (values.help) return console.log(usage);
  lang = values.lang ?? 'en';
  if (!['en','zh'].includes(lang) || !values.zip || !values.out || !/\.zip$/iu.test(values.zip) ||
      !/\.zip$/iu.test(values.out) || values.plan === '' || (values.plan && values.encoding !== undefined)) {
    throw problem(usage, usage);
  }
  const options = values.plan ? await proposal(values.plan) : { encoding: values.encoding };
  const input = await ordinaryFile(values.zip);
  const { blob, renamed, entries } = await copyZip(input, options);
  // Finish reading first. An unavailable or changed input cannot leave a
  // partially read archive at the destination.
  const bytes = new Uint8Array(await blob.arrayBuffer());
  try { await writeFile(values.out, bytes, { flag: 'wx', mode: 0o600 }); }
  catch (e) {
    if (e.code === 'EEXIST') throw problem('Output already exists. Choose a new filename.',
      '输出文件已存在，请选择新的名称。');
    throw e;
  }
  console.log(lang === 'zh'
    ? '已保存 UTF-8 副本。共 ' + entries + ' 条路径，试改影响 ' + renamed + ' 条。未验证文件内容。'
    : 'Saved UTF-8 copy. Entries ' + entries + ', renamed ' + renamed + '. Contents not verified.');
}
main().catch(error => {
  const message = lang === 'zh' && error.zh ? error.zh : error.message;
  console.error('TreeFerry · ' + String(message).split('\n').map(displayPath).join('\n').replaceAll('##[','# #['));
  process.exitCode = 2;
});
