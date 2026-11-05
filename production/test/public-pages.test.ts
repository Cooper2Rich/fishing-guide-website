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
    assert.equal([...nav.matchAll(/aria-current=/g)].length, ['/booking-terms', '/privacy'].includes(path) ? 0 : 1, path);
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

test('seasonal content supports calls and unconfirmed requests; exact rates and honest booking stages are server rendered', () => {
  const seasonal = renderPublicPage('/about/seasonal-trips')!;
  const body = seasonal.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
  assert.match(body, /href="\/book-a-trip\/(half-day|full-day)/);
  assert.equal([...body.matchAll(/Call Tyson/g)].length, 3);
  assert.match(body, /No full-day White Bass \/ Hybrids or seasonal trips on Purtis Creek/);
  for (const path of ['/book-a-trip', '/book-a-trip/half-day', '/book-a-trip/full-day']) {
    const html = renderPublicPage(path)!;
    for (const rate of ['$300', '$375', '$650', '$725', '$200']) assert.ok(html.includes(rate), `${path}: ${rate}`);
    assert.doesNotMatch(html, /4 anglers|$500|$850/);
    for (const stage of ['Request received', 'Tyson reviews', 'Payment arrangements', 'Reservation confirmed', '$75 deposit']) assert.ok(html.includes(stage));
  }
  const faq = renderPublicPage('/faq')!;
  assert.match(faq, /<details><summary>How do booking and payment work/);
  assert.match(faq, /gallon-sized Ziploc/);
  assert.match(faq, /freshwater endorsement/);
  assert.match(faq, /Online payments and automated email are unavailable at launch/);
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
  assert.equal(live.status, 200);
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

test('optional gallery respects motion, hover/focus, explicit pause and background tabs with any slide count', () => {
  const script = readFileSync(new NodeURL('../public/assets/gallery.js', import.meta.url), 'utf8');
  function galleryFixture(reduced: boolean, length = 3) {
    type Event = { key?: string; relatedTarget?: unknown; preventDefault(): void };
    function element() {
      const listeners = new Map<string, (event?: Event) => void>(); const attributes = new Map<string,string>();
      return { textContent: '', hidden: true, listeners, attributes, setAttribute: (k:string,v:string) => attributes.set(k,v), addEventListener: (k:string,fn:(event?:Event)=>void) => listeners.set(k,fn) };
    }
    const count=element(), pause=element(), next=element(), previous=element(), controls=element(), announcement=element();
    const slides=Array.from({length},()=>({querySelector:()=>({textContent:'Trip story'})}));
    const track={...element(),clientWidth:500,scrollLeft:0,querySelectorAll:()=>slides,scrollTo:({left}:{left:number})=>{track.scrollLeft=left;}};
    const selectors:Record<string,unknown>={'.sample-track':track,'.sample-controls':controls,'[data-pause]':pause,'.sample-count':count,'[data-next]':next,'[data-prev]':previous,'.gallery-announcement':announcement};
    const gallery={...element(),dataset:{},querySelector:(k:string)=>selectors[k],contains:(target:unknown)=>target===pause};
    let motionChange=()=>{};const motion={matches:reduced,addEventListener:(_name:string,fn:()=>void)=>{motionChange=fn;}};
    const document={...element(),hidden:false,activeElement:null,querySelectorAll:()=>[gallery]};
    let timer:(()=>void)|undefined;let delay=0;
    runInNewContext(script,{document,window:{matchMedia:()=>motion,setTimeout:(fn:()=>void,ms:number)=>{timer=fn;delay=ms;return 1;},clearTimeout:()=>{timer=undefined;},addEventListener:()=>{}}});
    return {count,pause,next,previous,controls,announcement,track,gallery,motion,document,tick:()=>{const fn=timer;timer=undefined;fn?.();},motionChange:()=>motionChange(),delay:()=>delay};
  }
  const f=galleryFixture(false);assert.equal(f.delay(),5000);assert.equal(f.controls.hidden,false);
  f.tick();assert.equal(f.count.textContent,'2 / 3');assert.equal(f.announcement.textContent,'');
  f.gallery.listeners.get('mouseenter')!();f.tick();assert.equal(f.count.textContent,'2 / 3');
  f.pause.listeners.get('click')!();f.gallery.listeners.get('mouseleave')!();f.tick();assert.equal(f.count.textContent,'2 / 3');
  f.next.listeners.get('click')!();assert.equal(f.count.textContent,'3 / 3');assert.match(f.announcement.textContent,/Story 3 of 3/);
  f.pause.listeners.get('click')!();f.gallery.listeners.get('focusin')!();f.tick();assert.equal(f.count.textContent,'3 / 3');
  f.gallery.listeners.get('focusout')!({relatedTarget:null,preventDefault(){}});f.tick();assert.equal(f.count.textContent,'1 / 3');
  f.track.listeners.get('keydown')!({key:'ArrowLeft',preventDefault(){}});assert.equal(f.count.textContent,'3 / 3');
  f.track.clientWidth=0;f.track.listeners.get('scroll')!();f.next.listeners.get('click')!();assert.equal(f.count.textContent,'3 / 3');f.track.clientWidth=500;
  f.document.hidden=true;f.tick();assert.equal(f.count.textContent,'3 / 3');
  f.document.hidden=false;f.motion.matches=true;f.motionChange();assert.equal(f.pause.attributes.get('aria-pressed'),'true');
  f.motion.matches=false;f.motionChange();f.tick();assert.equal(f.count.textContent,'3 / 3');
  const reduced=galleryFixture(true);assert.equal(reduced.pause.attributes.get('aria-pressed'),'true');reduced.tick();assert.equal(reduced.count.textContent,'');reduced.next.listeners.get('click')!();assert.equal(reduced.count.textContent,'2 / 3');
  for(const n of [0,1])assert.equal(galleryFixture(false,n).controls.hidden,true);
});
