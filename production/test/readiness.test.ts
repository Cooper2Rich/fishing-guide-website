import { seasonalDraft } from './readiness-fixture.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLOSED_READINESS, currentReadiness, currentServicePolicy, readinessContext, readinessEdit, saveReadiness } from '../src/readiness.ts';
import { serviceErrors } from '../src/domain/services.ts';
import type { ServiceSelection } from '../src/domain/services.ts';
import { createApprovalQuote, createRequestQuote, INITIAL_PRICES } from '../src/domain/quotes.ts';
import { validateBooking } from '../src/domain/validation.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { bookingRoute } from '../src/booking-http.ts';
import { renderPublicPage } from '../src/public-pages.ts';
import { saveBooking } from '../src/booking-store.ts';
import { STAFF_NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { readableDetails } from '../src/workspace-view.ts';


const selection: ServiceSelection = { kind: 'fishing', species: 'crappie', lake: 'lake-athens', duration: 'half-day', partySize: 2 };
const valid = { kind: 'fishing', species: 'crappie', lake: 'lake-athens', duration: 'half-day', partySize: '2', equipment: 'provided', date: '2026-11-01', name: 'Season Fixture', email: 'season@example.invalid', phone: '9035550123', notes: '<fixture>' };
const hidden = (html: string) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m => [m[1]!, m[2]!]));
const staffPost = (cookie: string, fields: Record<string, string>, headers: Record<string, string> = {}) => new Request('https://preview.invalid/guide/services', { method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields) });

test('seasonal policy has inclusive actual dates, future windows, expiration and exact approved matrix for requests and approval quotes', () => {
  const readiness = readinessEdit(seasonalDraft()).readiness;
  for (const species of ['crappie', 'white-bass-hybrids'] as const) for (const lake of ['lake-athens', 'cedar-creek', 'purtis-creek'] as const) for (const duration of ['half-day', 'full-day'] as const) {
    const s: ServiceSelection = { ...selection, species, lake, duration };
    for (const date of ['2026-10-31', '2026-11-01', '2026-11-03', '2026-11-04']) {
      const allowed = lake !== 'purtis-creek' && (species === 'crappie' || lake === 'cedar-creek' && duration === 'half-day') && date >= '2026-11-01' && date <= '2026-11-03';
      const context = readinessContext(readiness, '2026-10-19', date);
      assert.equal(Object.keys(serviceErrors(s, context)).length === 0, allowed, JSON.stringify({ s, date }));
      const request = createRequestQuote('fixture', 1, selection, INITIAL_PRICES, INITIAL_PRICES.id, { ...readinessContext(readiness, '2026-10-19'), date: '2026-11-01' }); assert.ok(request.ok);
      if (allowed) assert.equal(createApprovalQuote(request.quote, 1, s, INITIAL_PRICES, { ...context, date }).approvedDate, date);
      else assert.throws(() => createApprovalQuote(request.quote, 1, s, INITIAL_PRICES, { ...context, date }));
    }
  }
  assert.ok(Object.keys(serviceErrors(selection, readinessContext(readiness, '2026-11-04', '2026-11-01'))).length);
  for (const patch of [{ 'crappie-athens-approach': '' }, { 'crappie-athens-equipment': ' ' }, { 'crappie-athens-startsOn': '2026-02-30' }, { 'crappie-athens-endsOn': '2026-10-01' }, { role: 'tyson' }, { 'hybrids-cedar-open': 'yes' }]) assert.throws(() => readinessEdit(seasonalDraft(undefined, patch)));
  assert.throws(() => readinessEdit(seasonalDraft(undefined, { 'crappie-athens-equipment': 'x'.repeat(2001) })));
});

