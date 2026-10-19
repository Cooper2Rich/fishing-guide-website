import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.ts';
import { recommendationRoute } from '../src/recommendation-http.ts';
import { draftRecommendationConversion } from '../src/domain/recommendation-conversion.ts';
import { INITIAL_PRICES } from '../src/domain/quotes.ts';
import { RECOMMENDATION_LAKES, validateBooking, validateRecommendation } from '../src/domain/validation.ts';
import type { RuntimeEnv } from '../src/env.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { bookingFixture, NOW } from './booking-fixture.ts';

const ORIGIN = 'https://preview.invalid'; const PATH = '/lakes/other-texas';
const env: RuntimeEnv = { APP_ENV: 'preview', PROVIDER_MODE: 'disabled', INTAKE_SECRET: 'c'.repeat(64), ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const valid = { water: 'Lake Fork', name: 'Fixture Recommendation', email: 'fixture@example.invalid', notes: '<script>private note</script>' };
async function open(db: AtomicDatabase) {
  const response = await recommendationRoute(new Request(ORIGIN + PATH), env, db, NOW); assert.ok(response);
  const html = await response.text();
  return { token: html.match(/name="intent" value="([^"]+)"/)![1]!, cookie: response.headers.get('Set-Cookie')!.split(';')[0]!, html };
}
async function post(db: AtomicDatabase, form: Awaited<ReturnType<typeof open>>, patch: Record<string, string> = {}, now = NOW) {
  const response = await recommendationRoute(new Request(ORIGIN + PATH, { method: 'POST', headers: {
    Origin: ORIGIN, Cookie: form.cookie, 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': '192.0.2.1',
  }, body: new URLSearchParams({ intent: form.token, ...valid, ...patch }) }), env, db, now);
  assert.ok(response); return response;
}

test('short native form preserves every approved lake; only name/email contact fields are required; fallback and headers stay safe', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  assert.equal(RECOMMENDATION_LAKES.length, 41);
  for (const water of RECOMMENDATION_LAKES) assert.ok(form.html.includes(water.replaceAll("'", '&#39;')));
  assert.match(form.html, /Other East Texas lake \/ town/); assert.match(form.html, /name="otherWater"/);
  assert.doesNotMatch(form.html, /name="(?:date|partySize|duration|package|price|deposit|estimate)"|<script/);
  assert.match(form.html, /name="name"[^>]+required/); assert.match(form.html, /name="email"[^>]+required/);
  assert.doesNotMatch(form.html, /name="phone"[^>]+required|name="notes"[^>]+required/);
  const fallback = await worker.fetch(new Request(ORIGIN + PATH), { ASSETS: env.ASSETS, APP_ENV: 'preview', PROVIDER_MODE: 'disabled' });
  assert.match(await fallback.text(), /Send recommendation<\/button>|disabled/);
  assert.equal(fallback.headers.get('Referrer-Policy'), 'same-origin');
  const privateResponse = await worker.fetch(new Request(ORIGIN + '/recommendation-received'), env);
  assert.equal(privateResponse.headers.get('Referrer-Policy'), 'no-referrer');
  const health = await worker.fetch(new Request(ORIGIN + '/api/health'), env); assert.equal(health.headers.get('Referrer-Policy'), 'no-referrer');
});

test('corrections preserve Other lake/town and escaped values; bounded fields and purchase attempts fail without writes', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  for (const patch of [{ water: 'other', otherWater: '' }, { email: 'bad' }, { phone: 'bad' }, { name: 'x'.repeat(101) },
    { notes: 'x'.repeat(2001) }, { otherWater: 'x'.repeat(121) }, { water: 'Not listed' }, { package: 'full-day' }, { date: '2026-11-01' }]) {
    const response = await post(f.port, form, patch); assert.equal(response.status, 422);
    const html = await response.text(); assert.match(html, /Check your recommendation/);
    assert.match(html, /Fixture Recommendation|x{101}/); assert.doesNotMatch(html, /<script>private/);
  }
  const other = await post(f.port, form, { water: 'other', otherWater: 'Fixture lake near Tyler', email: 'bad' });
  assert.match(await other.text(), /Fixture lake near Tyler/);
  assert.equal(f.count('inquiries'), 0); assert.equal(f.count('outbox'), 0);
});

