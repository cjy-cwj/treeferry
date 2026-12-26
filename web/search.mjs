// Search the spelling a reader sees. Never replace the actual path passed to
// the worker. Decomposition also lets a short query like "Cafe" find "Café".
export const searchKey = value => value.toLowerCase().normalize('NFD');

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

export function exampleRoute(hash, samples) {
  const match = /^#(en|zh)(?:-([a-z]+))?$/u.exec(hash);
  if (!match) return null;
  const [, lang, key] = match;
  if (key && key !== 'demo' && key !== 'encoding' && !Object.hasOwn(samples, key)) return null;
  return { lang, key };
}
