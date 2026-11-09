import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRICE_FIELDS, currentPrices, priceEdit, savePrices, usdCents } from '../src/prices.ts';
import { INITIAL_PRICES } from '../src/domain/quotes.ts';
import { renderPublicPage, publicPaths } from '../src/public-pages.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { bookingRoute } from '../src/booking-http.ts';
import { STAFF_NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { bookingFixture, NOW } from './booking-fixture.ts';
import { seedWorkspace } from './workspace-fixture.ts';
import { decimalUsd, formatUsd } from '../src/domain/money.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import worker from '../src/index.ts';

export const draftPrices = (version = INITIAL_PRICES.id, patch: Record<string, string> = {}) => ({ version, operation: crypto.randomUUID(),
  bassHalf: '321.45', bassFull: '678.90', crappieHalf: '345.67', crappieFull: '789.01', hybridsHalf: '456.78', electronics: '234.56', extraOne: '80.12', extraTwo: '210.34', ...patch });
const post = (cookie: string, fields: Record<string, string>, headers: Record<string, string> = {}) => new Request('https://preview.invalid/guide/prices', {
  method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields),
});

test('all eight decimal USD inputs parse exactly and reject malformed, negative, unsafe and under-deposit schedules', () => {
  assert.equal(usdCents('0.29'), 29); assert.equal(usdCents('90071992547409.91'), Number.MAX_SAFE_INTEGER);
  assert.equal(decimalUsd(Number.MAX_SAFE_INTEGER), '90071992547409.91'); assert.equal(formatUsd(Number.MAX_SAFE_INTEGER), '$90,071,992,547,409.91');
  for (const raw of ['-1', '+10', '1e3', 'NaN', 'Infinity', '1.001', '1,000', ' 75', '', '90071992547409.92']) assert.throws(() => usdCents(raw));
  for (const [key] of PRICE_FIELDS) for (const value of ['-1', '1.234', '1e3']) assert.throws(() => priceEdit(draftPrices(undefined, { [key]: value })));
  for (const [key] of PRICE_FIELDS.slice(0, 6)) assert.throws(() => priceEdit(draftPrices(undefined, { [key]: '74.99' })));
  assert.throws(() => priceEdit(draftPrices(undefined, { bassHalf: '90071992547409.91' })));
  assert.equal(priceEdit(draftPrices(undefined, { electronics: '75', extraOne: '0', extraTwo: '0' })).prices.rates.base.electronics, 7500);
});

test('both verified roles edit protected prices; stale/invalid/write/read failures preserve drafts; direct unauthorized writes fail', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  for (const subject of [staffEnv.GOOGLE_TYSON_SUBJECT!, staffEnv.GOOGLE_COOPER_SUBJECT!]) {
    const session = await f.login(subject); const current = await currentPrices(f.port); const fields = { ...draftPrices(current.id), csrf: session.csrf };
    const get = (await workspaceRoute(staffRequest('/guide/prices', session.cookie), staffEnv, f.deps))!;
    assert.equal(get.status, 200); const html = await get.text(); for (const [key] of PRICE_FIELDS) assert.match(html, new RegExp(`name="${key}"`)); assert.doesNotMatch(html, /<script/);
    assert.equal((await workspaceRoute(post(session.cookie, fields), staffEnv, f.deps))?.status, 303);
    assert.equal((await workspaceRoute(post(session.cookie, fields), staffEnv, f.deps))?.status, 303);
    const stale = (await workspaceRoute(post(session.cookie, { ...fields, operation: crypto.randomUUID(), bassHalf: '999.99' }), staffEnv, f.deps))!;
    assert.equal(stale.status, 409); assert.match(await stale.text(), /Another administrator.*value="999.99"/s);
    const invalid = (await workspaceRoute(post(session.cookie, { ...fields, electronics: '0.29' }), staffEnv, f.deps))!;
    assert.equal(invalid.status, 400); assert.match(await invalid.text(), /value="0.29"/);
    for (const headers of [{ Origin: 'https://hostile.invalid' }, { Origin: 'null' }, { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await workspaceRoute(post(session.cookie, fields, headers), staffEnv, f.deps))?.status, 403);
    assert.equal((await workspaceRoute(post(session.cookie, { ...fields, csrf: 'wrong' }), staffEnv, f.deps))?.status, 403);
    assert.equal((await workspaceRoute(post('', fields), staffEnv, f.deps))?.status, 401);
    assert.equal((await currentPrices(f.port)).id, `rates-${fields.operation}`);
  }
  const session = await f.login(); const fields = { ...draftPrices((await currentPrices(f.port)).id), csrf: session.csrf, bassHalf: '888.88' };
  f.db.exec("CREATE TRIGGER fail_prices BEFORE INSERT ON audit_entries WHEN NEW.action = 'prices.update' BEGIN SELECT RAISE(ABORT,'synthetic late failure'); END");
  const failed = (await workspaceRoute(post(session.cookie, fields), staffEnv, f.deps))!; assert.equal(failed.status, 503); assert.match(await failed.text(), /value="888.88"/);
  const unavailable: AtomicDatabase = { ...f.port, prepare: sql => { if (sql.includes('LEFT JOIN price_versions')) throw new Error('fixture read outage'); return f.port.prepare(sql); } };
  const readFailed = (await workspaceRoute(post(session.cookie, fields), staffEnv, { ...f.deps, db: unavailable }))!; assert.equal(readFailed.status, 503); assert.match(await readFailed.text(), /value="888.88"/);
  assert.equal((await workspaceRoute(staffRequest('/guide/prices'), staffEnv, f.deps))?.status, 401);
});