test('concurrent acceptance saves original water, optional phone, private receipt and Tyson-only intent atomically; replay never charges again', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  const results = await Promise.all(Array.from({ length: 5 }, () => post(f.port, form)));
  assert.ok(results.every(r => r.status === 303)); const location = results[0]!.headers.get('Location')!;
  assert.equal(new Set(results.map(r => r.headers.get('Location'))).size, 1);
  for (const table of ['inquiries', 'outbox', 'submission_receipts', 'private_access']) assert.equal(f.count(table), 1, table);
  for (const table of ['quotes', 'calendar_allocations']) assert.equal(f.count(table), 0, table);
  const original = f.db.prepare('SELECT * FROM inquiries').get(); assert.equal(original?.phone, null);
  assert.equal(original?.kind, 'recommendation'); assert.equal(original?.business_state, 'requested');
  assert.deepEqual(JSON.parse(String(original?.details_json)), { water: 'Lake Fork', otherWater: '' });
  assert.deepEqual({ ...f.db.prepare('SELECT recipient_key,template FROM outbox').get() }, { recipient_key: 'tyson', template: 'staff-recommendation-received' });
  const budget = f.db.prepare('SELECT sum(used) used,sum(reserved) reserved FROM usage_budgets').get();
  const duplicate = await post(f.port, form, { water: 'Lake Athens', name: '', email: '' }, NOW + 3 * 3600000);
  assert.equal(duplicate.status, 303); assert.equal(duplicate.headers.get('Location'), location);
  assert.deepEqual(f.db.prepare('SELECT * FROM inquiries').get(), original);
  assert.deepEqual(f.db.prepare('SELECT sum(used) used,sum(reserved) reserved FROM usage_budgets').get(), budget);
  assert.equal(f.db.prepare("SELECT count FROM submission_counters WHERE scope='ip-hour'").get()?.count, 1);
  const own = await recommendationRoute(new Request(ORIGIN + location, { headers: { Cookie: form.cookie } }), env, f.port, NOW); assert.equal(own?.status, 200);
  const html = await own!.text(); assert.match(html, /Recommendation received/); assert.match(html, /Lake Fork/);
  assert.doesNotMatch(html, /fixture@example|Fixture Recommendation|private note|checkout|href="[^"]*pay|Trip estimate/);
  for (const cookie of ['', 'tro_intake=' + 'd'.repeat(64)]) assert.equal((await recommendationRoute(new Request(ORIGIN + location, { headers: { Cookie: cookie } }), env, f.port, NOW))?.status, 404);
  assert.equal((await recommendationRoute(new Request(ORIGIN + location, { headers: { Cookie: form.cookie } }), env, f.port, NOW + 86400000))?.status, 404);
});

test('late write failures, stale capacity and storage reads preserve corrections and roll back quota, reservations and alerts', async t => {
  for (const failure of ['outbox', 'capacity', 'read']) {
    const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
    if (failure === 'capacity') f.db.exec("UPDATE usage_budgets SET state='stale'");
    if (failure === 'outbox') f.db.exec("CREATE TRIGGER fixture_fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fixture fault'); END");
    const port = failure === 'read' ? { ...f.port, prepare: () => { throw new Error('unavailable'); } } : f.port;
    const response = await post(port, form); assert.equal(response.status, 503);
    const html = await response.text(); assert.match(html, /has been accepted|have been accepted/); assert.match(html, /Fixture Recommendation/); assert.match(html, /&lt;script&gt;private note/);
    assert.doesNotMatch(html, /<h1>Recommendation received/);
    for (const table of ['inquiries', 'outbox', 'submission_receipts', 'submission_counters', 'budget_reservations', 'private_access']) assert.equal(f.count(table), 0, table);
  }
});

test('origin, cookie, tampered/expired intent, ambiguous or oversized bodies fail before persistence; site quota preserves corrections', async t => {
  const f = bookingFixture(); t.after(f.close); const form = await open(f.port);
  const base = { Origin: ORIGIN, Cookie: form.cookie, 'Content-Type': 'application/x-www-form-urlencoded' };
  for (const [headers, body] of [
    [{ ...base, Origin: 'null' }, ''], [{ ...base, Origin: 'https://evil.invalid' }, ''], [{ ...base, Cookie: '' }, ''],
    [base, new URLSearchParams({ intent: form.token + 'bad' }).toString()], [base, 'name=a&name=b'], [base, 'a=' + 'x'.repeat(65537)], [base, 'name=%FF'], [base, 'name=%q'],
    [{ ...base, 'Content-Type': 'text/plain' }, 'bad'], [base, new URLSearchParams({ intent: form.token + '.extra' }).toString()],
  ] as const) {
    const response = await recommendationRoute(new Request(ORIGIN + PATH, { method: 'POST', headers, body }), env, f.port, NOW);
    assert.ok(response && [400, 403].includes(response.status));
  }
  assert.equal((await post(f.port, form, {}, NOW + 3 * 3600000)).status, 403);
  f.db.prepare(`INSERT INTO submission_counters(id,scope,subject_hash,window_start_at,expires_at,count) VALUES ('full','site-day',?,?,?,50)`)
    .run('0'.repeat(64), Math.floor(NOW / 86400000) * 86400000, (Math.floor(NOW / 86400000) + 1) * 86400000);
  const limited = await post(f.port, form); assert.equal(limited.status, 429); assert.match(await limited.text(), /Fixture Recommendation/);
  assert.equal(f.count('inquiries'), 0); assert.equal(f.count('outbox'), 0);
});

