import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { planRelease, publish } from '../scripts/release.mjs';

const env = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'cjy-cwj/treeferry', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_ACTOR: 'cjy-cwj', GITHUB_TRIGGERING_ACTOR: 'cjy-cwj', GITHUB_RUN_ATTEMPT: '1',
  GITHUB_REF: 'refs/heads/main', GITHUB_SHA: 'a'.repeat(40), PUBLISH_TAG: 'v1.0.0', GH_TOKEN: 'test-token'
};
const files = new Map([
  ['TreeFerry.html', '<p>演示</p>'], ['treeferry-skill.zip', Buffer.from([0, 128, 255])],
  ['other.zip', 'ignore']
]);

function plan(v = '1.0.0') {
  return planRelease(v, v, '# Changes\n\n## ' + v + '\n\nNew.\n\n### 中文\n\n新增。\n\n## 0.9.0\nOld.', files);
}

// In-memory GitHub endpoints. No network, real files or account credentials.
function fixture() {
  const root = '/repos/' + env.GITHUB_REPOSITORY;
  const state = { releases: [], writes: [], head: env.GITHUB_SHA, tag: null };
  const respond = (value, status = 200) => Response.json(value, { status });
  state.send = async (url, { method, headers, body, redirect }) => {
    assert.equal(redirect, 'error');
    assert.equal(headers.Authorization, 'Bearer test-token');
    const { origin, pathname, searchParams } = new URL(url);
    assert.ok(pathname.startsWith(root + '/'));
    const path = pathname.slice(root.length);
    const upload = path === '/releases/42/assets';
    assert.equal(origin, upload ? 'https://uploads.github.com' : 'https://api.github.com');
    if (method !== 'GET') state.writes.push(method + ' ' + path);
    if (method === 'GET' && path === '/git/ref/heads/main') return respond({ object: { sha: state.head } });
    if (method === 'GET' && path === '/git/ref/tags/v1.0.0') {
      return state.tag ? respond({ object: { sha: state.tag } }) : respond({}, 404);
    }
    if (method === 'GET' && path === '/releases') {
      const start = (Number(searchParams.get('page')) - 1) * 100;
      return respond(state.releases.slice(start, start + 100));
    }
    if (method === 'POST' && path === '/releases') {
      const input = JSON.parse(body);
      assert.equal(input.draft, true);
      assert.equal(input.target_commitish, env.GITHUB_SHA);
      assert.equal(input.tag_name, env.PUBLISH_TAG);
      state.release = { ...input, id: 42, assets: [],
        upload_url: 'https://uploads.github.com' + root + '/releases/42/assets{?name,label}' };
      state.releases.push(state.release);
      return respond(state.release, 201);
    }
    if (upload && method === 'POST') {
      const name = searchParams.get('name');
      assert.equal(headers['Content-Type'], name.endsWith('.zip') ? 'application/zip' : 'text/html');
      assert.deepEqual(body, Buffer.from(files.get(name)));
      if (state.fail === name) return respond({ message: 'test-token' }, 502);
      const file = { name, size: body.length, digest: 'sha256:' + createHash('sha256').update(body).digest('hex'),
        state: 'uploaded' };
      state.release.assets.push(file);
      state.afterUpload?.(file);
      return respond(file, 201);
    }
    if (method === 'GET' && path === '/releases/42') return respond(state.release);
    if (method === 'PATCH' && path === '/releases/42') {
      assert.deepEqual(JSON.parse(body), { draft: false, make_latest: 'true' });
      assert.deepEqual(state.release.assets.map(a => a.name), ['TreeFerry.html', 'treeferry-skill.zip']);
      state.release.draft = false;
      state.tag = state.release.target_commitish;
      return respond(state.release);
    }
    assert.fail('Unexpected request ' + method + ' ' + url);
  };
  return state;
}

