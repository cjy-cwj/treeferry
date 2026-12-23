import { readFile } from 'node:fs/promises';

export const root = new URL('../', import.meta.url);
export const read = async file => (await readFile(new URL(file, root), 'utf8')).replaceAll('\r\n', '\n');

// Embed explicitly listed local modules in order. Fail on unsupported syntax.
export async function pack(files) {
  const modules = [];
  for (const file of files) {
    const body = (await read(file)).replace(/^import \{ [^\n]+ \} from '[^']+';\n/gmu, '')
      .replace(/^export (?=(?:async )?(?:function|const) )/gmu, '');
    if (/^(?:import|export)\b|<\/script/imu.test(body)) throw new Error('Unsupported syntax in ' + file);
    modules.push('// ' + file + '\n' + body.trim() + '\n');
  }
  return modules.join('\n');
}
