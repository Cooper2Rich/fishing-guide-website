import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.ts';
import { PUBLIC_ORIGIN, sitemapPaths } from '../src/search-discovery.ts';
import type { RuntimeEnv } from '../src/env.ts';

const env: RuntimeEnv = { APP_ENV: 'live', PROVIDER_MODE: 'disabled', TESTIMONIALS_ENABLED: 'false', ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const request = (path: string, method = 'GET') => new Request('https://hostile.invalid' + path, { method });

test('production sitemap contains only fixed canonical public URLs that resolve', async () => {
  const response = await worker.fetch(request('/sitemap.xml?ignored=1'), env);
  assert.equal(response.status, 200); assert.equal(response.headers.get('X-Robots-Tag'), null); assert.match(response.headers.get('Content-Type')!, /application\/xml/);
  const xml = await response.text();
  assert.match(xml, /^<\?xml/); assert.match(xml, /xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9"/);
  assert.doesNotMatch(xml, /hostile|ignored|lastmod|guide-origin|testimonials|merch|private|request-received|recommendation-received|other-texas/);
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(urls, sitemapPaths.map(path => PUBLIC_ORIGIN + path));
  for (const path of sitemapPaths) {
    const page = await worker.fetch(request(path + '?untrusted=1'), env);
    assert.equal(page.status, 200, path); assert.equal(page.headers.get('X-Robots-Tag'), 'index, follow');
    assert.ok((await page.text()).includes('<link rel="canonical" href="' + PUBLIC_ORIGIN + path + '">'), path);
  }
});

test('robots advertises sitemap; discovery endpoints are read-only and HEAD is bodyless', async () => {
  const robots = await worker.fetch(request('/robots.txt'), env);
  const body = await robots.text(); assert.ok(body.includes('Sitemap: ' + PUBLIC_ORIGIN + '/sitemap.xml'));
  assert.match(body, /Disallow: \/guide/); assert.match(body, /Disallow: \/private/);
  for (const path of ['/robots.txt', '/sitemap.xml']) {
    const head = await worker.fetch(request(path, 'HEAD'), env); assert.equal(head.status, 200); assert.equal(await head.text(), '');
    const post = await worker.fetch(request(path, 'POST'), env); assert.equal(post.status, 405); assert.equal(post.headers.get('Allow'), 'GET, HEAD');
    const preview = await worker.fetch(request(path), { ...env, APP_ENV: 'preview' }); assert.notEqual(preview.status, 200); assert.equal(preview.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  }
});
