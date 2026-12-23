import { readFile, writeFile } from 'node:fs/promises';
import { VERSION } from '../src/rules.mjs';

const root = new URL('../', import.meta.url);
const read = async file => (await readFile(new URL(file, root), 'utf8')).replaceAll('\r\n', '\n');

// The offline page embeds two fixed module lists in separate scopes. Fail if a
// new module uses syntax the small, deliberately limited bundler cannot handle.
async function pack(files) {
  const modules = [];
  for (const file of files) {
    const body = (await read(file)).replace(/^import \{ [^\n]+ \} from '[^']+';\n/gmu, '')
      .replace(/^export (?=(?:async )?(?:function|const) )/gmu, '');
    if (/^(?:import|export)\b|<\/script/imu.test(body)) throw new Error('Unsupported syntax in ' + file);
    modules.push('// ' + file + '\n' + body.trim() + '\n');
  }
  return modules.join('\n');
}
const parts = {
  VERSION,
  STYLE: await read('web/style.css'),
  WORKER: await pack(['src/rules.mjs', 'src/audit.mjs', 'src/zip.mjs', 'web/worker.mjs']),
  SAMPLE: JSON.stringify(await read('examples/windows-and-macos.txt')).replaceAll('<', '\\u003c'),
  APP: await pack(['src/rules.mjs', 'src/audit.mjs', 'src/report.mjs', 'web/app.mjs'])
};
const html = (await read('web/page.html')).replace(/@@([A-Z]+)@@/gu, (_, part) => {
  if (!Object.hasOwn(parts, part)) throw new Error('Unknown template slot ' + part);
  return parts[part];
});
const out = new URL('TreeFerry.html', root);
if (process.argv.includes('--check')) {
  if (html !== await read('TreeFerry.html')) {
    console.error('TreeFerry.html is stale. Run node scripts/build.mjs');
    process.exitCode = 1;
  }
} else {
  await writeFile(out, html);
  console.log('Built TreeFerry.html (' + Buffer.byteLength(html) + ' bytes).');
}
