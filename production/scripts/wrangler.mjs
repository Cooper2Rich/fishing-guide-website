import { spawn } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';

const commands = {
  dev: ['dev', '--env', 'preview', '--local', '--ip', '127.0.0.1', '--port', '8787',
    '--persist-to', '.wrangler/state', '--show-interactive-dev-session', 'false'],
  build: ['deploy', '--env', 'preview', '--dry-run', '--outdir', 'dist'],
};
const args = commands[process.argv[2]];
if (!args || process.argv.length !== 3) {
  console.error('Use npm run dev or npm run build without extra arguments.');
  process.exit(1);
}
const child = spawn(process.execPath, [
  fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url)),
  ...args,
], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  stdio: 'inherit',
  env: {
    ...process.env,
    WRANGLER_SEND_METRICS: 'false',
    // Miniflare otherwise fetches Request.cf metadata even in local mode.
    CLOUDFLARE_CF_FETCH_ENABLED: 'false',
    CI: 'true',
  },
});
child.on('error', () => { console.error('Unable to start local Wrangler. Run npm ci.'); process.exitCode = 1; });
child.on('exit', (code) => { process.exitCode = code ?? 1; });
