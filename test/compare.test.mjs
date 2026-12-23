import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audit, compare, wrapperPair } from '../src/audit.mjs';

test('only offer alignment for different, unambiguous enclosing directories', () => {
  assert.deepEqual(wrapperPair(['b/子目录/文件'], ['a/', 'a/x']), { before: 'a/', after: 'b/' });
  for (const bad of [
    [], ['b/'], ['b', 'b/x'], ['b/x', 'c/x'], ['b/../x'], ['../file'],
    ['/b/x'], ['b//x'], ['b/x//'], ['a/doc'], ['b/./y'], ['C:/temp']
  ]) assert.equal(wrapperPair(bad, ['a/x']), null, JSON.stringify(bad));
});

test('alignment preserves newly invalid root names and actual path lengths', () => {
  const prior = ['v1/aux/a', 'v1/z'];
  const current = ['CON/aux/a', 'CON/z'];
  const delta = compare(audit(current), audit(prior), wrapperPair(current, prior));
  assert.deepEqual(delta.findings.map(issue => issue.paths), [['CON/']]);
  const longer = ['a-much-longer-directory/z'];
  const length = compare(audit(longer, { prefix: 246 }), audit(prior, { prefix: 246 }), wrapperPair(longer, prior));
  assert.deepEqual(length.findings.map(f => f.rule), ['WIN_LENGTH']);
});

test('growing an earlier collision group or a repeated entry is still a regression', () => {
  const earlier = ['old/A', 'old/a', 'old/x', 'old/x'];
  const latest = ['new/A', 'new/a', 'new/x', 'new/x', 'new/x'];
  const original = audit(earlier);
  const changed = compare(audit(latest), original, wrapperPair(latest, earlier));
  assert.equal(changed.comparison.ignored, 1);
  assert.equal(changed.findings[0].copies, 3);
  assert.deepEqual(original, audit(earlier));
  const names = ['v1/Test', 'v1/TEST'];
  const expanded = ['v2/Test', 'v2/TEST', 'v2/test'];
  assert.equal(compare(audit(expanded), audit(names), wrapperPair(expanded, names)).findings[0].paths.length, 3);
});