test('release notes, byte sizes and hashes describe only the approved files', () => {
  const p = plan();
  assert.equal(p.notes, 'New.\n\n### 中文\n\n新增。');
  assert.equal(p.assets.length, 2);
  assert.match(p.table, /TreeFerry\.html` \| 13 \| `[a-f0-9]{64}`/u);
  assert.doesNotMatch(p.table, /other/u);
  assert.throws(() => plan('1.0.0-rc.1'), /stable/u);
  assert.throws(() => plan('1.00.0'), /stable/u);
  assert.throws(() => planRelease('1.0.0', '1.0.1', '', files), /matching/u);
  assert.throws(() => planRelease('1.0.0', '1.0.0', '## 0.9.0\nOld.', files), /CHANGELOG/u);
});

test('invalid contexts, missing input, historical releases and mismatched tags stop before any network calls', async () => {
  let calls = 0;
  const send = () => { calls++; };
  for (const entry of [
    { GITHUB_ACTIONS: '' }, { GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REF: 'refs/heads/other' }, { GITHUB_REPOSITORY: 'fork/treeferry' }, { GITHUB_ACTOR: 'guest' },
    { GITHUB_TRIGGERING_ACTOR: 'guest' }, { GITHUB_RUN_ATTEMPT: '2' }, { PUBLISH_TAG: '' },
    { PUBLISH_TAG: 'v1.0.1' }, { GITHUB_SHA: 'main' }, { GH_TOKEN: '' }
  ]) await assert.rejects(publish(plan(), { ...env, ...entry }, send), /owner|commit|exact|token/u);
  for (const v of ['0.5.0', '0.6.0']) {
    await assert.rejects(publish(plan(v), { ...env, PUBLISH_TAG: 'v' + v }, send), /excluded/u);
  }
  assert.equal(calls, 0);
});

test('a new stable version is published from its exact commit after both digests match', async () => {
  const f = fixture();
  f.releases.push({ tag_name: 'v0.9.10', draft: false }, { tag_name: 'v0.6.0', draft: true });
  assert.equal(await publish(plan(), env, f.send), 'https://github.com/cjy-cwj/treeferry/releases/tag/v1.0.0');
  assert.equal(f.release.draft, false);
  assert.equal(f.releases[1].draft, true);
  assert.ok(f.release.body.includes(plan().table));
  assert.deepEqual(f.writes, ['POST /releases', 'POST /releases/42/assets', 'POST /releases/42/assets', 'PATCH /releases/42']);
  await assert.rejects(publish(plan(), env, f.send), /tag already exists/u);
  assert.equal(f.writes.length, 4);
});

test('a failed second upload leaves a draft, then a fresh run resumes only the missing file', async () => {
  const f = fixture();
  f.fail = 'treeferry-skill.zip';
  await assert.rejects(publish(plan(), env, f.send), error => /HTTP 502/u.test(error.message) && !error.message.includes(env.GH_TOKEN));
  assert.ok(f.release.draft);
  assert.equal(f.release.assets.length, 1);
  f.fail = null;
  f.writes.length = 0;
  await publish(plan(), env, f.send);
  assert.deepEqual(f.writes, ['POST /releases/42/assets', 'PATCH /releases/42']);
});

test('a conflicting draft, a newer release on a later page or stale refs prevent writes', async () => {
  for (const setup of [
    f => { f.head = 'b'.repeat(40); },
    f => { f.tag = env.GITHUB_SHA; },
    f => { f.releases.push({ id: 7, tag_name: 'v1.0.0', draft: true }); },
    f => { f.releases = Array(100).fill({ tag_name: 'v0.9.5' }).concat({ tag_name: 'v10.0.0' }); }
  ]) {
    const f = fixture();
    setup(f);
    await assert.rejects(publish(plan(), env, f.send), /moved|exists|Conflicting/u);
    assert.deepEqual(f.writes, []);
  }
});

test('recheck the draft, tag and main after upload, before making anything public', async () => {
  for (const change of [
    (f, a) => { a.size++; }, (f, a) => { a.digest = null; }, (f, a) => { a.state = 'starter'; },
    f => { f.release.assets.push({ name: 'unknown' }); }, f => { f.release.assets.pop(); },
    f => { f.release.body = 'edited'; }, f => { f.head = 'c'.repeat(40); }, f => { f.tag = env.GITHUB_SHA; }
  ]) {
    const f = fixture();
    f.afterUpload = a => change(f, a);
    await assert.rejects(publish(plan(), env, f.send), /unverified|Missing|Conflicting|moved|exists/u);
    assert.ok(f.release.draft);
    assert.ok(!f.writes.includes('PATCH /releases/42'));
  }
});
