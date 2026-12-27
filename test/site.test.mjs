import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { readFile } from 'node:fs/promises';
import { siteFiles } from '../scripts/site.mjs';
import { VERSION } from '../src/rules.mjs';
import { runDemo, demos } from '../site/demos.mjs';
import { suggestName } from '../src/audit.mjs';
import { readZip } from '../src/zip.mjs';
import { archive, encodingExample, renameExample } from '../scripts/skill-archive.mjs';
import { readProposal } from '../src/proposal.mjs';
import { copyZip } from '../src/copy.mjs';

test('each public example demonstrates one real finding and a working rename', () => {
  for (const key of Object.keys(demos)) {
    const initial = runDemo(key);
    assert.deepEqual(initial.report.findings.map(f => f.rule), [initial.item.rule]);
    assert.equal(runDemo(key, true).report.findings.length, 0);
    assert.deepEqual(runDemo(key), initial);
  }
  for (const key of ['constructor', '__proto__', 'not-a-file', '']) assert.equal(runDemo(key).item, demos.case);
  const { from, rule, entries, name } = demos.time;
  assert.equal(suggestName(from, rule, entries), name);
});

test('the downloadable sample uses the same bytes as the built-in ZIP, separate from the skill', async () => {
  const files = await siteFiles();
  const download = files.get('treeferry-encoding.zip');
  assert.deepEqual(download, encodingExample());
  const zip = new Blob([download]);
  assert.deepEqual((await readZip(zip)).paths, ['╓╨╬─.txt', '目录.txt']);
  assert.deepEqual((await readZip(zip, { encoding: 'gb18030' })).paths, ['中文.txt', '目录.txt']);
  assert.throws(() => archive(new Map([['中文.txt', '']])), /Unexpected release path/u);
  assert.throws(() => archive(new Map([['../fake', '']])), /Unexpected release path/u);
  const skill = await readZip(new Blob([files.get('treeferry-skill.zip')]));
  assert.ok(skill.paths.every(path => path.startsWith('treeferry/')));
});

test('the public one-step plan fits the embedded ZIP and keeps both notes in a copy', async () => {
  const files = await siteFiles();
  const zip = files.get('treeferry-notes.zip');
  assert.deepEqual(zip, renameExample());
  const original = new Blob([zip]);
  const json = new Blob([files.get('treeferry-notes-plan.json')]);
  const embedded = files.get('landing.js').match(/^const examplePlan = (.*);$/mu);
  assert.equal(JSON.parse(embedded[1]), await json.text());
  const options = await readProposal(json, original);
  const copy = await copyZip(original, options);
  assert.equal(copy.renamed, 1);
  assert.deepEqual((await readZip(copy.blob)).paths, ['docs/guide.md','docs/Guide-2.md']);
  await assert.rejects(readProposal(json, new Blob([encodingExample()])), /different ZIP/u);
});

test('download links pin the matching release and keep both same-origin mirrors', async () => {
  const files = await siteFiles();
  for (const [page, prefix] of [['index.html', './'], ['zh/index.html', '../']]) {
    const html = files.get(page);
    const base = 'https://github.com/cjy-cwj/treeferry/releases/download/v' + VERSION + '/';
    for (const name of ['TreeFerry.html', 'treeferry-skill.zip']) {
      assert.equal(html.split('href="' + base + name + '"').length, 2);
      assert.ok(html.includes('href="' + prefix + name + '" download'));
      assert.ok(files.has(name));
    }
    assert.equal(html.split('/releases/download/').length, 3);
    assert.doesNotMatch(html, /(?:src|action)="[^"]*\/releases\/|<link [^>]*\/releases\//u);
  }
});

test('the two public pages link to one self-contained artifact with no third-party resources', async () => {
  const files = await siteFiles();
  const site = 'https://cjy-cwj.github.io/treeferry/';
  const offline = await readFile(new URL('../TreeFerry.html', import.meta.url), 'utf8');
  assert.equal(files.get('TreeFerry.html'), offline.replaceAll('\r\n', '\n'));
  new Script(files.get('landing.js'));
  assert.doesNotMatch(files.get('landing.js'), /fetch\(|XMLHttpRequest|sendBeacon|localStorage|\.innerHTML\s*=/u);
  for (const [page, lang] of [['index.html', 'en'], ['zh/index.html', 'zh']]) {
    const html = files.get(page);
    assert.doesNotMatch(html, /\{\{|\}\}/u);
    assert.ok(html.includes("connect-src 'none'"));
    assert.ok(html.includes('TreeFerry.html#' + lang + '-demo'));
    assert.ok(html.includes('TreeFerry.html#' + lang + '-case'));
    assert.ok(html.includes('TreeFerry.html#' + lang + '-encoding'));
    assert.ok(html.includes('treeferry-encoding.zip" download'));
    assert.ok(html.includes('treeferry-notes.zip" download'));
    assert.ok(html.includes('treeferry-notes-plan.json" download="treeferry-notes-plan.json"'));
    assert.deepEqual([...html.matchAll(/data-case="([^"]+)"/gu)].map(m => m[1]), Object.keys(demos));
    assert.ok(html.includes('id="openExample"'));
    for (const [, attr, value] of html.matchAll(/(href|src)="([^"]+)"/gu)) {
      const url = new URL(value, site + page);
      if (attr === 'src') assert.ok(url.href.startsWith(site));
      if (!url.href.startsWith(site)) {
        assert.ok(url.href.startsWith('https://github.com/cjy-cwj/treeferry'));
        continue;
      }
      const asset = url.pathname.slice('/treeferry/'.length).replace(/(^|\/)$/u, '$1index.html');
      assert.ok(files.has(asset), 'missing ' + asset);
    }
    const image = files.get('preview-' + lang + '.png');
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1280, 640]);
    assert.ok(image.length < 1_000_000);
  }
});
