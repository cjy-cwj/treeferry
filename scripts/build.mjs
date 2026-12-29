import { writeFile } from 'node:fs/promises';
import { VERSION } from '../src/rules.mjs';
import { demos } from '../site/demos.mjs';
import { duplicateExample, encodingExample, renameExample } from './skill-archive.mjs';
import { root, read, pack } from './pack.mjs';
const parts = {
  VERSION,
  STYLE: await read('web/style.css'),
  WORKER: await pack(['src/rules.mjs', 'src/audit.mjs', 'src/zip.mjs', 'src/copy.mjs', 'src/proposal.mjs', 'web/worker.mjs']),
  SAMPLE: JSON.stringify(await read('examples/windows-and-macos.txt')).replaceAll('<', '\\u003c'),
  ZIPBYTES: JSON.stringify([...encodingExample()]),
  COPYDEMO: JSON.stringify([...renameExample()]),
  DUPLICATE: JSON.stringify([...duplicateExample()]),
  BEFORE: JSON.stringify(await read('examples/before.txt')).replaceAll('<', '\\u003c'),
  AFTER: JSON.stringify(await read('examples/after.txt')).replaceAll('<', '\\u003c'),
  LESSONS: JSON.stringify(Object.fromEntries(Object.entries(demos).map(([key, demo]) =>
    [key, demo.entries.join('\n')]))).replaceAll('<', '\\u003c'),
  APP: await pack(['src/rules.mjs', 'src/audit.mjs', 'src/report.mjs', 'web/search.mjs', 'web/app.mjs'])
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
