import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stylesheets } from '../styles/index.ts';

const output = new URL('../dist/worker-assets/', import.meta.url);
rmSync(output, { recursive: true, force: true });
cpSync(fileURLToPath(new URL('../public/', import.meta.url)), fileURLToPath(output), { recursive: true });
for (const [path, stylesheet] of stylesheets) {
  writeFileSync(new URL(path.slice(1), output), stylesheet);
}