test('unconfigured seasonal requests persist without bypassing approval or lake restrictions', async t => {
  const fixture = await staffFixture(); t.after(fixture.close); fixture.db.exec(localBudgetSql(STAFF_NOW, 0));
  const readiness = await currentReadiness(fixture.port);
  const context = { ...readinessContext(readiness, '2026-10-19', valid.date), requestOnly: true };
  const input = validateBooking(valid, { ...context, today: '2026-10-19' }); assert.ok(input.ok);
  const quote = createRequestQuote('season-pending', 1, selection, INITIAL_PRICES, INITIAL_PRICES.id, { ...context, date: valid.date }); assert.ok(quote.ok);
  await saveBooking(fixture.port, input.value, quote.quote, 'd'.repeat(64), 'e'.repeat(64), 'f'.repeat(64), STAFF_NOW, readiness.id);
  assert.equal(fixture.db.prepare('SELECT count(*) n FROM inquiries').get()?.n, 1);
  assert.throws(() => createApprovalQuote(quote.quote, 1, selection, INITIAL_PRICES, { ...context, date: valid.date }));
  assert.ok(Object.keys(serviceErrors({ ...selection, lake: 'purtis-creek' }, context)).length);
  assert.ok(Object.keys(serviceErrors({ ...selection, species: 'white-bass-hybrids', lake: 'cedar-creek', duration: 'full-day' }, context)).length);
  assert.equal(validateBooking({ ...valid, date: '2026-10-18' }, { ...context, today: '2026-10-19' }).ok, false);
});

