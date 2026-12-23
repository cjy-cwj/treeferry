import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const env = process.env;
const cliPath = fileURLToPath(new URL('../bin/treeferry.mjs', import.meta.url));
const args = [
  cliPath, '--repo', env.GITHUB_WORKSPACE || process.cwd(),
  '--ref', env.INPUT_REVISION || 'HEAD',
  '--format', 'github', '--fail-on', env.INPUT_THRESHOLD || 'error',
  '--prefix', env.INPUT_PREFIX || '32', '--lang', env.INPUT_LANGUAGE || 'en'
];
if (env.INPUT_BASE) args.push('--base', env.INPUT_BASE);
const run = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true });
if (run.error) console.error('TreeFerry could not start the command line checker.');
process.exitCode = run.status ?? 2;
