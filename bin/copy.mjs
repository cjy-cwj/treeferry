#!/usr/bin/env node
// Explicit, separate writer. The scanner and standalone Skill remain read-only.
import { parseArgs } from 'node:util';
import { openAsBlob } from 'node:fs';
import { writeFile, stat } from 'node:fs/promises';
import { copyZip } from '../src/copy.mjs';
import { readProposal } from '../src/proposal.mjs';
import { displayPath, problem } from '../src/rules.mjs';

const usage = [
  'node bin/copy.mjs --zip INPUT.zip --out NEW.zip [--encoding auto|utf8|cp437|gb18030]',
  'node bin/copy.mjs --zip INPUT.zip --plan treeferry-plan.json --out NEW.zip',
  '',
  'Use a JSON file from Reports & plans > Save rename plan with the original ZIP.',
  'Checks the complete ZIP against the saved SHA-256. Review the plan before use.',
  'Copies stored or Deflate data without extraction. Omits comments and extra fields.',
  'Existing files are never replaced. Rebuild signed packages from source.',
  '请使用「报告与方案」中的「保存试改方案」，核对步骤后配合原 ZIP 使用。',
  '程序核对整包 SHA-256。副本保留压缩数据，去除注释和扩展字段。',
  '输出必须是新文件。签名包请从源文件重建。'
].join('\n');

async function ordinaryFile(path) {
  if (!(await stat(path)).isFile()) throw problem('Expected a regular file.', '请选择普通文件。');
  return openAsBlob(path);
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
  const input = await ordinaryFile(values.zip);
  const options = values.plan
    ? await readProposal(await ordinaryFile(values.plan), input)
    : { encoding: values.encoding };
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
