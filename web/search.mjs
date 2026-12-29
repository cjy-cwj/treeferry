import { audit } from '../src/audit.mjs';

// Keep ordinary file names recognizable when several copies are downloaded.
// Never suggest a path, an invisible name or the original name itself.
export function zipCopyName(original) {
  const fallback = 'treeferry-utf8.zip';
  if (typeof original !== 'string' || !/\.zip$/iu.test(original)) return fallback;
  const stem = original.slice(0, -4);
  if (!stem || stem.startsWith('.') || !stem.isWellFormed() || stem.length > 90 ||
      /[\/\\\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(stem)) return fallback;
  const name = stem + (/-utf8$/iu.test(stem) ? '-2.zip' : '-utf8.zip');
  return audit([name]).findings.length ? fallback : name;
}

// Search the spelling a reader sees. Never replace the actual path passed to
// the worker. Decomposition also lets a short query like "Cafe" find "Café".
export const searchKey = value => value.toLowerCase().normalize('NFD');

export function pathRows(paths, term) {
  if (!term) return { rows: paths, indices: null };
  const rows = [], indices = [];
  for (const [index, path] of paths.entries()) {
    if (!searchKey(path).includes(term)) continue;
    rows.push(path);
    indices.push(index);
  }
  return { rows, indices };
}

// An encoding change can change the name, but not the entry's position in the
// same ZIP. Translate a filtered row to its original index before re-decoding.
export function pathPosition(paths, query, selected) {
  const term = searchKey(query.trim());
  if (!term) return selected < paths.length ? selected : 0;
  let seen = 0;
  for (const [index, path] of paths.entries()) {
    if (searchKey(path).includes(term) && seen++ === selected) return index;
  }
  return 0;
}

// The control displays the occurrence among equal names. Store the permanent
// 1-based entry instead, never a filtered row or a changing occurrence.
export function repeatedFile(paths, target, selectedIndex) {
  if (target.endsWith('/')) return null;
  const first = paths.indexOf(target);
  if (first < 0 || paths.indexOf(target, first + 1) < 0) return null;
  const entries = [first + 1];
  for (let i = first + 1; i < paths.length; i++) if (paths[i] === target) entries.push(i + 1);
  const selected = selectedIndex === undefined ? -1 : entries.indexOf(selectedIndex + 1);
  // Leave the first name in place by default. Repeating the default action
  // then visits the remaining files in order, even for three or more copies.
  return { entries, occurrence: selected < 0 ? 2 : selected + 1 };
}

export function exampleRoute(hash, samples) {
  const match = /^#(en|zh)(?:-([a-z]+))?$/u.exec(hash);
  if (!match) return null;
  const [, lang, key] = match;
  if (key && key !== 'demo' && key !== 'encoding' && key !== 'duplicate' && !Object.hasOwn(samples, key)) return null;
  return { lang, key };
}

// Keep demo settings separate from the next real input. File names never
// identify examples: a person may open a ZIP with the same name as our sample.
export const defaultOptions = Object.freeze({ prefix: 32, encoding: 'auto' });

export function prepareLoad(source, name, earlier, options) {
  const encodingDemo = source.kind === 'zip' && source.example === true;
  const copyDemo = source.kind === 'zip' && source.example === 'case';
  const duplicateDemo = source.kind === 'zip' && source.example === 'duplicate';
  const demo = source.kind === 'sample' || encodingDemo || copyDemo || duplicateDemo;
  const pending = { kind: source.kind, name, encodingDemo };
  if (copyDemo) pending.copyDemo = true;
  if (duplicateDemo) pending.duplicateDemo = true;
  if (demo) pending.previousOptions = options;
  const message = { type: 'load', source, earlier, align: Boolean(earlier), ...(demo ? defaultOptions : options) };
  return { pending, message };
}
