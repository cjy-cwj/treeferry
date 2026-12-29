import { createHash } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { VERSION } from '../src/rules.mjs';
import { read } from './pack.mjs';
import { siteFiles } from './site.mjs';

const repo = 'cjy-cwj/treeferry';
const api = 'https://api.github.com/repos/' + repo;
const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
const types = new Map([
  ['TreeFerry.html', 'text/html'],
  ['treeferry-skill.zip', 'application/zip']
]);

function check(ok, message) {
  if (!ok) throw Error(message);
}

function newer(left, right) {
  const a = left.slice(1).split('.').map(BigInt);
  const b = right.slice(1).split('.').map(BigInt);
  const i = a.findIndex((n, j) => n !== b[j]);
  return i >= 0 && a[i] > b[i];
}

export function planRelease(version, packageVersion, changelog, files) {
  const tag = 'v' + version;
  check(stable.test(tag) && version === packageVersion, 'Expected matching stable versions in package.json and rules.mjs.');
  const section = changelog.split(/^## /mu)[1] || '';
  const [heading, ...lines] = section.split('\n');
  const notes = lines.join('\n').trim();
  check(heading.trim() === version && notes, 'The first CHANGELOG.md section must describe this version.');
  const assets = [...types].map(([name, type]) => {
    const data = Buffer.from(files.get(name));
    check(data.length, 'Empty asset ' + name);
    const hash = createHash('sha256').update(data).digest('hex');
    return { name, type, data, hash };
  });
  const table = ['| File | Bytes | SHA-256 |', '| --- | ---: | --- |',
    ...assets.map(a => '| `' + a.name + '` | ' + a.data.length + ' | `' + a.hash + '` |')].join('\n');
  return { tag, name: 'TreeFerry ' + version, notes, assets, table };
}

export function requireRequest(plan, env) {
  const owner = repo.split('/')[0];
  check(env.GITHUB_ACTIONS === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REPOSITORY === repo && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_ACTOR === owner && env.GITHUB_TRIGGERING_ACTOR === owner && env.GITHUB_RUN_ATTEMPT === '1',
  'Only the owner can start a fresh manual release on main.');
  check(/^[0-9a-f]{40}$/u.test(env.GITHUB_SHA), 'Missing checkout commit.');
  check(env.PUBLISH_TAG === plan.tag && stable.test(plan.tag) && newer(plan.tag, 'v0.6.0'),
    'Type the exact new stable tag from this commit. Releases through v0.6.0 are excluded.');
}

// A failed upload may leave a draft. Only reuse files GitHub has verified for this exact build.
function checkDraft(release, expected, assets, complete) {
  check(Number.isSafeInteger(release.id) && release.id > 0 && release.draft === true && release.prerelease === false &&
    release.tag_name === expected.tag_name && release.name === expected.name &&
    release.target_commitish === expected.target_commitish &&
    release.body?.replaceAll('\r\n', '\n') === expected.body, 'Conflicting release or draft. Review it on GitHub.');
  const pending = new Map(assets.map(a => [a.name, a]));
  for (const file of release.assets) {
    const a = pending.get(file.name);
    check(a && file.state === 'uploaded' && file.size === a.data.length && file.digest === 'sha256:' + a.hash,
      'Unexpected or unverified draft asset. Review it on GitHub.');
    pending.delete(file.name);
  }
  check(!complete || !pending.size, 'Missing release assets.');
  return [...pending.values()];
}

export async function publish(plan, env, send) {
  requireRequest(plan, env);
  check(env.GH_TOKEN, 'Missing GitHub Actions token.');
  const sha = env.GITHUB_SHA;
  const { tag, assets } = plan;
  const expected = {
    tag_name: tag, name: plan.name, target_commitish: sha, draft: true, prerelease: false,
    body: plan.notes + '\n\n' + plan.table + '\n\nBuilt from `' + sha + '`.'
  };

  async function request(path, { method = 'GET', body, asset, allowMissing = false } = {}) {
    const base = asset ? 'https://uploads.github.com/repos/' + repo : api;
    const headers = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + env.GH_TOKEN };
    if (body || asset) headers['Content-Type'] = asset ? asset.type : 'application/json';
    const response = await send(base + path, {
      method, headers, body: asset ? asset.data : JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(30000)
    });
    if (allowMissing && response.status === 404) return null;
    check(response.ok, 'GitHub returned HTTP ' + response.status + ' for ' + method + ' ' + path);
    return response.json();
  }

  async function checkRefs() {
    const head = await request('/git/ref/heads/main');
    check(head.object.sha === sha, 'main moved. Review the new commit before starting another run.');
    const ref = await request('/git/ref/tags/' + tag, { allowMissing: true });
    check(ref === null, 'The tag already exists. Existing releases are never overwritten.');
  }

  await checkRefs();
  let draft;
  for (let page = 1; ; page++) {
    const releases = await request('/releases?per_page=100&page=' + page);
    for (const r of releases) {
      if (!r.draft && stable.test(r.tag_name)) {
        check(newer(tag, r.tag_name), 'A release with this or a newer version already exists.');
      }
      if (r.tag_name === tag) {
        check(!draft, 'Multiple drafts for this tag. Review them on GitHub.');
        draft = r;
      }
    }
    if (releases.length < 100) break;
  }
  draft ??= await request('/releases', { method: 'POST', body: expected });
  const pending = checkDraft(draft, expected, assets, false);
  const path = '/releases/' + draft.id;
  check(draft.upload_url === 'https://uploads.github.com/repos/' + repo + path + '/assets{?name,label}',
    'Unexpected release upload endpoint.');
  for (const asset of pending) {
    await request(path + '/assets?name=' + encodeURIComponent(asset.name), { method: 'POST', asset });
  }

  await checkRefs();
  const ready = await request(path);
  check(ready.id === draft.id, 'Draft identity changed.');
  checkDraft(ready, expected, assets, true);
  const result = await request(path, { method: 'PATCH', body: { draft: false, make_latest: 'true' } });
  check(result.id === draft.id && result.tag_name === tag && result.draft === false && !result.prerelease,
    'Unexpected publication response. Inspect the release on GitHub.');
  const ref = await request('/git/ref/tags/' + tag);
  check(ref.object.sha === sha, 'Check the published tag on GitHub before proceeding.');
  return 'https://github.com/' + repo + '/releases/tag/' + tag;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const plan = planRelease(VERSION, JSON.parse(await read('package.json')).version,
    await read('CHANGELOG.md'), await siteFiles());
  const preview = '### TreeFerry ' + plan.tag + '\n\n' + plan.table + '\n';
  console.log(preview);
  if (env.GITHUB_ACTIONS === 'true' && env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, preview);
  if (process.argv[2] === '--publish') {
    console.log(await publish(plan, env, fetch));
  } else if (env.PUBLISH_TAG) {
    requireRequest(plan, env);
  }
}