test('current pointer ignores timestamp order and orphan versions; public rates differ per service and outage hides all unverified rates', async t => {
  const f = await staffFixture(); t.after(f.close); const edit = priceEdit(draftPrices());
  assert.equal(await savePrices(f.port, 'admin-fixture', edit, STAFF_NOW), 'saved');
  await f.repositories.insertPriceVersion(INITIAL_PRICES, STAFF_NOW + 99999, null);
  assert.equal((await currentPrices(f.port)).id, edit.prices.id);
  const html = renderPublicPage('/faq', false, await currentPrices(f.port))!;
  for (const amount of ['$321.45', '$401.57', '$678.90', '$345.67', '$789.01', '$456.78', '$234.56']) assert.ok(html.includes(amount), amount);
  const seasonal = renderPublicPage('/about/seasonal-trips', false, edit.prices)!; assert.match(seasonal, /<td>\$345.67<\/td>/); assert.match(seasonal, /<td>\$789.01<\/td>/);
  for (const path of publicPaths) {
    const unavailable = renderPublicPage(path, false, null)!;
    assert.doesNotMatch(unavailable, /\$(?:200|300|375|500|650|725|850)(?!\d)/, path);
    assert.match(unavailable, /903.*286-3878/);
  }
});

test('price read outage retains customer corrections without accepting or advertising defaults', async t => {
  const f = bookingFixture(); t.after(f.close); const env = { ...staffEnv, INTAKE_SECRET: 'c'.repeat(64) };
  const get = (await bookingRoute(new Request('https://preview.invalid/book-a-trip/half-day'), env, f.port, NOW))!;
  const fields = Object.fromEntries([...(await get.text()).matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m => [m[1]!, m[2]!]));
  const outage: AtomicDatabase = { ...f.port, prepare: sql => { if (sql.includes('LEFT JOIN price_versions')) throw new Error('outage'); return f.port.prepare(sql); } };
  const response = (await bookingRoute(new Request('https://preview.invalid/book-a-trip/half-day', { method: 'POST', headers: { Origin: 'https://preview.invalid', Cookie: get.headers.get('Set-Cookie')!.split(';')[0]!, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...fields, kind: 'fishing', name: 'Preserved Angler', action: 'submit' }) }), env, outage, NOW))!;
  assert.equal(response.status, 503); assert.match(await response.text(), /Preserved Angler/); assert.equal(f.count('inquiries'), 0);
});

test('Worker never reads D1 for assets or unknown paths; photo and price outages retain public content', async () => {
  let reads = 0;
  const db = { prepare: () => { reads++; throw new Error('synthetic storage outage'); } } as unknown as D1Database;
  const env = { ...staffEnv, DB: db, ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
  for (const path of ['/assets/public.css', '/assets/lake-athens.jpg', '/unknown-path']) await worker.fetch(new Request(`https://preview.invalid${path}`), env);
  assert.equal(reads, 0);
  for (const path of ['/about', '/lakes']) {
    const page = await worker.fetch(new Request(`https://preview.invalid${path}`),env);
    assert.equal(page.status,200); assert.match(await page.text(),/src="\/assets\//);
  }
  assert.equal(reads,2); reads=0;
  const response = await worker.fetch(new Request('https://preview.invalid/book-a-trip'), env); assert.equal(response.status, 200);
  const html = await response.text(); assert.equal(reads, 3); assert.match(html, /Current trip rates are unavailable/); assert.match(html, /Choose your trip/); assert.doesNotMatch(html, /\$300/);
  const merch=await worker.fetch(new Request('https://preview.invalid/merch'),env);assert.equal(merch.status,200);assert.equal(reads,5);assert.match(await merch.text(),/MERCH COMING SOON/);
});
