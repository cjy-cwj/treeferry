import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { VERSION } from '../src/rules.mjs';
import { pack, read, root } from './pack.mjs';
import { checkSkill, skillSources } from './build-skill.mjs';
import { archive, encodingExample, renameExample } from './skill-archive.mjs';
import { audit, rehearse } from '../src/audit.mjs';
import { readZip } from '../src/zip.mjs';
import { bindProposal } from '../src/proposal.mjs';

const base = 'https://cjy-cwj.github.io/treeferry/';
const repo = 'https://github.com/cjy-cwj/treeferry';
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

// Use an allowlist: never copy the working directory, reports or local archives.
export async function siteFiles() {
  await checkSkill();
  const standalone = new Map();
  for (const [name, data] of await skillSources()) standalone.set('treeferry/' + name, data);
  for (const name of ['SKILL.md', 'agents/openai.yaml']) standalone.set('treeferry/' + name, await read('skills/treeferry/' + name));
  const template = await read('site/index.html');
  const practice = await read('site/practice.html');
  const translations = JSON.parse(await read('site/content.json'));
  const core = ['src/rules.mjs', 'src/audit.mjs'];
  const js = await pack([...core, 'site/demos.mjs', 'site/landing.mjs']);
  const workshop = await pack([...core, 'site/lessons.mjs', 'site/practice.mjs']);
  const notes = renameExample();
  const original = new Blob([notes]);
  const { paths, info } = await readZip(original);
  const renamed = rehearse(paths, 'docs/Guide.md', 'Guide-2.md');
  const plan = await bindProposal({ ...audit(renamed.paths), zip: info, plan: [renamed.step] }, original);
  const files = new Map([
    ['.nojekyll', ''],
    ['TreeFerry.html', await read('TreeFerry.html')],
    ['treeferry-skill.zip', archive(standalone)],
    ['treeferry-encoding.zip', encodingExample()],
    ['treeferry-notes.zip', notes],
    ['treeferry-notes-plan.json', plan],
    ['LICENSE', await read('LICENSE')],
    ['landing.css', await read('site/landing.css')],
    ['landing.js', "(() => {\n'use strict';\nconst examplePlan = " + JSON.stringify(plan) + ';\n' + js + '})();\n'],
    ['practice.css', await read('site/practice.css')],
    ['practice.js', "(() => {\n'use strict';\n" + workshop + '})();\n'],
    ['mark.svg', await read('site/mark.svg')],
    ['sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      ['', 'zh/', 'practice/', 'zh/practice/'].map(path => '<url><loc>' + base + path + '</loc></url>').join('') + '</urlset>\n']
  ]);
  for (const lang of ['en', 'zh']) {
    const zh = lang === 'zh';
    const page = zh ? 'zh/' : '';
    const values = {
      ...translations[lang], repo, base, lang, version: VERSION,
      release: repo + '/releases/download/v' + VERSION + '/',
      locale: zh ? 'zh-CN' : 'en', dir: zh ? '../' : './', canonical: base + page,
      otherLang: zh ? 'en' : 'zh-CN', otherUrl: zh ? '../' : './zh/', otherLabel: zh ? 'English' : '简体中文',
      feedback: repo + '/issues/new?template=path-report.md',
      cases: repo + '/blob/main/docs/cases.md', workflow: repo + '/blob/main/examples/pull-request.yml',
      readme: repo + (zh ? '/blob/main/README.zh-CN.md' : '#readme')
    };
    const render = source => source.replace(/\{\{(\w+)\}\}/gu, (_, key) => {
      if (!Object.hasOwn(values, key)) throw new Error('Missing site string ' + lang + ' / ' + key);
      return escape(values[key]);
    });
    files.set(page + 'index.html', render(template));
    files.set(page + 'practice/index.html', render(practice));
    const image = 'preview-' + lang + '.png';
    files.set(image, await readFile(new URL('site/' + image, root)));
  }
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = await siteFiles();
  const out = new URL('dist/', root);
  for (const sub of ['practice/', 'zh/practice/']) await mkdir(new URL(sub, out), { recursive: true });
  for (const [name, content] of files) await writeFile(new URL(name, out), content);
  console.log('Wrote ' + files.size + ' public files to dist/.');
}
