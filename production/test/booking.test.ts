import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookingRoute } from '../src/booking-http.ts';
import { INITIAL_PRICES } from '../src/domain/quotes.ts';
import type { RuntimeEnv } from '../src/env.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { bookingFixture, NOW } from './booking-fixture.ts';

const ORIGIN = 'https://preview.invalid';
const PATH = '/book-a-trip/half-day';
const env: RuntimeEnv = { INTAKE_SECRET: 'c'.repeat(64), ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const valid = { kind: 'fishing', species: 'bass', lake: 'lake-athens', duration: 'half-day', partySize: '2', equipment: 'personal',
  equipmentNotes: 'My rods, subject to permission', date: '2026-11-01', name: 'Fixture Angler', email: 'fixture@example.invalid', phone: '9035550123', notes: '<script>private note</script>' };
function fields(html: string) {
  return Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(match => [match[1]!, match[2]!]));
}
async function open(db: AtomicDatabase, path = PATH) {
  const response = await bookingRoute(new Request(ORIGIN + path), env, db, NOW); assert.ok(response);
  return { fields: fields(await response.text()), cookie: response.headers.get('Set-Cookie')!.split(';')[0]!, path };
}
async function post(db: AtomicDatabase, form: Awaited<ReturnType<typeof open>>, patch: Record<string, string> = {}, now = NOW) {
  const response = await bookingRoute(new Request(ORIGIN + form.path, { method: 'POST', headers: {
    Origin: ORIGIN, Cookie: form.cookie, 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': '192.0.2.1',
  }, body: new URLSearchParams({ ...form.fields, ...valid, action: 'submit', ...patch }) }), env, db, now);
  assert.ok(response); return response;
}

test('no-script forms preserve service links, gear, preparation and exact server totals', async t => {
  const f = bookingFixture(); t.after(f.close);
  const fishing = await bookingRoute(new Request(ORIGIN + PATH + '?lake=purtis-creek'), env, f.port, NOW); assert.ok(fishing);
  const html = await fishing.text();
  assert.match(html, /value="purtis-creek" selected/); assert.match(html, /Gear arrangements/); assert.match(html, /Before your trip/);
  assert.match(html, /\$300\.00/); assert.doesNotMatch(html, /<script/);
  const full = await bookingRoute(new Request(ORIGIN + '/book-a-trip/full-day'), env, f.port, NOW); assert.ok(full);
  assert.match(await full.text(), /\$650\.00/);
  const electronics = await bookingRoute(new Request(ORIGIN + '/book-a-trip/electronics-setup'), env, f.port, NOW); assert.ok(electronics);
  const electronicHtml = await electronics.text(); assert.match(electronicHtml, /\$200\.00/); assert.match(electronicHtml, /Athens-area/);
  assert.doesNotMatch(electronicHtml, /name="partySize"/);
});

test('validation preserves escaped corrections and rejects incompatible and oversized fields on the server', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  for (const patch of [{ phone: '' }, { species: 'crappie', lake: 'purtis-creek' }, { lake: 'lake-fork' }, { partySize: '5' }, { name: 'x'.repeat(101) }, { date: '2026-02-30' }, { kind: 'electronics' }]) {
    const response = await post(f.port, form, patch); assert.equal(response.status, 422);
    const html = await response.text(); assert.match(html, /Check your request/); assert.match(html, /Fixture Angler|x{101}/);
    assert.match(html, /&lt;script&gt;private note/); assert.doesNotMatch(html, /<script>private/);
  }
  assert.equal(f.count('inquiries'), 0); assert.equal(f.count('outbox'), 0);
});

