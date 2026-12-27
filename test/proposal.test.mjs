import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { archive } from '../scripts/skill-archive.mjs';
import { audit, rehearse } from '../src/audit.mjs';
import { readZip } from '../src/zip.mjs';
import { COPY_LIMITS } from '../src/copy.mjs';
import { PLAN_BYTES, bindProposal, readProposal, identifyZip } from '../src/proposal.mjs';

const sample = (other = 'blue.txt', value = 'old') =>
  archive(new Map([['notes.txt', value], [other, 'One']]));
const bytes = sample(), original = new Blob([bytes]);
const input = await readZip(original);
const change = rehearse(input.paths, 'notes.txt', 'minutes.txt');
const report = { ...audit(change.paths), plan: [change.step], zip: input.info };
const saved = await bindProposal(report, original);
const file = new Blob([saved]);
const json = value => new Blob([JSON.stringify(value)]);

test('the saved JSON checks the complete source separately from the paths and plan', async () => {
  const data = JSON.parse(saved);
  assert.equal(data.schema, 2);
  assert.deepEqual(data.sourceZip, { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  assert.equal(report.schema, 1);
  assert.ok(!Object.hasOwn(report, 'sourceZip'));
  const options = await readProposal(file, new File([bytes], 'a-renamed-copy.zip'));
  assert.deepEqual(options.plan, report.plan);
  assert.equal(options.legacy, false);
  assert.equal(options.expectedCount, 2);
});
test('same byte size and entry count do not identify a ZIP, even with the same filenames', async () => {
  for (const replacement of [sample('rose.txt'),sample('blue.txt','new')]) {
    assert.equal(replacement.length, bytes.length);
    await assert.rejects(readProposal(file, new Blob([replacement])), /different ZIP/u);
    await assert.rejects(readProposal(file, new Blob([replacement]), { allowLegacy: true }), /different ZIP/u);
  }
  const badSize = { size: 22, arrayBuffer() { throw Error('unexpected read'); } };
  await assert.rejects(readProposal(file, badSize), /different ZIP/u);
});
test('old JSON is reported explicitly and cannot override an invalid source record', async () => {
  await assert.rejects(readProposal(json(report), original, { allowLegacy: true }), /report/u);
  const bound = JSON.parse(saved);
  delete bound.sourceZip;
  await assert.rejects(readProposal(json(bound), original, { allowLegacy: true }), /original JSON/u);
  await assert.rejects(readProposal(json({ ...bound, schema: 1 }), original, { allowLegacy: true }), /report/u);
  const old = json({ ...report, version: '0.4.0' });
  await assert.rejects(readProposal(old, original), /older plan/u);
  assert.equal((await readProposal(old, original, { allowLegacy: true })).legacy, true);
  for (const sourceZip of [null, {}, { bytes: bytes.length, sha256: 'xyz' }]) {
    for (const schema of [1,2]) await assert.rejects(
      readProposal(json({ ...report, schema, sourceZip }), original, { allowLegacy: true }), /original JSON/u);
  }
});
test('invalid, over-limit and partial inputs are rejected before replacing a plan', async () => {
  const noRead = size => ({ size, arrayBuffer() { throw Error('unexpected read'); } });
  await assert.rejects(identifyZip(noRead(COPY_LIMITS.archive + 1)), /128 MiB/u);
  await assert.rejects(readProposal(noRead(PLAN_BYTES + 1), original), /8 MiB/u);
  const bound = JSON.parse(saved);
  for (const edit of [{ prefix: 260 }, { schema: 3 }, { tool: 'other' }, { plan: [] },
    { zip: { encoding: 'unknown', legacyEncodings: [] } },
    { zip: { encoding: 'auto', legacyEncodings: ['gb18030'] } },
    { zip: { encoding: 'gb18030', legacyEncodings: ['utf8'] } },
    { plan: Array(61).fill(change.step) }, { plan: [{...change.step, affected: 3}] },
    { zip: {legacyEncodings: ['unknown']} }, { summary: {entries: 0} }]) {
    await assert.rejects(readProposal(json({ ...bound, ...edit }), original), /original JSON/u);
  }
  for (const data of ['not json', '[]', Uint8Array.of(0xff, 0x80)])
    await assert.rejects(readProposal(new Blob([data]), original), /original JSON/u);
});
