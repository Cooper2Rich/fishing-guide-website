import { spawnSync } from 'node:child_process';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stylesheets } from '../styles/index.ts';

// The check has already built and verified these assets before starting Wrangler.
if (process.env.TYSON_CHECK_BROWSER_BUILT === '1') process.exit(0);

const output = new URL('../dist/worker-assets/', import.meta.url);
rmSync(output, { recursive: true, force: true });
cpSync(fileURLToPath(new URL('../public/', import.meta.url)), fileURLToPath(output), { recursive: true });
for (const [path, stylesheet] of stylesheets) {
  writeFileSync(new URL(path.slice(1), output), stylesheet);
}

const compiler = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));
const child = spawnSync(process.execPath, [compiler, '-p', 'tsconfig.browser.json'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'inherit',
});
if (child.error) throw child.error;
process.exitCode = child.status ?? 1;