test('protected native editor uses Tyson guard, bound CSRF/origin, stale CAS and retains drafts on invalid, write and post-write reread failures', async t => {
  const f = await staffFixture(); t.after(f.close); const tyson = await f.login(); const cooper = await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
  assert.equal((await currentReadiness(f.port)).id, CLOSED_READINESS);
  const fields = { ...seasonalDraft(), csrf: tyson.csrf };
  const get = (await workspaceRoute(staffRequest('/guide/services', cooper.cookie), staffEnv, f.deps))!;
  assert.match(await get.text(), /View only.*Tyson must sign in/s);
  for (const [cookie, csrf, status] of [['', '', 401], [cooper.cookie, cooper.csrf, 403], [tyson.cookie, 'forged', 403]] as const) assert.equal((await workspaceRoute(staffPost(cookie, { ...fields, csrf }), staffEnv, f.deps))?.status, status);
  for (const headers of [{ Origin: 'https://hostile.invalid' }, { Origin: 'null' }, { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await workspaceRoute(staffPost(tyson.cookie, fields, headers), staffEnv, f.deps))?.status, 403);
  assert.equal((await workspaceRoute(staffPost(tyson.cookie, fields, { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), staffEnv, f.deps))?.status, 303);
  assert.equal((await workspaceRoute(staffPost(tyson.cookie, fields), staffEnv, f.deps))?.status, 303);
  const stale = (await workspaceRoute(staffPost(tyson.cookie, { ...fields, operation: crypto.randomUUID(), 'crappie-athens-approach': '<draft>' }), staffEnv, f.deps))!;
  assert.equal(stale.status, 409); assert.match(await stale.text(), /Tyson changed.*&lt;draft&gt;/s);
  const current = await currentReadiness(f.port); const fresh = { ...seasonalDraft(current.id), csrf: tyson.csrf, 'crappie-athens-equipment': 'Preserved equipment' };
  const invalid = (await workspaceRoute(staffPost(tyson.cookie, { ...fresh, 'crappie-athens-startsOn': '2026-02-30' }), staffEnv, f.deps))!; assert.equal(invalid.status, 400); assert.match(await invalid.text(), /Preserved equipment/);
  let reads = 0;
  const outage: AtomicDatabase = { ...f.port, prepare: sql => { if (sql.includes('LEFT JOIN service_readiness_versions') && ++reads > 1) throw new Error('reread outage'); return f.port.prepare(sql); }, batch: async queries => { await f.port.batch(queries); throw new Error('lost write response'); } };
  const failed = (await workspaceRoute(staffPost(tyson.cookie, fresh), staffEnv, { ...f.deps, db: outage }))!;
  assert.equal(failed.status, 503); assert.match(await failed.text(), /could not be refreshed.*Preserved equipment/s);
  assert.equal((await currentReadiness(f.port)).id, readinessEdit(fresh).readiness.id);
  assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action='service-readiness.update' AND actor_id <> 'owner-fixture'").get()?.n, 0);
});

test('public seasonal cards, form eligibility and customer estimates use current readiness, date boundaries and revised arrangement review', async t => {
  const f = await staffFixture(); t.after(f.close); f.db.exec(localBudgetSql(STAFF_NOW, 0));
  const env = { ...staffEnv, INTAKE_SECRET: 'c'.repeat(64) }; const path = '/book-a-trip/half-day';
  let readiness = await currentReadiness(f.port);
  assert.match(renderPublicPage('/about/seasonal-trips', false, INITIAL_PRICES, readiness, STAFF_NOW)!.match(/<main[\s\S]*?<\/main>/)![0], /href="\/book-a-trip\/(?:half-day|full-day)/);
  assert.equal(await saveReadiness(f.port, 'owner-fixture', readinessEdit(seasonalDraft()), STAFF_NOW), 'saved'); readiness = await currentReadiness(f.port);
  const publicHtml = renderPublicPage('/about/seasonal-trips', false, INITIAL_PRICES, readiness, STAFF_NOW)!;
  assert.match(publicHtml, /id="white-bass-hybrids"/);
  assert.match(publicHtml, /Little moments\./);
  assert.match(publicHtml, /family-fishing.jpg/);
  assert.match(publicHtml, /seasonal-trip-card/);
  for (const path of ['/faq', '/book-a-trip/half-day', '/book-a-trip/full-day']) {
    const content = renderPublicPage(path, false, INITIAL_PRICES, readiness, STAFF_NOW)!;
    assert.doesNotMatch(content, /Seasonal online requests stay unavailable|Seasonal windows and required equipment are not configured/);
    assert.match(content, /seasonal|Seasonal/);
  }
  assert.match(publicHtml, /2026-11-01 through 2026-11-03/); assert.match(publicHtml, /Synthetic fixture equipment/); assert.doesNotMatch(publicHtml, /full-day\?type=white-bass/);
  const get = (await bookingRoute(new Request(`https://preview.invalid${path}?type=crappie&lake=lake-athens`), env, f.port, STAFF_NOW))!;
  const html = await get.text(); assert.doesNotMatch(html, /<script/); assert.match(html, /value="crappie" selected>/); assert.match(html, /rods and live bait included/);
  let fields = hidden(html); const cookie = get.headers.get('Set-Cookie')!.split(';')[0]!;
  const post = async (patch: Record<string, string> = {}, port = f.port, now = STAFF_NOW) => (await bookingRoute(new Request(`https://preview.invalid${path}`, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': '192.0.2.30' }, body: new URLSearchParams({ ...fields, ...valid, action: 'submit', ...patch }) }), env, port, now))!;
  for (const date of ['2026-10-31', '2026-11-04']) { const review = await post({ date }); assert.equal(review.status, 409); assert.match(await review.text(), /Season Fixture/); }
  for (const date of ['2026-11-01', '2026-11-03']) { const review = await post({ date }); assert.equal(review.status, 409); const body = await review.text(); assert.match(body, /Crappie · Half-day/); assert.match(body, /Synthetic fixture equipment/); }
  const review = await post(); fields = hidden(await review.text());
  await saveReadiness(f.port, 'owner-fixture', readinessEdit(seasonalDraft(readiness.id, { 'crappie-athens-approach': 'Revised synthetic approach' })), STAFF_NOW);
  const revised = await post(); assert.equal(revised.status, 409); const revisedHtml = await revised.text(); assert.match(revisedHtml, /Revised synthetic approach/); fields = hidden(revisedHtml);
  assert.equal((await post()).status, 303);
  const saved = JSON.parse(String(f.db.prepare('SELECT details_json FROM inquiries').get()?.details_json)); assert.equal(saved.seasonalReadiness.windows[0].approach, 'Revised synthetic approach');
  const current = await currentReadiness(f.port); const expired = renderPublicPage('/about/seasonal-trips', false, INITIAL_PRICES, current, Date.UTC(2026, 10, 4, 12))!; assert.match(expired, /Season expired/);
});

test('seasonal closing race revalidates preserved form and rolls back intake; readiness read outages leave bass and electronics usable', async t => {
  const f = await staffFixture(); t.after(f.close); f.db.exec(localBudgetSql(STAFF_NOW, 0));
  await saveReadiness(f.port, 'owner-fixture', readinessEdit(seasonalDraft()), STAFF_NOW);
  const readiness = await currentReadiness(f.port); const context = readinessContext(readiness, '2026-10-19', valid.date);
  const input = validateBooking(valid, { ...context, today: '2026-10-19' }); assert.ok(input.ok);
  const quote = createRequestQuote('season-race', 1, selection, INITIAL_PRICES, INITIAL_PRICES.id, { ...context, date: valid.date }); assert.ok(quote.ok);
  const race: AtomicDatabase = { ...f.port, batch: async queries => { await saveReadiness(f.port, 'owner-fixture', readinessEdit(seasonalDraft(readiness.id, { 'crappie-athens-open': 'closed' })), STAFF_NOW); return f.port.batch(queries); } };
  await assert.rejects(() => saveBooking(race, input.value, quote.quote, 'a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64), STAFF_NOW, readiness.id));
  for (const table of ['inquiries', 'quotes', 'submission_receipts', 'outbox', 'budget_reservations']) assert.equal(f.db.prepare(`SELECT count(*) n FROM ${table}`).get()?.n, 0);
  assert.ok(Object.keys((await currentServicePolicy(f.port, selection, valid.date, STAFF_NOW)).errors).length);
  const outage: AtomicDatabase = { ...f.port, prepare: sql => { if (sql.includes('LEFT JOIN service_readiness_versions')) throw new Error('outage'); return f.port.prepare(sql); } };
  for (const path of ['/book-a-trip/half-day', '/book-a-trip/electronics-setup']) {
    const response = (await bookingRoute(new Request(`https://preview.invalid${path}`), { ...staffEnv, INTAKE_SECRET: 'c'.repeat(64) }, outage, STAFF_NOW))!; assert.equal(response.status, 200); assert.match(await response.text(), /Trip estimate/);
  }
});

test('maximum Unicode and JSON-escaped seasonal details reserve measured storage and capacity rejection rolls back all acceptance', async t => {
  const f = await staffFixture(); t.after(f.close); f.db.exec(localBudgetSql(STAFF_NOW, 0));
  const patch = Object.fromEntries(['crappie-athens', 'crappie-cedar'].flatMap(key => [
    [`${key}-approach`, '\u0001'.repeat(2000)], [`${key}-equipment`, '界'.repeat(2000)],
  ]));
  await saveReadiness(f.port, 'owner-fixture', readinessEdit(seasonalDraft(undefined, patch)), STAFF_NOW);
  const readiness = await currentReadiness(f.port); const context = readinessContext(readiness, '2026-10-19', valid.date);
  const input = validateBooking({ ...valid, lake: 'discussion', notes: '界'.repeat(2000), equipment: 'personal', equipmentNotes: '界'.repeat(2000) }, { ...context, today: '2026-10-19' }); assert.ok(input.ok);
  const quote = createRequestQuote('maximum-season', 1, input.value.selection, INITIAL_PRICES, INITIAL_PRICES.id, { ...context, date: valid.date }); assert.ok(quote.ok);
  f.db.prepare("UPDATE usage_budgets SET used = 199950000 WHERE id = 'intake-storage'").run();
  const save = () => saveBooking(f.port, input.value, quote.quote, 'd'.repeat(64), 'e'.repeat(64), 'f'.repeat(64), STAFF_NOW, readiness.id);
  await assert.rejects(save);
  for (const table of ['inquiries', 'quotes', 'outbox', 'submission_receipts', 'budget_reservations']) assert.equal(f.db.prepare(`SELECT count(*) n FROM ${table}`).get()?.n, 0, table);
  f.db.prepare("UPDATE usage_budgets SET used = 0 WHERE id = 'intake-storage'").run();
  await save();
  const details = String(f.db.prepare('SELECT details_json FROM inquiries').get()?.details_json);
  const snapshot: unknown = JSON.parse(details).seasonalReadiness;
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  assert.ok(bytes > 30000);
  assert.equal(f.db.prepare("SELECT units FROM budget_reservations WHERE budget_id = 'intake-storage'").get()?.units, 30000 + bytes + 1000);
  assert.match(readableDetails(details), /Original seasonal version/);
  assert.match(readableDetails(details), /Original season 2 equipment/);
});
