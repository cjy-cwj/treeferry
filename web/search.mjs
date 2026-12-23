// Search the spelling a reader sees. Never replace the actual path passed to
// the worker. Decomposition also lets a short query like "Cafe" find "Café".
export const searchKey = value => value.toLowerCase().normalize('NFD');

export function exampleRoute(hash, samples) {
  const match = /^#(en|zh)(?:-([a-z]+))?$/u.exec(hash);
  if (!match) return null;
  const [, lang, key] = match;
  if (key && key !== 'demo' && !Object.hasOwn(samples, key)) return null;
  return { lang, key };
}
