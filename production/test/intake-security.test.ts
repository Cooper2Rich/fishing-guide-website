import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookingFixture, NOW } from './booking-fixture.ts';
import { bookingRoute } from '../src/booking-http.ts';
import { recommendationRoute } from '../src/recommendation-http.ts';
import { managedIntakeSecret } from '../src/intake-security.ts';

const env = { APP_ENV: 'live', PROVIDER_MODE: 'disabled', MANAGED_INTAKE_ENABLED: 'true', ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const hidden = (html: string) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(match => [match[1]!, match[2]!]));
const input = { kind: 'fishing', species: 'bass', lake: 'discussion', duration: 'half-day', partySize: '3', equipment: 'provided', date: '2026-11-01', name: 'Synthetic managed fixture', email: 'managed@example.invalid', phone: '9035550123', notes: 'Synthetic offline fixture' };

test('server-managed verification is stable, isolated by environment and never exposed', async t => {
  const fixture = bookingFixture(); t.after(fixture.close);
  const secrets = await Promise.all(Array.from({ length: 6 }, () => managedIntakeSecret(fixture.port, 'live', NOW)));
  assert.match(secrets[0]!, /^[a-f0-9]{64}$/); assert.equal(new Set(secrets).size, 1);
  assert.notEqual(await managedIntakeSecret(fixture.port, 'preview', NOW), secrets[0]);
  const response = (await bookingRoute(new Request('https://example.invalid/book-a-trip/half-day'), env, fixture.port, NOW))!;
  assert.equal(response.status, 200); const html = await response.text(); assert.match(html, /<form/); assert.ok(!html.includes(secrets[0]!));
  assert.ok(!response.headers.get('Set-Cookie')!.includes(secrets[0]!));
});
test('an explicitly invalid operator key is not silently replaced', async t => {
  const fixture = bookingFixture(); t.after(fixture.close);
  const response = (await bookingRoute(new Request('https://example.invalid/book-a-trip/half-day'), { ...env, INTAKE_SECRET: 'invalid' }, fixture.port, NOW))!;
  assert.equal(response.status, 200); assert.doesNotMatch(await response.text(), /<form/);
  assert.equal(fixture.db.prepare('SELECT count(*) AS count FROM intake_security').get()!.count, 0);
});
test('managed intake keeps phone fallback for unknown, stale or paused capacity', async t => {
  const fixture = bookingFixture(); t.after(fixture.close);
  for (const state of ['unknown', 'stale', 'paused']) {
    fixture.db.prepare('UPDATE usage_budgets SET state = ?').run(state);
    for (const path of ['/book-a-trip/half-day', '/lakes/other-texas']) {
      const response = path.startsWith('/book')
        ? (await bookingRoute(new Request('https://example.invalid' + path), env, fixture.port, NOW))!
        : (await recommendationRoute(new Request('https://example.invalid' + path), env, fixture.port, NOW))!;
      assert.equal(response.status, 200); const html = await response.text();
      assert.doesNotMatch(html, /<form/); assert.match(html, /tel:\+19032863878/);
    }
  }
  assert.equal(fixture.count('inquiries'), 0);
});

test('requests verify and commit without an operator key, rejecting forgery and cross-site posts', async t => {
  const fixture = bookingFixture(); t.after(fixture.close);
  const path = 'https://example.invalid/book-a-trip/half-day';
  const form = (await bookingRoute(new Request(path), env, fixture.port, NOW))!;
  const cookie = form.headers.get('Set-Cookie')!.split(';')[0]!; let fields = hidden(await form.text());
  const post = async (patch: Record<string, string> = {}, origin = 'https://example.invalid') => (await bookingRoute(new Request(path, { method: 'POST', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': '192.0.2.99' }, body: new URLSearchParams({ ...fields, ...input, action: 'submit', ...patch }) }), env, fixture.port, NOW))!;
  assert.equal((await post({ intent: 'forged' })).status, 403);
  assert.equal((await post({}, 'https://hostile.invalid')).status, 403);
  assert.equal(fixture.count('inquiries'), 0);
  const review = await post(); assert.equal(review.status, 409); fields = hidden(await review.text());
  const accepted = await post(); assert.equal(accepted.status, 303); assert.equal(fixture.count('inquiries'), 1);
  const replay = await post(); assert.equal(replay.headers.get('Location'), accepted.headers.get('Location')); assert.equal(fixture.count('inquiries'), 1);
  const receiptUrl = 'https://example.invalid' + accepted.headers.get('Location');
  assert.equal((await bookingRoute(new Request(receiptUrl, { headers: { Cookie: cookie } }), env, fixture.port, NOW))!.status, 200);
  assert.equal((await bookingRoute(new Request(receiptUrl), env, fixture.port, NOW))!.status, 404);
});

test('recommendations use managed verification without sending email or creating a reservation', async t => {
  const fixture = bookingFixture(); t.after(fixture.close);
  const path = 'https://example.invalid/lakes/other-texas';
  const form = (await recommendationRoute(new Request(path), env, fixture.port, NOW))!;
  assert.equal(form.status, 200); assert.match(await form.text(), /<form/);
  assert.equal(fixture.count('calendar_allocations'), 0);
});
