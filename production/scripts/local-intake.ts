import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, unlinkSync, rmdirSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { localBudgetSql } from './local-intake-budget.ts';

// Explicit offline exercise setup. Never selects a remote resource or resets
// prior usage/reservations. These are local counted envelopes, not cloud metrics.
const root = fileURLToPath(new URL('..', import.meta.url));
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const run = (args: string[]) => {
  const result = spawnSync(process.execPath, [wrangler, ...args], { cwd: root, stdio: 'inherit',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false', CI: 'true' } });
  if (result.status !== 0) throw new Error('Local setup failed; no live operations attempted.');
};
run(['d1', 'migrations', 'apply', 'DB', '--env', 'preview', '--local', '--persist-to', '.wrangler/state']);
const vars = join(root, '.dev.vars.preview');
if (!existsSync(vars)) writeFileSync(vars, `# Random local intake key; never a live credential.\nINTAKE_SECRET="${randomBytes(32).toString('hex')}"\n`, { flag: 'wx' });
if (!/^INTAKE_SECRET="?[a-f0-9]{64,128}"?$/m.test(readFileSync(vars, 'utf8'))) throw new Error('Local intake key is missing or malformed; inspect the ignored preview env file.');
const now = Date.now();
const size = (path: string): number => !existsSync(path) ? 0 : readdirSync(path, { withFileTypes: true }).reduce((sum, entry) =>
  sum + (entry.isDirectory() ? size(join(path, entry.name)) : statSync(join(path, entry.name)).size), 0);
const localBytes = size(join(root, '.wrangler/state/v3/d1'));
const directory = mkdtempSync(join(tmpdir(), 'tyson-local-intake-'));
const file = join(directory, 'local-budgets.sql');
try {
  writeFileSync(file, localBudgetSql(now, localBytes));
  run(['d1', 'execute', 'DB', '--env', 'preview', '--local', '--persist-to', '.wrangler/state', '--file', file]);
} finally { if (existsSync(file)) unlinkSync(file); rmdirSync(directory); }
console.log('Offline intake configured for five minutes. Local counters/reservations retained; provider metrics and mail remain unavailable. Restart local dev if the env file is new.');