test('acceptance atomically saves immutable quote, details, Tyson-only alert, private receipt and quota; replay returns original before validation and stale checks', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  // The first changed service selection requires a server-rendered review.
  const review = await post(f.port, form); assert.equal(review.status, 409);
  form.fields = fields(await review.text());
  const accepted = await post(f.port, form); assert.equal(accepted.status, 303);
  const location = accepted.headers.get('Location'); assert.ok(location);
  assert.equal(f.count('inquiries'), 1); assert.equal(f.count('quotes'), 1); assert.equal(f.count('outbox'), 1);
  assert.equal(f.count('submission_receipts'), 1); assert.equal(f.count('calendar_allocations'), 0);
  const inquiry = f.db.prepare('SELECT details_json,phone FROM inquiries').get();
  assert.match(String(inquiry?.details_json), /My rods/); assert.equal(inquiry?.phone, '+19035550123');
  assert.deepEqual({ ...f.db.prepare('SELECT recipient_key,template FROM outbox').get() }, { recipient_key: 'tyson', template: 'staff-request-received' });
  const before = f.db.prepare('SELECT snapshot_json FROM quotes').get()?.snapshot_json;
  const budget = f.db.prepare('SELECT sum(used) used, sum(reserved) reserved FROM usage_budgets').get();
  f.revise();
  const duplicate = await post(f.port, form, { phone: '', partySize: '3', name: 'Replacement' }, NOW + 3 * 3600000);
  assert.equal(duplicate.status, 303); assert.equal(duplicate.headers.get('Location'), location);
  assert.equal(f.count('quotes'), 1); assert.equal(f.count('outbox'), 1);
  assert.equal(f.db.prepare('SELECT snapshot_json FROM quotes').get()?.snapshot_json, before);
  assert.deepEqual(f.db.prepare('SELECT sum(used) used, sum(reserved) reserved FROM usage_budgets').get(), budget);
  const own = await bookingRoute(new Request(ORIGIN + location, { headers: { Cookie: form.cookie } }), env, f.port, NOW); assert.ok(own);
  const html = await own.text(); assert.equal(own.status, 200); assert.match(html, /Request received/); assert.match(html, /\$300\.00/);
  assert.doesNotMatch(html, /fixture@example|Fixture Angler|My rods|private note/);
  for (const cookie of ['', 'tro_intake=' + 'd'.repeat(64)]) {
    const other = await bookingRoute(new Request(ORIGIN + location, { headers: { Cookie: cookie } }), env, f.port, NOW); assert.equal(other?.status, 404);
  }
  const expired = await bookingRoute(new Request(ORIGIN + location, { headers: { Cookie: form.cookie } }), env, f.port, NOW + 86400000); assert.equal(expired?.status, 404);
});

test('rate changes and in-transaction edits require explicit revised review with total rollback', async t => {
  for (const race of [false, true]) {
    const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
    const review = await post(f.port, form); form.fields = fields(await review.text());
    let edited = false;
    const port: AtomicDatabase = { prepare: f.port.prepare, batch: async queries => {
      if (race && !edited) { edited = true; f.revise(); }
      return f.port.batch(queries);
    } };
    if (!race) f.revise();
    const changed = await post(port, form); assert.equal(changed.status, 409);
    const html = await changed.text(); assert.match(html, /Review the revised breakdown/); assert.match(html, /\$350\.00/);
    for (const table of ['inquiries', 'quotes', 'outbox', 'submission_receipts', 'budget_reservations']) assert.equal(f.count(table), 0, table);
    form.fields = fields(html); const accepted = await post(f.port, form); assert.equal(accepted.status, 303);
    assert.equal(f.db.prepare('SELECT total_cents FROM quotes').get()?.total_cents, 35000);
  }
});

test('late outbox write failure and capacity rejection roll back all records and preserve corrections', async t => {
  for (const capacity of [false, true]) {
    const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
    const review = await post(f.port, form); form.fields = fields(await review.text());
    if (capacity) f.db.exec("UPDATE usage_budgets SET state='stale'");
    else f.db.exec("CREATE TRIGGER fixture_fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fixture write fault'); END");
    const failed = await post(f.port, form); assert.equal(failed.status, 503);
    const html = await failed.text(); assert.match(html, /has not been accepted/); assert.match(html, /Fixture Angler/); assert.doesNotMatch(html, /<h1>Request received/);
    for (const table of ['inquiries', 'quotes', 'outbox', 'submission_receipts', 'budget_reservations', 'private_access']) assert.equal(f.count(table), 0, table);
  }
});

