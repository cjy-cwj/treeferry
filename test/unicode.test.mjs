import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audit, rehearse } from '../src/audit.mjs';
import { markdown, renderReport, sourceHint, unicodeHints } from '../src/report.mjs';
import { demos } from '../site/demos.mjs';
import { searchKey } from '../web/search.mjs';

const [composed, decomposed] = demos.unicode.entries;

test('both spellings search together but only the selected spelling is renamed', () => {
  const names = Object.freeze([composed, decomposed, 'img/tea.svg']);
  for (const query of [composed, decomposed, 'CAFÉ', 'Cafe', 'FE\u0301.svg']) {
    assert.deepEqual(names.filter(path => searchKey(path).includes(searchKey(query))), [composed, decomposed]);
  }
  assert.notEqual(searchKey('Ａ'), searchKey('A'));
  assert.deepEqual(rehearse(names, decomposed, 'Cafe-alt.svg').paths, [composed, 'img/Cafe-alt.svg', 'img/tea.svg']);
  assert.deepEqual(rehearse(names, composed, 'day.svg').paths, ['img/day.svg', decomposed, 'img/tea.svg']);
});

test('code point hints exclude long shared folders and preserve supplementary characters', () => {
  const prefix = '项目'.repeat(30) + '/🍎/';
  assert.deepEqual(unicodeHints([prefix + composed, prefix + decomposed]), ['U+00E9', 'U+0065 + U+0301']);
  assert.deepEqual(unicodeHints(['가/', '\u1100\u1161/']), ['U+AC00', 'U+1100 + U+1161']);
  assert.deepEqual(unicodeHints(['x🍎z', 'x🍏z']), ['U+1F34E', 'U+1F34F']);
  assert.equal(unicodeHints(['a'.repeat(50), 'b'])[0].split(' + ').length, 8);
  assert.match(unicodeHints(['a'.repeat(50), 'b'])[0], /…$/u);
});

test('readable reports distinguish equivalent spellings without modifying JSON paths', () => {
  for (const suffix of ['', '/']) {
    const report = audit([composed + suffix, decomposed + suffix]);
    assert.equal(report.findings[0].rule, suffix ? 'NORM_DIR' : 'NORM_CLASH');
    for (const lang of ['zh', 'en']) {
      for (const format of ['text', 'markdown', 'github']) {
        const out = renderReport(report, { lang, format });
        assert.match(out, /U\+0065 \+ U\+0301/u);
        assert.match(out, /U\+00E9/u);
      }
    }
    assert.deepEqual(JSON.parse(renderReport(report, { format: 'json' })).findings[0].paths,
      [decomposed + suffix, composed + suffix]);
    assert.doesNotMatch(renderReport(audit(['foo', 'FOO'])), /U\+/u);
  }
});

test('a successful rename still identifies the exact original in the exported plan', () => {
  assert.equal(sourceHint('ascii.txt'), '');
  for (const [from, hint] of [[composed, 'U+00E9'], [decomposed, 'U+0065 + U+0301']]) {
    const { paths, step } = rehearse([composed, decomposed], from, 'Cafe-alt.svg');
    const clean = audit(paths);
    assert.equal(clean.findings.length, 0);
    assert.equal(sourceHint(from), hint);
    assert.ok(markdown({ ...clean, plan: [step] }).includes('[' + hint + '] → "img/Cafe-alt.svg"'));
  }
});
