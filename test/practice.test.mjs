import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { audit, compare, parseList } from '../src/audit.mjs';
import { siteFiles } from '../scripts/site.mjs';
import { attempt, lessonKey, lessonKeys, lessons, listText } from '../site/lessons.mjs';

test('each puzzle offers exactly one successful change from a fresh original list', () => {
  assert.deepEqual(lessonKeys, ['folder', 'bytes', 'duplicate', 'compare']);
  for (const key of lessonKeys) {
    const start = attempt(key);
    assert.equal(start.choice, null);
    assert.equal(start.solved, false);
    assert.equal(start.report.findings.length, 1);
    const tries = start.item.choices.map((choice, index) => {
      const result = attempt(key, index);
      const exported = parseList(listText(result.paths));
      assert.deepEqual(exported, result.paths);
      assert.deepEqual(audit(exported), result.full);
      assert.equal(result.paths.length, start.paths.length);
      assert.equal(result.choice, choice);
      for (const pair of [choice.title, choice.why, start.item.question, start.item.prompt, start.item.name]) {
        assert.ok(pair.length === 2 && pair.every(s => typeof s === 'string' && s.trim()));
      }
      return result;
    });
    assert.equal(tries.filter(t => t.solved).length, 1);
    assert.deepEqual(attempt(key), start);
  }
});

test('changing the folder case alone conflicts on case-insensitive destinations', () => {
  const partial = attempt('folder', 0);
  assert.deepEqual(partial.paths, ['cover', 'Cover/icon.svg']);
  assert.deepEqual(partial.report.findings.map(f => [f.rule, f.platforms]), [['FILE_DIR', ['windows', 'macos']]]);
  assert.deepEqual(attempt('folder', 1).paths, ['cover', 'covers/icon.svg']);
  assert.equal(attempt('folder', 1).solved, true);
});

test('a shorter parent does not change the UTF-8 component limit', () => {
  assert.equal(attempt('bytes').bytes, 256);
  assert.equal(attempt('bytes', 0).bytes, 253);
  const shorter = attempt('bytes', 1);
  assert.equal(shorter.bytes, 256);
  assert.equal(shorter.report.findings[0].rule, 'UTF8_SIZE');
  assert.equal(shorter.report.findings[0].bytes, shorter.bytes);
});

test('a single path rename keeps duplicate entries distinct from a sender repack', () => {
  const together = attempt('duplicate', 0);
  assert.deepEqual(together.paths, ['说明-2.txt', '说明-2.txt']);
  assert.equal(together.report.findings[0].copies, 2);
  assert.equal(together.report.findings[0].rule, 'DUPLICATE');
  assert.deepEqual(attempt('duplicate', 1).paths, ['第一版/说明.txt', '第二版/说明.txt']);
});

test('two exported lists reproduce one existing Windows issue and no new findings', () => {
  const result = attempt('compare', 0);
  const old = audit(parseList(listText(result.item.base)));
  const current = audit(parseList(listText(result.paths)));
  assert.deepEqual(compare(current, old), result.report);
  assert.equal(current.summary.entries - old.summary.entries, 1);
  assert.equal(current.findings[0].rule, 'WIN_CHAR');
  assert.equal(result.report.comparison.ignored, 1);
  assert.equal(result.report.findings.length, 0);
  assert.deepEqual(attempt('compare', 1).report, current);
});

test('lesson links can name only predefined examples and never select the answer', () => {
  for (const key of ['constructor', '__proto__', 'paths=test', 'bytes?name=user', 'toString', 'folder/..', [], null]) {
    assert.equal(lessonKey(key), 'folder');
    assert.deepEqual(attempt(key).paths, lessons.folder.paths);
  }
  for (const index of [-5, '1', 'map', 0.5, 2, NaN, null]) assert.equal(attempt('bytes', index).choice, null);
  const copy = attempt('folder').paths;
  copy[0] = 'changed';
  assert.equal(attempt('folder').paths[0], 'cover');
});

test('both puzzle pages resolve all local links and run with the existing no-connection policy', async () => {
  const files = await siteFiles();
  const base = 'https://cjy-cwj.github.io/treeferry/';
  const script = files.get('practice.js');
  new Script(script);
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|sendBeacon|localStorage|\.innerHTML\s*=/u);
  for (const [dir, other] of [['', 'zh/'], ['zh/', '']]) {
    const page = base + dir + 'practice/';
    const html = files.get(dir + 'practice/index.html');
    const demo = base + 'TreeFerry.html#' + (dir ? 'zh' : 'en') + '-duplicate';
    assert.equal(new URL(html.match(/id="duplicateDemo"[^>]*href="([^"]+)"/u)[1], page).href, demo);
    assert.ok(files.get(dir + 'index.html').includes(demo.slice(base.length)));
    assert.ok(files.get(dir + 'index.html').includes('href="./practice/"'));
    assert.ok(files.get('sitemap.xml').includes('<loc>' + page + '</loc>'));
    assert.doesNotMatch(html, /\{\{|\}\}|\/releases\/|<script(?! defer src=)/u);
    assert.ok(html.includes("connect-src 'none'"));
    assert.ok(html.includes('rel="canonical" href="' + page + '"'));
    assert.equal(new URL(html.match(/id="language" href="([^"]+)"/u)[1], page).href, base + other + 'practice/');
    for (const [, type, value] of html.matchAll(/(href|src)="([^"]+)"/gu)) {
      const url = new URL(value, page);
      if (!url.href.startsWith(base)) {
        assert.equal(type, 'href');
        assert.equal(url.href, 'https://github.com/cjy-cwj/treeferry');
      } else {
        const file = url.pathname.slice('/treeferry/'.length).replace(/(^|\/)$/u, '$1index.html');
        assert.ok(files.has(file), 'missing ' + file);
      }
    }
  }
});