test('simultaneous same intent writes return one winner, with one quote, quota and staff alert', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  const review = await post(f.port, form); form.fields = fields(await review.text());
  const responses = await Promise.all(Array.from({ length: 5 }, () => post(f.port, form)));
  assert.ok(responses.every(response => response.status === 303));
  assert.equal(new Set(responses.map(response => response.headers.get('Location'))).size, 1);
  for (const table of ['inquiries', 'quotes', 'outbox', 'submission_receipts', 'private_access']) assert.equal(f.count(table), 1, table);
  assert.equal(f.db.prepare("SELECT count FROM submission_counters WHERE scope='ip-hour'").get()?.count, 1);
});

test('electronics acceptance requires callback but no fishing fields or surcharge', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port, '/book-a-trip/electronics-setup');
  const response = await post(f.port, form, { kind: 'electronics', species: '', lake: '', duration: '', partySize: '', equipment: '', appointmentNotes: 'Fixture sonar' });
  assert.equal(response.status, 303); assert.equal(f.db.prepare('SELECT total_cents,surcharge_cents FROM quotes').get()?.total_cents, 20000);
  assert.match(String(f.db.prepare('SELECT details_json FROM inquiries').get()?.details_json), /Fixture sonar/);
});

test('origin, signed browser intent, expiry, bounded and ambiguous bodies fail before writes', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  const base = { Origin: ORIGIN, Cookie: form.cookie, 'Content-Type': 'application/x-www-form-urlencoded' };
  for (const [headers, body] of [
    [{ ...base, Origin: 'https://evil.invalid' }, new URLSearchParams(form.fields).toString()],
    [{ ...base, Cookie: '' }, new URLSearchParams(form.fields).toString()],
    [base, new URLSearchParams({ ...form.fields, intent: form.fields.intent + 'bad' }).toString()],
    [base, 'a=' + 'x'.repeat(65537)], [base, 'name=a&name=b'], [{ ...base, 'Content-Type': 'text/plain' }, 'bad'],
  ] as const) {
    const response = await bookingRoute(new Request(ORIGIN + PATH, { method: 'POST', headers, body }), env, f.port, NOW);
    assert.ok(response && [400, 403].includes(response.status));
  }
  assert.equal((await post(f.port, form, {}, NOW + 3 * 3600000)).status, 403);
  assert.equal(f.count('inquiries'), 0);
});

test('site submission limit returns a preserved rate-limit form and does not charge rejected work', async t => {
  const f = bookingFixture(); t.after(f.close); const start = Math.floor(NOW / 86400000) * 86400000;
  f.db.prepare(`INSERT INTO submission_counters(id,scope,subject_hash,window_start_at,expires_at,count)
    VALUES ('full-site','site-day',?,?,?,50)`).run('0'.repeat(64), start, start + 86400000);
  const form = await open(f.port); const review = await post(f.port, form); form.fields = fields(await review.text());
  const denied = await post(f.port, form); assert.equal(denied.status, 429);
  const html = await denied.text(); assert.match(html, /request limit/); assert.match(html, /Fixture Angler/); assert.match(html, /tel:\+19032863878/);
  assert.equal(f.count('inquiries'), 0); assert.equal(f.count('submission_receipts'), 0);
  assert.equal(f.db.prepare('SELECT count FROM submission_counters').get()?.count, 50);
});

test('local setup refresh and next-day/month renewal preserve consumed usage and all reservations', t => {
  const f = bookingFixture(); t.after(f.close);
  f.db.exec("UPDATE usage_budgets SET used=12,reserved=7");
  const later = Date.UTC(2026, 10, 1, 12); f.db.exec(localBudgetSql(later, 9000));
  const rows = f.db.prepare('SELECT * FROM usage_budgets').all();
  for (const row of rows) {
    assert.ok(Number(row.window_start_at) <= later && Number(row.window_end_at) > later);
    assert.equal(row.reserved, 7); assert.equal(row.used, row.id === 'intake-storage' ? 9000 : 12);
    assert.equal(row.measured_at, later); assert.equal(row.fresh_until_at, later + 300000);
  }
  const plan = f.db.prepare('EXPLAIN QUERY PLAN SELECT * FROM price_versions ORDER BY created_at DESC,id DESC LIMIT 1').all();
  assert.match(JSON.stringify(plan), /price_versions_current/); assert.doesNotMatch(JSON.stringify(plan), /TEMP B-TREE/);
  assert.equal(INITIAL_PRICES.rates.base.bassHalf, 30000);
});
