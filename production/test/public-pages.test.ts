import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import worker from '../src/index.ts';
import { publicPaths, renderPublicPage } from '../src/public-pages.ts';
import type { RuntimeEnv } from '../src/env.ts';

const env: RuntimeEnv = { APP_ENV: 'preview', PROVIDER_MODE: 'disabled', ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const request = (path: string, method = 'GET') => new Request(`https://preview.invalid${path}`, { method });

test('the full page map renders substantive HTML with ordered active direct tabs and no placeholder tokens', async () => {
  for (const path of publicPaths) {
    const response = await worker.fetch(request(path), env);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(response.headers.get('Content-Type') ?? '', /text\/html/);
    assert.match(html, /<main[^>]*>[\s\S]*<h1>/);
    assert.doesNotMatch(html, /\{\{|<script|Send demo inquiry|Demo inquiries clear|unpaid demo order|cart-link|guide\/merch\/save/);
    if (path === '/lakes/other-texas') assert.match(html, /<form action="\/lakes\/other-texas" method="post"/);
    else assert.doesNotMatch(html, /<form/);
    const nav = html.match(/<nav[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
    assert.deepEqual([...nav.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['/', '/lakes', '/about', '/testimonials', '/book-a-trip', '/merch', '/faq']);
    assert.equal([...nav.matchAll(/aria-current=/g)].length, 1, path);
    assert.match(html, /tel:\+19032863878/);
    assert.match(html, /Guide workspace/);
    assert.match(html, /Photo credits &amp; licenses/);
  }
});

test('every public local navigation destination resolves and HEAD stays bodyless', async () => {
  const destinations = new Set(publicPaths.flatMap(path => [...(renderPublicPage(path) ?? '').matchAll(/href="(\/[^"#?]*)(?:[^"]*)"/g)].map(m => m[1]!)));
  for (const path of destinations) {
    // Static assets are checked byte-for-byte separately; the fake binding has none.
    if (path.startsWith('/assets/') || path === '/photo-sources.json') continue;
    const response = await worker.fetch(request(path, 'HEAD'), env);
    assert.equal(response.status, path === '/guide' ? 503 : 200, path);
    assert.equal(await response.text(), '');
  }
});

test('saved crappie, commerce, electronics and attribution links have deliberate safe destinations', async () => {
  for (const [path, location] of Object.entries({ '/about/crappie-fishing': '/about/seasonal-trips', '/merch/cart': '/merch', '/merch/checkout': '/merch', '/merch/item?id=old': '/merch', '/merch/receipt?id=old': '/merch', '/guide/merch/delete?id=old': '/guide', '/guide/orders': '/guide', '/electronics': '/book-a-trip/electronics-setup', '/photo-credits': '/#photo-credits' })) {
    const response = await worker.fetch(request(path), env);
    assert.equal(response.status, 308, path);
    assert.equal(response.headers.get('Location'), location);
  }
  assert.equal((await worker.fetch(request('/merch/checkout', 'POST'), env)).status, 404);
});

test('seasonal content is call-only; exact rates and honest booking stages are server rendered', () => {
  const seasonal = renderPublicPage('/about/seasonal-trips')!;
  const body = seasonal.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
  assert.doesNotMatch(body, /href="\/book-a-trip\/(half-day|full-day)/);
  assert.equal([...body.matchAll(/Call \(903\) 286-3878/g)].length, 2);
  assert.match(body, /No full-day White Bass \/ Hybrids or seasonal trips on Purtis Creek/);
  for (const path of ['/book-a-trip', '/book-a-trip/half-day', '/book-a-trip/full-day']) {
    const html = renderPublicPage(path)!;
    for (const rate of ['$300', '$375', '$500', '$650', '$725', '$850', '$200']) assert.ok(html.includes(rate), `${path}: ${rate}`);
    for (const stage of ['Request received', 'Tyson approves', 'Approved — deposit due', 'Reservation confirmed', '$75 deposit']) assert.ok(html.includes(stage));
  }
  const faq = renderPublicPage('/faq')!;
  assert.match(faq, /<details><summary>How much is the deposit/);
  assert.match(faq, /gallon-sized Ziploc/);
  assert.match(faq, /freshwater endorsement/);
  assert.match(faq, /review-gated/);
  assert.match(renderPublicPage('/book-a-trip/electronics-setup')!, /No additional-angler surcharge/);
});

test('empty public collections hide representative demo stories; explicit preview samples retain original labels', async () => {
  assert.doesNotMatch(renderPublicPage('/testimonials')!, /Demo caption|sample-gallery/);
  assert.match(renderPublicPage('/testimonials')!, /Real stories. Coming soon/);
  assert.match(renderPublicPage('/merch')!, /No items are available to purchase yet/);
  const sample = await worker.fetch(request('/testimonials?demo=1'), env);
  const html = await sample.text();
  assert.equal([...html.matchAll(/DEMO PLACEHOLDER · NOT A CLIENT REVIEW/g)].length, 2);
  assert.match(html, /gallery.js/);
  assert.doesNotMatch(renderPublicPage('/testimonials', false)!, /Demo caption/);
  const live = await worker.fetch(request('/testimonials?demo=1'), { ...env, APP_ENV: 'live' });
  assert.equal(live.status, 503);
  assert.doesNotMatch(await live.text(), /Demo caption/);
});

test('approved real photos and logo are intact copies; every source, license and crop disclosure remains public', () => {
  const provenance = JSON.parse(readFileSync(new NodeURL('../public/photo-sources.json', import.meta.url), 'utf8')) as { file: string; sha256: string; author: string; source: string; licenseUrl: string }[];
  const home = renderPublicPage('/')!;
  for (const photo of provenance) {
    const bytes = readFileSync(new NodeURL(`../public/assets/${photo.file}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), photo.sha256);
    for (const text of [photo.source.replaceAll('&', '&amp;'), photo.licenseUrl]) assert.ok(home.includes(text));
  }
  assert.deepEqual(readFileSync(new NodeURL('../public/assets/tyson-rich-outdoors-logo.png', import.meta.url)), readFileSync(new NodeURL('../../src/main/resources/assets/tyson-rich-outdoors-logo.png', import.meta.url)));
  assert.match(home, /responsive display crops only/);
  assert.match(home, /Location unspecified; representative family image/);
});

test('CSP allows only local presentation assets and optional local gallery enhancement', async () => {
  const response = await worker.fetch(request('/'), env);
  const csp = response.headers.get('Content-Security-Policy')!;
  for (const directive of ["default-src 'none'", "style-src 'self'", "font-src 'self'", "img-src 'self'", "script-src 'self'", "frame-ancestors 'none'"]) assert.ok(csp.includes(directive));
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|https:|\*/);
});

test('optional gallery respects reduced motion, explicit pause and background tabs while keeping manual controls', () => {
  const script = readFileSync(new NodeURL('../public/assets/gallery.js', import.meta.url), 'utf8');
  function galleryFixture(reduced: boolean) {
    type Event = { key: string; preventDefault(): void };
    function element() {
      const listeners = new Map<string, (event?: Event) => void>();
      const attributes = new Map<string, string>();
      return { textContent: '', hidden: true, listeners, attributes,
        setAttribute: (key: string, value: string) => attributes.set(key, value),
        addEventListener: (key: string, fn: (event?: Event) => void) => listeners.set(key, fn),
      };
    }
    const count = element(); const pause = element(); const next = element(); const previous = element(); const controls = element();
    const track = { ...element(), clientWidth: 500, scrollLeft: 0, scrollTo: ({ left }: { left: number }) => { track.scrollLeft = left; } };
    const selectors: Record<string, unknown> = { '.sample-track': track, '.sample-controls': controls, '[data-pause]': pause, '.sample-count': count, '[data-next]': next, '[data-prev]': previous };
    const motion = { matches: reduced, addEventListener: (_name: string, callback: () => void) => { motionChange = callback; } };
    let motionChange = () => {};
    let tick = () => {};
    let interval = 0;
    const gallery = { querySelector: (key: string) => selectors[key], contains: () => false, matches: () => false };
    const document = { hidden: false, activeElement: null, querySelector: () => gallery };
    runInNewContext(script, { document, window: { matchMedia: () => motion, setInterval: (callback: () => void, ms: number) => { tick = callback; interval = ms; } } });
    return { count, pause, next, previous, controls, motion, document, tick: () => tick(), motionChange: () => motionChange(), interval };
  }
  const regular = galleryFixture(false);
  assert.equal(regular.interval, 5000);
  assert.equal(regular.controls.hidden, false);
  regular.tick();
  assert.equal(regular.count.textContent, '2 / 2');
  regular.pause.listeners.get('click')!();
  assert.equal(regular.pause.textContent, 'Play');
  regular.tick();
  assert.equal(regular.count.textContent, '2 / 2');
  regular.previous.listeners.get('click')!();
  assert.equal(regular.count.textContent, '1 / 2');
  regular.pause.listeners.get('click')!();
  regular.document.hidden = true;
  regular.tick();
  assert.equal(regular.count.textContent, '1 / 2');
  regular.document.hidden = false;
  regular.motion.matches = true;
  regular.motionChange();
  assert.equal(regular.pause.textContent, 'Play');
  regular.tick();
  assert.equal(regular.count.textContent, '1 / 2');
  const reduced = galleryFixture(true);
  assert.equal(reduced.pause.attributes.get('aria-pressed'), 'true');
  reduced.tick();
  assert.equal(reduced.count.textContent, '');
  reduced.next.listeners.get('click')!();
  assert.equal(reduced.count.textContent, '2 / 2');
});