test('linked conversion requires complete callback/date/service details and a quote; original nonstandard water needs explicit discussion and future Tyson approval', () => {
  const input = validateRecommendation(valid); assert.ok(input.ok);
  const source = { id: 'original-recommendation', input: input.value };
  const details = { kind: 'fishing', species: 'bass', lake: 'discussion', duration: 'half-day', partySize: '2', equipment: 'provided',
    name: valid.name, email: valid.email, phone: '9035550123', date: '2026-11-01' };
  const draft = (patch = {}) => draftRecommendationConversion(source, { ...details, ...patch }, { today: '2026-10-19' }, INITIAL_PRICES, 'linked-booking');
  for (const patch of [{ phone: '' }, { date: '' }, { partySize: '' }, { duration: '' }, { lake: 'lake-athens' }]) assert.throws(() => draft(patch));
  const conversion = draft(); assert.equal(conversion.sourceRecommendationId, source.id);
  assert.deepEqual(conversion.originalWater, { water: 'Lake Fork', otherWater: '' });
  assert.equal(conversion.state, 'awaiting-tyson-feasibility-and-slot-approval');
  assert.equal(conversion.requestQuote.breakdown.selection.kind, 'fishing');
  assert.equal(conversion.requestQuote.breakdown.totalCents, 30000);
  assert.equal(source.input.water, 'Lake Fork'); assert.ok(!('checkout' in conversion));
});

test('nonstandard water conversion stays bass-only even when seasonal services are ready; offered lakes retain their valid services', () => {
  const context = { today: '2026-10-19', seasonalWindows: [
    { species: 'crappie', lake: 'lake-athens', startsOn: '2027-03-01', endsOn: '2027-04-30', approach: 'Brush piles', equipment: 'Live bait and rods' },
    { species: 'white-bass-hybrids', lake: 'cedar-creek', startsOn: '2027-03-01', endsOn: '2027-04-30', approach: 'Tyson-confirmed approach', equipment: 'Tyson-confirmed equipment' },
  ] } as const;
  const details = { kind: 'fishing', species: 'bass', lake: 'discussion', duration: 'half-day', partySize: '2', equipment: 'provided',
    name: valid.name, email: valid.email, phone: '9035550123', date: '2027-03-20' };
  const sourceFor = (water: string) => {
    const input = validateRecommendation({ ...valid, water, otherWater: water === 'other' ? 'Fixture lake near Tyler' : '' });
    assert.ok(input.ok); return { id: 'original-recommendation', input: input.value };
  };
  for (const water of ['Lake Fork', 'other']) {
    const source = sourceFor(water);
    for (const species of ['crappie', 'white-bass-hybrids']) {
      const fields = { ...details, species };
      assert.ok(validateBooking(fields, context).ok, 'The seasonal fixture must pass ordinary booking validation.');
      assert.throws(() => draftRecommendationConversion(source, fields, context, INITIAL_PRICES, 'linked-booking'), /bass/i);
    }
    for (const duration of ['half-day', 'full-day']) {
      const conversion = draftRecommendationConversion(source, { ...details, duration }, context, INITIAL_PRICES, 'linked-booking');
      assert.equal(conversion.originalWater.water, water);
      assert.equal(conversion.booking.selection.kind, 'fishing');
      assert.equal(conversion.requestQuote.breakdown.totalCents, duration === 'half-day' ? 30000 : 65000);
    }
  }
  for (const [water, lake, species, duration] of [
    ['Lake Athens', 'lake-athens', 'crappie', 'full-day'],
    ['Purtis Creek State Park Lake', 'purtis-creek', 'bass', 'full-day'],
    ['Cedar Creek Reservoir', 'cedar-creek', 'white-bass-hybrids', 'half-day'],
  ] as const) {
    const conversion = draftRecommendationConversion(sourceFor(water), { ...details, lake, species, duration }, context, INITIAL_PRICES, 'linked-booking');
    assert.equal(conversion.originalWater.water, water);
    assert.equal(conversion.booking.selection.kind, 'fishing');
  }
});
