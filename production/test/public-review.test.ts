import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import worker, { publicReviewAssets } from '../src/public-review.ts';
import { publicReviewReleasePaths, publicReviewRoutes, validatePublicReviewRelease } from '../scripts/public-review-release.ts';
import { publicPaths, renderPublicPage } from '../src/public-pages.ts';

const request = (path: string, method = 'GET') => new Request(`https://public.invalid${path}`, { method, headers: { Cookie: 'private-session=ignored' } });
const env = { ASSETS: { fetch: async () => { throw new Error('Unexpected asset request'); } } };

test('public release renders the complete map with no demos, forms, staff links or isolated claims, ignoring every query flag', async () => {
  for (const path of publicPaths) {
    const response = await worker.fetch(request(`${path}?demo=1&preview=1&live=1`), env);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, /Public preview/);
    assert.match(html, /tel:\+19032863878/);
    assert.match(html, /<main[^>]*>[\s\S]*<h1>/);
    assert.doesNotMatch(html, /isolated|>Demo|<form|<script|href="\/guide|Book online|DEMO PLACEHOLDER|sample-gallery|\{\{/i);
    assert.doesNotMatch(html, /\$(?:300|375|500|650|725|850|200)(?![0-9])/);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    assert.match(response.headers.get('Content-Security-Policy')!, /form-action 'none'/);
    assert.match(response.headers.get('Content-Security-Policy')!, /script-src 'none'/);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('Strict-Transport-Security'), 'max-age=31536000');
    assert.equal(await (await worker.fetch(request(path, 'HEAD'), env)).text(), '');
  }
  assert.match(await (await worker.fetch(request('/about/seasonal-trips'), env)).text(), /Call-only/);
  assert.match(await (await worker.fetch(request('/book-a-trip/half-day'), env)).text(), /Online requests are not open/);
  assert.match(await (await worker.fetch(request('/merch'), env)).text(), /No items are available to purchase yet/);
  assert.match(await (await worker.fetch(request('/testimonials?demo=1'), env)).text(), /Real stories. Coming soon/);
});

test('public release refuses every mutation and private, customer, auth and demo route before any asset request', async () => {
  for (const path of ['/', '/assets/site.css', '/book-a-trip/half-day', '/guide', '/api/intake', '/customer/access', '/auth/google', '/checkout', '/stripe/webhook']) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const response = await worker.fetch(request(path, method), env);
      assert.equal(response.status, 405, `${method} ${path}`);
      assert.equal(response.headers.get('Allow'), 'GET, HEAD');
    }
  }
  for (const path of ['/guide', '/guide/login', '/guide/merch/delete', '/customer', '/requests/token', '/api', '/health', '/auth/google', '/testimonials/demo', '/shop', '/merch/cart', '/checkout', '/.env', '/assets/staff-auth.js', '/assets/customer-access.js', '/assets/workspace.css', '/assets/gallery.js', '/assets/site.css.map', '/assets//site.css', '/assets/%73ite.css']) {
    assert.equal((await worker.fetch(request(path), env)).status, 404, path);
    assert.equal(await (await worker.fetch(request(path, 'HEAD'), env)).text(), '', path);
  }
});

test('only exact approved assets are dispatched with clean requests and remain secured on success or failure', async () => {
  for (const path of publicReviewAssets) {
    let calls = 0;
    const binding = { ASSETS: { fetch: async (incoming: Request) => {
      calls++;
      assert.equal(incoming.url, `https://public.invalid${path}`);
      assert.equal(incoming.headers.get('Cookie'), null);
      return new Response('approved asset', { headers: { 'Content-Type': 'text/plain' } });
    } } };
    assert.ok(readFileSync(new NodeURL(`../public${path}`, import.meta.url)).length > 0);
    const response = await worker.fetch(request(`${path}?demo=1`), binding);
    assert.equal(calls, 1);
    assert.equal(await response.text(), 'approved asset');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  }
  const failed = await worker.fetch(request('/assets/site.css'), env);
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /Unexpected asset request|Error|stack/);
  assert.equal(failed.headers.get('X-Frame-Options'), 'DENY');
});

test('all public navigation resolves and legacy redirects are confined to known public pages', async () => {
  for (const path of publicPaths) {
    const html = renderPublicPage(path, false, null, undefined, undefined, true)!;
    for (const match of html.matchAll(/(?:href|src)="(\/[^"#?]*)(?:[^"]*)"/g)) {
      assert.equal((await worker.fetch(request(match[1]!), { ASSETS: { fetch: async () => new Response('asset') } })).status, 200, `${path}: ${match[1]}`);
    }
  }
  for (const [path, destination] of Object.entries({ '/electronics': '/book-a-trip/electronics-setup', '/about/crappie-fishing': '/about/seasonal-trips', '/lakes/': '/lakes' })) {
    const response = await worker.fetch(request(path), env);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('Location'), destination);
  }
  const config = JSON.parse(readFileSync(new NodeURL('../wrangler.public-review.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.name, 'tyson-public-review');
  for (const field of ['vars', 'secrets', 'd1_databases', 'r2_buckets', 'triggers', 'routes']) assert.equal(config[field], undefined, field);
  assert.deepEqual(Object.keys(worker), ['fetch']);
});

test('Pages package rejects missing, wrapped, duplicate, private and oversized files or route bypasses', () => {
  const valid = publicReviewReleasePaths.map(path => ({ path, bytes: 100 }));
  assert.doesNotThrow(() => validatePublicReviewRelease(valid, publicReviewRoutes));
  for (const invalid of [valid.slice(1), [...valid, valid[0]!], valid.map(file => ({ ...file, path: `wrapper/${file.path}` })), [...valid, { path: '.env', bytes: 100 }], [...valid, { path: 'src/index.ts', bytes: 100 }], valid.map((file, i) => ({ ...file, bytes: i === 0 ? 26 * 1024 * 1024 : 100 }))]) {
    assert.throws(() => validatePublicReviewRelease(invalid, publicReviewRoutes));
  }
  assert.throws(() => validatePublicReviewRelease(valid, { version: 1, include: ['/*'], exclude: ['/assets/*'] }));
  assert.throws(() => validatePublicReviewRelease(valid, { version: 1, include: ['/'], exclude: [] }));
});
