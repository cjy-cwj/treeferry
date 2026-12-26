import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { audit, compare, parseList, rehearse, suggestName } from '../src/audit.mjs';
import { describe, displayPath, RULES } from '../src/rules.mjs';
import { exitStatus, markdown, renderReport } from '../src/report.mjs';

const codes = (paths, opt) => audit(paths, opt).findings.map(i => i.rule);
const sample = name => parseList(readFileSync(new URL('../examples/' + name + '.txt', import.meta.url), 'utf8'));

test('public issue reproductions and corrected manifest', () => {
  const report = audit(sample('windows-and-macos'));
  assert.deepEqual(report.findings.map(i => i.rule), ['NORM_CLASH', 'CASE_CLASH', 'WIN_DEVICE', 'WIN_CHAR', 'CASE_DIR']);
  assert.equal(report.summary.errors, 4);
  assert.equal(report.summary.warnings, 1);
  assert.deepEqual(codes(sample('fixed')), []);
});
test('Windows device names are case-insensitive, including extensions and superscripts', () => {
  for (const name of ['NUL.txt', 'COM¹', 'LPT².bin', 'aux', 'CON .log', 'pRn.data.tmp', 'conout$', 'Lpt9']) {
    assert.deepEqual(codes(['src/' + name + '/file']), ['WIN_DEVICE'], name);
  }
  assert.deepEqual(codes(['COM0', 'COM10', 'conifer', 'x.NUL', 'Auxiliary', '.gitignore', 'com⁴']), []);
});
test('one issue for an invalid parent shared by many children', () => {
  const { findings } = audit(['d/aux/', 'd/aux/A', 'd/aux/B']);
  assert.deepEqual(findings.map(i => i.paths), [['d/aux/']]);
});
test('directory aliases do not hide colliding children', () => {
  assert.deepEqual(codes(['SRC/foo.ts', 'src/FOO.ts', 'src/bar.ts']), ['CASE_CLASH', 'CASE_DIR']);
  assert.deepEqual(codes(['SRC/foo.ts', 'src/bar.ts']), ['CASE_DIR']);
  assert.deepEqual(codes(['Src/', 'Src/foo.ts', 'Src/bar.ts']), []);
});
test('case-sensitive directory, file and implicit folder conflicts have appropriate targets', () => {
  assert.deepEqual(audit(['a', 'a/b']).findings[0].platforms, ['windows', 'macos', 'linux']);
  assert.deepEqual(audit(['A', 'a/b']).findings[0].platforms, ['windows', 'macos']);
  assert.deepEqual(codes(['Foo', 'foo/']), ['FILE_DIR']);
  assert.deepEqual(codes(['file', 'file', 'file']), ['DUPLICATE']);
  assert.equal(audit(['file', 'file', 'file']).findings[0].copies, 3);
});
test('canonical aliases on APFS, including non-Latin and nested names', () => {
  assert.deepEqual(codes(['café.txt', 'cafe\u0301.txt']), ['NORM_CLASH']);
  assert.deepEqual(codes(['가/A', '\u1100\u1161/b']), ['NORM_DIR']);
  assert.deepEqual(codes(['café', 'cafe\u0301/b']), ['FILE_DIR']);
  assert.deepEqual(codes(['1', '①', 'A', 'Ａ']), []);
});
test('Win32 trimming detects aliases at every depth', () => {
  const result = audit(['a./x', 'A/X', 'foo ', 'foo']);
  assert.equal(result.findings.filter(i => i.rule === 'WIN_ALIAS').length, 3);
  assert.equal(result.findings.filter(i => i.rule === 'WIN_TRAILING').length, 2);
});
test('unsupported Windows characters are reported without discarding literal backslashes', () => {
  for (const ch of '<>:"\\|?*\t\x01') {
    const item = audit(['file' + ch + 'x']).findings[0];
    assert.equal(item.rule, 'WIN_CHAR');
    assert.deepEqual(item.characters, [ch]);
  }
});
test('structural paths stay visible and are never silently rewritten', () => {
  for (const path of ['../src/a', '/etc/item', 'a//b', 'a///', './a', 'a/b/..', 'C:note', '\\folder', 'a\0b', '/']) {
    assert.deepEqual(codes([path]), ['RELATIVE']);
    assert.equal(audit([path]).findings[0].paths[0], path);
  }
});
test('UTF-8 byte and UTF-16 unit limits are independent', () => {
  assert.deepEqual(codes(['中'.repeat(85)]), []);
  assert.deepEqual(codes(['中'.repeat(86)]), ['UTF8_SIZE']);
  assert.deepEqual(codes(['🍀'.repeat(64)]), ['UTF8_SIZE']);
  assert.deepEqual(codes(['a'.repeat(256)], { prefix: 0 }), ['WIN_SEGMENT', 'UTF8_SIZE']);
  const path = 'a'.repeat(225) + '🍀';
  assert.deepEqual(codes([path], { prefix: 32 }), []);
  assert.deepEqual(codes([path], { prefix: 33 }), ['WIN_LENGTH']);
  assert.equal(audit([path]).summary.prefixBudget, 32);
});
test('reports are deterministic across input order, including collision groups', () => {
  const input = ['src/A', 'SRC/b', 'src/a', 'SRC/A', 'aux/x', 'aux/y', 'Ｆ', 'F'];
  assert.deepEqual(audit(input), audit(input.reverse()));
});
test('compare ignores unchanged issues and shrunk groups but detects a new alias', () => {
  const old = audit(['aA', 'AA', 'aa', 'aux', 'bad?', 'd', 'd']);
  assert.deepEqual(compare(audit(['aA', 'aa', 'aux', 'd', 'd']), old).findings, []);
  const diff = compare(audit(['aA', 'Aa', 'aux', 'd', 'd', 'd']), old);
  assert.deepEqual(diff.findings.map(i => i.rule), ['CASE_CLASH', 'DUPLICATE']);
  assert.equal(diff.summary.errors, 2);
  assert.equal(diff.comparison.ignored, 1);
  assert.throws(() => compare(audit([], { prefix: 1 }), old));
});
test('rename rehearsal updates exact descendants, leaving original paths intact', () => {
  const original = Object.freeze(['aux/', 'aux/note', 'aux/nested/f', 'aux-more/f', 'AUX/x']);
  const plan = rehearse(original, 'aux/', 'assets');
  assert.deepEqual(plan.paths, ['assets/', 'assets/note', 'assets/nested/f', 'aux-more/f', 'AUX/x']);
  assert.equal(plan.step.affected, 3);
  assert.equal(original[1], 'aux/note');
  assert.equal(rehearse(['a', 'a/f'], 'a', 'b').paths[1], 'a/f');
});
test('rehearsal never silently overwrites another entry', () => {
  for (const name of ['aux', 'same.', '..', 'x/y', 'x\\z', '', 'file', 'already', 'b', 'x?']) {
    assert.throws(() => rehearse(['file', 'already', 'b/c'], 'file', name), name);
  }
  assert.throws(() => rehearse(['a/f', 'b/f'], 'a/', 'b'));
  assert.throws(() => rehearse(['a/b/c', 'x/b'], 'a/', 'x'));
  assert.throws(() => rehearse(['x'], 'y', 'z'));
  assert.deepEqual(rehearse(['a/f', 'A/g'], 'a/', 'A').paths, ['A/f', 'A/g']);
});
test('suggested names are proposals, with extensions preserved', () => {
  assert.equal(suggestName('COM1.txt', 'WIN_DEVICE'), 'file-COM1.txt');
  assert.equal(suggestName('abc.txt', 'CASE_CLASH'), 'abc-2.txt');
  assert.equal(suggestName('docs/aux/', 'WIN_DEVICE'), 'auxiliary');
  assert.equal(suggestName('d/a?.txt', 'WIN_CHAR'), 'a.txt');
  assert.equal(suggestName('d/con?.txt', 'WIN_CHAR'), 'file-con.txt');
});
test('a suggested replacement avoids occupied sibling names and inferred folders', () => {
  const from = 'work/截图 14:30.png';
  const base = 'work/截图 14-30';
  const paths = [from, base + '.png', base + '-2.PNG', base + '-3.png/item', 'other/截图 14-30-4.png'];
  const proposal = suggestName(from, 'WIN_CHAR', paths);
  assert.equal(proposal, '截图 14-30-4.png');
  assert.equal(audit(rehearse(paths, from, proposal).paths).summary.errors, 0);
  assert.throws(() => rehearse(paths, from, '截图 14-30.png'), /occupied/u);
  assert.equal(suggestName('x/aux/', 'WIN_DEVICE', ['x/aux/a', 'x/auxiliary/b']), 'auxiliary-2');
  assert.equal(suggestName('Café?.svg', 'WIN_CHAR', ['Cafe\u0301.svg']), 'Café-2.svg');
  assert.equal(suggestName('Photo.JPG', 'CASE_CLASH', ['photo.jpg', 'photo-2.jpg.']), 'Photo-3.JPG');
});
test('rename suggestions account for equivalent parents at every depth', () => {
  const from = 'Pics/Café/截图 14:30.png';
  const paths = [from, 'pics/Café/截图 14-30.png', 'Pics/Cafe\u0301/截图 14-30-2.PNG',
    'Pics./Café/截图 14-30-3.png/note', 'Pics/Café-old/截图 14-30-4.png',
    'Pics/Café/sub/截图 14-30-4.png', 'Pics/截图 14-30-4.png'];
  const proposal = suggestName(from, 'WIN_CHAR', paths);
  assert.equal(proposal, '截图 14-30-4.png');
  const next = rehearse(paths, from, proposal).paths;
  assert.deepEqual(compare(audit(next), audit(paths)).findings, []);
  assert.equal(suggestName('d/aux/', 'WIN_DEVICE', ['d/aux/file', 'D/auxiliary/data']), 'auxiliary-2');
});
test('shortening a long name skips occupied files and inferred directories', () => {
  for (const [char, length, rule] of [['x', 256, 'WIN_SEGMENT'], ['图', 86, 'UTF8_SIZE'], ['y', 230, 'WIN_LENGTH']]) {
    const from = char.repeat(length) + '.txt';
    const stem = char.repeat(char === '图' ? 10 : 30);
    const paths = [from, stem + '.TXT', stem + '-2.txt/note'];
    const proposal = suggestName(from, rule, paths);
    assert.equal(proposal, stem + '-3.txt');
    assert.equal(audit(rehearse(paths, from, proposal).paths).findings.length, 0);
  }
});
test('cutting a filename cannot expose a reserved name, trailing dot or space', () => {
  for (const [from, code, prefix] of [['CONabc.txt', 'WIN_LENGTH', 250],
    ['x'.repeat(29) + '. ' + 'x'.repeat(240), 'WIN_SEGMENT', 32],
    ['y'.repeat(29) + ' ' + 'y'.repeat(240), 'UTF8_SIZE', 32],
    ['z'.repeat(179) + '.' + 'q'.repeat(20) + '?', 'WIN_CHAR', 32]]) {
    const proposal = suggestName(from, code, [from]);
    assert.ok(proposal.length < from.length);
    assert.equal(audit(rehearse([from], from, proposal).paths, { prefix }).findings.length, 0);
  }
});
test('long-path suggestions never lengthen an already short component', () => {
  assert.equal(suggestName('a.txt', 'WIN_LENGTH', ['a.txt']), '');
  assert.equal(suggestName('ab', 'WIN_LENGTH', ['ab', 'a']), '');
  assert.equal(suggestName('.a', 'WIN_LENGTH', ['.a']), '');
  assert.equal(suggestName('ab/', 'WIN_LENGTH', ['ab/file', 'a/other']), '');
  assert.equal(suggestName('ab/', 'WIN_LENGTH', ['ab/file']), 'a');
});
test('removing a final invalid symbol cannot leave a dot or trailing space', () => {
  for (const [from, expected] of [['.<', 'file-3'], ['a <', 'a']]) {
    const paths = [from, 'file', 'FILE-2/info'];
    const proposal = suggestName(from, 'WIN_CHAR', paths);
    assert.equal(proposal, expected);
    assert.equal(audit(rehearse(paths, from, proposal).paths).findings.length, 0);
  }
});
test('line lists preserve spaces and NUL lists preserve newlines', () => {
  assert.deepEqual(parseList('\ufeffa\r\nb \r\n\n'), ['a', 'b ']);
  assert.deepEqual(parseList('ab\ncd\0ef \0'), ['ab\ncd', 'ef ']);
  assert.deepEqual(parseList(''), []);
  assert.throws(() => parseList('foo\0\0bar\0'));
});
test('invalid and over-budget inputs fail explicitly', () => {
  for (const inputs of [[''], ['\ud800'], [1], ['a'.repeat(4097)], ['a/'.repeat(129)], Array(100001).fill('a')]) {
    assert.throws(() => audit(inputs));
  }
  for (const prefix of [2.5, 260, -1, 'x', NaN]) assert.throws(() => audit(['a'], { prefix }));
});
test('large case groups stay grouped, not pairwise', () => {
  const names = Array.from({ length: 4096 }, (_, n) => n.toString(2).padStart(12, '0').replaceAll('0', 'A').replaceAll('1', 'a'));
  const { findings } = audit(names);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].paths.length, names.length);
});
test('all rules have two complete messages', () => {
  for (const code of Object.keys(RULES)) {
    for (const lang of ['en', 'zh']) {
      for (const value of Object.values(describe(code, lang))) assert.ok(value.length > 3);
    }
  }
});
test('reports expose control characters and preserve exact machine-readable paths', () => {
  const raw = 'a\n::warning::x\u202e?';
  const report = audit([raw]);
  const md = markdown(report);
  assert.ok(md.includes('u{202E}'));
  assert.ok(!md.includes('\n::warning::'));
  assert.equal(JSON.parse(renderReport(report, { format: 'json' })).findings[0].paths[0], raw);
  assert.equal(displayPath('sp  /a '), 'sp␠␠/a␠');
  const out = renderReport(audit(['p,:%?']), { format: 'github' });
  assert.match(out, /file=p%2C%3A%25\?/u);
  assert.equal(renderReport(report, { format: 'github' }).split('\n').filter(line => line.startsWith('::')).length, 1);
});
test('English summaries count single entries, findings and warnings correctly', () => {
  assert.ok(markdown(audit(['AUX'])).includes('1 entry, 1 error, 0 warnings'));
  assert.ok(markdown(audit(['A/x', 'a/y'])).includes('2 entries, 0 errors, 1 warning'));
  const one = audit(['CON']);
  assert.ok(markdown(compare(one, one)).includes('Skipped 1 existing finding\n'));
});
test('exit thresholds distinguish warnings and errors', () => {
  const warn = audit(['a/B', 'A/c']);
  assert.equal(exitStatus(warn), 0);
  assert.equal(exitStatus(warn, 'warning'), 1);
  assert.equal(exitStatus(audit(['aux'])), 1);
  assert.equal(exitStatus(audit(['aux']), 'never'), 0);
});
