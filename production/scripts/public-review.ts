import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { publicPaths, renderPublicPage } from '../src/public-pages.ts';
import { fileURLToPath } from 'node:url';
import { publicReviewRoutes, validatePublicReviewRelease } from './public-review-release.ts';
import { publicReviewAssets } from '../src/public-review.ts';
import { stylesheets } from '../styles/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = fileURLToPath(new URL('../dist/public-review-assets/', import.meta.url));
rmSync(output, { recursive: true, force: true });
for (const path of publicReviewAssets) {
  const destination = `${output}${path}`;
  mkdirSync(dirname(destination), { recursive: true });
  const stylesheet = stylesheets.get(path);
  if (stylesheet === undefined) {
    copyFileSync(`${root}/public${path}`, destination);
  } else {
    writeFileSync(destination, stylesheet);
  }
}
const command = process.argv[2];
if (!['build', 'dev', 'prepare'].includes(command ?? '') || process.argv.length !== 3) throw new Error('Use public-review:build, public-review:dev or public-review:prepare.');
writeFileSync(`${root}/dist/public-review-asset-manifest.json`, JSON.stringify(publicReviewAssets, null, 2) + '\n');
if (command !== 'prepare') {
  const args = command === 'build' ? ['deploy', '--dry-run', '--outdir', 'dist/public-review-worker'] : ['dev', '--local', '--ip', '127.0.0.1', '--port', '8788', '--show-interactive-dev-session', 'false'];
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url)), ...args, '--config', 'wrangler.public-review.jsonc'], { cwd: root, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false', CI: 'true' } });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(`Wrangler ${command} failed: ${child.status}`);
  if (command === 'build') {
    const release = `${root}/dist/public-review-pages`;
    rmSync(release, { recursive: true, force: true });
    mkdirSync(release, { recursive: true });
    for (const path of publicReviewAssets) {
      mkdirSync(dirname(`${release}${path}`), { recursive: true });
      copyFileSync(`${output}${path}`, `${release}${path}`);
    }
    copyFileSync(`${root}/dist/public-review-worker/public-review.js`, `${release}/_worker.js`);
    writeFileSync(`${release}/_routes.json`, JSON.stringify(publicReviewRoutes) + '\n');
    writeFileSync(`${release}/index.html`, renderPublicPage('/', null, undefined, undefined, true)!);
    const paths = [...publicReviewAssets.map(path => path.slice(1)), '_worker.js', '_routes.json', 'index.html'].sort();
    const contents = Object.fromEntries(paths.map(path => [path, readFileSync(`${release}/${path}`)]));
    const files = Object.entries(contents).map(([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }));
    validatePublicReviewRelease(files, JSON.parse(contents['_routes.json']!.toString('utf8')));
    const archive = `${root}/dist/tyson-public-review.zip`;
    const mtime = new Date(1980, 0, 1);
    writeFileSync(archive, zipSync(contents, { mtime }));
    const manifest = { format: 'Cloudflare Pages advanced-mode Direct Upload', source: 'production/src/public-review.ts', publicPaths, fileCount: files.length, files, archive: { path: 'production/dist/tyson-public-review.zip', bytes: readFileSync(archive).length, sha256: createHash('sha256').update(readFileSync(archive)).digest('hex') } };
    writeFileSync(`${root}/dist/public-review-release-manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`Pages Direct Upload: ${manifest.archive.path} (${manifest.archive.bytes} bytes, SHA-256 ${manifest.archive.sha256})`);
  }
}
