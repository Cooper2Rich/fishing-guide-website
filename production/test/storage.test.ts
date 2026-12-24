import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INITIAL_PRICES, createApprovalQuote, createPriceVersion, createRequestQuote } from '../src/domain/quotes.ts';
import type { InquiryRow, QuoteRow } from '../src/storage/records.ts';
import { fixture } from './sqlite-fixture.ts';

const NOW = Date.UTC(2026, 9, 19, 12);
const HOUR = 3_600_000;
const HASH = 'a'.repeat(64);
function inquiry(id = 'request-1', overrides: Partial<InquiryRow> = {}): InquiryRow {
  return { id, reference: `REF-${id}`, intent_key: `intent-${id}`, kind: 'fishing', name: 'Fixture Angler',
    email: 'angler@example.invalid', phone: '903-555-0100', notes: '', details_json: '{}',
    source_recommendation_id: null, business_state: 'requested', archived: 0, follow_up: '',
    created_at: NOW, received_at: NOW, updated_at: NOW, version: 1, ...overrides };
}
function requestQuote(id = 'request-1') {
  const result = createRequestQuote(id, 1, { kind: 'fishing', species: 'bass', lake: 'cedar-creek',
    duration: 'half-day', partySize: 3 }, INITIAL_PRICES, INITIAL_PRICES.id, { date: '2026-10-25' });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error('Fixture price mismatch.');
  return result.quote;
}
async function seed(f: ReturnType<typeof fixture>) {
  const r = f.repositories;
  await r.records('administrators').insert({ id: 'tyson', google_subject: 'fixture-tyson', role: 'tyson', enabled: 1, created_at: NOW, version: 1 });
  await r.records('administrators').insert({ id: 'cooper', google_subject: 'fixture-cooper', role: 'cooper', enabled: 1, created_at: NOW, version: 1 });
  await r.records('inquiries').insert(inquiry());
  await r.insertPriceVersion(INITIAL_PRICES, NOW, null);
  await r.insertQuote('quote-request', 'request-1', requestQuote(), null, NOW);
  const quote = createApprovalQuote(requestQuote(), 1, requestQuote().breakdown.selection, INITIAL_PRICES, { date: '2026-10-25' });
  await r.insertQuote('quote-approval', 'request-1', quote, 'quote-request', NOW + 1);
}




test('versioned schema has all core records and valid foreign keys from empty SQLite', t => {
  const f = fixture(); t.after(f.close);
  const tables = f.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name);
  assert.equal(tables.length, 63);
  assert.ok(tables.includes('intake_security'));
  for (const name of ['administrator_setup_challenges','administrator_identity_proofs']) assert.ok(tables.includes(name));
  for (const name of ['deletion_reviews','deletion_permits','recovery_control','backup_alerts']) assert.ok(tables.includes(name));
  for (const name of ['testimonial_uploads','testimonial_revisions','media_usage']) assert.ok(tables.includes(name));
  for (const name of ['mail_recipes','mail_delivery_events','mail_circuit','mail_dispatches','notification_schedule']) assert.ok(tables.includes(name));
  assert.ok(tables.includes('change_operations'));
  assert.ok(tables.includes('deposit_confirmations'));
  assert.ok(tables.includes('offline_collections'));
  assert.ok(tables.includes('checkout_lifecycles'));
  assert.ok(tables.includes('approval_preparations'));
  assert.ok(tables.includes('stripe_operations'));
  assert.ok(tables.includes('stripe_event_details'));
  assert.ok(tables.includes('customer_link_issuances'));
  assert.ok(tables.includes('customer_sessions'));
  assert.ok(tables.includes('staff_login_challenges'));
  assert.ok(tables.includes('current_prices'));
  assert.deepEqual({ ...f.db.prepare('SELECT * FROM current_prices').get() }, { singleton: 1, price_version_id: null });
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(f.db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
});

test('contact bounds, source linkage, UTC integer times, hashed scopes and FK constraints reject malformed records', async t => {
  const f = fixture(); t.after(f.close); await seed(f);
  const r = f.repositories;
  for (const patch of [{ phone: null }, { name: 'a'.repeat(101) }, { email: 'a'.repeat(255) },
    { notes: 'a'.repeat(2001) }, { created_at: -1 }, { received_at: NOW + 0.5 }, { updated_at: 253402300800000 },
    { details_json: 'invalid' }, { source_recommendation_id: 'missing' }, { source_recommendation_id: 'request-1' }]) {
    await assert.rejects(async () => r.records('inquiries').insert(inquiry('bad', patch)));
  }
  await r.records('inquiries').insert(inquiry('recommendation', { kind: 'recommendation', phone: null }));
  await r.records('inquiries').insert(inquiry('converted', { source_recommendation_id: 'recommendation' }));
  assert.throws(() => f.db.prepare('UPDATE inquiries SET source_recommendation_id = NULL WHERE id = ?').run('converted'), /immutable/);
  assert.throws(() => f.db.prepare('DELETE FROM inquiries WHERE id = ?').run('recommendation'), /Reviewed deletion/);
  assert.equal((await r.records('inquiries').get({ id: 'converted' }))?.source_recommendation_id, 'recommendation');
  await assert.rejects(async () => r.records('inquiries').insert(inquiry('duplicate', { intent_key: 'intent-request-1' })), /UNIQUE/);
  for (const token_hash of ['plaintext-token', 'A'.repeat(64), 'z'.repeat(64)]) {
    await assert.rejects(async () => r.records('private_access').insert({ token_hash, inquiry_id: 'request-1',
      scope: 'full-record', created_at: NOW, expires_at: NOW + HOUR, revoked_at: null }), /CHECK/);
  }
  await r.records('private_access').insert({ token_hash: HASH, inquiry_id: 'request-1', scope: 'payment-only',
    created_at: NOW, expires_at: NOW + 72 * HOUR, revoked_at: null });
  await assert.rejects(async () => r.records('private_access').insert({ token_hash: 'b'.repeat(64), inquiry_id: 'request-1',
    scope: 'full-record', created_at: NOW, expires_at: NOW + 25 * HOUR, revoked_at: null }), /CHECK/);
  await assert.rejects(async () => r.records('sessions').insert({ token_hash: HASH, csrf_hash: HASH, administrator_id: 'missing',
    created_at: NOW, authenticated_at: NOW, last_seen_at: NOW, expires_at: NOW + HOUR, revoked_at: null }), /FOREIGN KEY/);
  await assert.rejects(async () => r.records('sessions').insert({ token_hash: HASH, csrf_hash: HASH, administrator_id: 'tyson',
    created_at: NOW, authenticated_at: NOW, last_seen_at: NOW, expires_at: NOW + 9 * HOUR, revoked_at: null }), /CHECK/);
});

test('immutable request/approval quotes retain the original breakdown after live rate changes', async t => {
  const f = fixture(); t.after(f.close); await seed(f);
  const r = f.repositories;
  const before = await r.records('quotes').get({ id: 'quote-request' }); assert.ok(before);
  const revised = createPriceVersion('revised', { ...INITIAL_PRICES.rates, base: { ...INITIAL_PRICES.rates.base, bassHalf: 40000 } });
  await r.insertPriceVersion(revised, NOW + HOUR, 'cooper');
  await assert.rejects(async () => r.records('price_versions').insert({ id: 'missing-rates', currency: 'USD',
    rates_json: '{}', created_by: null, created_at: NOW }), /CHECK/);
  await assert.rejects(async () => r.records('price_versions').insert({ id: 'fractional-rates', currency: 'USD',
    rates_json: JSON.stringify({ ...INITIAL_PRICES.rates, extraOne: 0.5 }), created_by: null, created_at: NOW }), /CHECK/);
  const nextQuote = createApprovalQuote(requestQuote(), 2, requestQuote().breakdown.selection, revised, { date: '2026-10-25' });
  await r.insertQuote('quote-revised', 'request-1', nextQuote, 'quote-request', NOW + HOUR);
  assert.equal((await r.records('quotes').get({ id: 'quote-request' }))?.snapshot_json, before.snapshot_json);
  assert.equal((await r.records('quotes').get({ id: 'quote-revised' }))?.total_cents, 47500);
  assert.throws(() => f.db.prepare('UPDATE quotes SET total_cents = 60000 WHERE id = ?').run('quote-request'), /immutable/);
  assert.throws(() => f.db.prepare('UPDATE price_versions SET rates_json = ? WHERE id = ?').run('{}', INITIAL_PRICES.id), /immutable/);
  assert.throws(() => f.db.prepare('DELETE FROM quotes WHERE id = ?').run('quote-request'), /retained/);
  await assert.rejects(async () => r.insertQuote('duplicate-quote', 'request-1', requestQuote(), null, NOW), /UNIQUE/);
  await assert.rejects(async () => r.insertQuote('wrong-inquiry', 'other', requestQuote(), null, NOW), /another inquiry/);
  const row: QuoteRow = { ...before, id: 'bad-money', revision: 2 };
  for (const patch of [{ total_cents: 7499 }, { base_cents: 30000.5 }, { balance_cents: -1 }, { deposit_cents: 100 },
    { total_cents: 50001 }, { currency: 'EUR' }, { created_at: -1 }]) {
    await assert.rejects(async () => r.records('quotes').insert({ ...row, ...patch } as QuoteRow));
  }
  await r.records('inquiries').insert(inquiry('recommendation', { kind: 'recommendation', phone: null }));
  await assert.rejects(async () => r.insertQuote('recommendation-quote', 'recommendation', requestQuote('recommendation'), null, NOW), /conversion/);
  const first = await r.quoteHistory('request-1', 1); assert.ok(first.next);
  assert.equal(first.records[0]?.id, 'quote-revised');
  assert.equal((await r.quoteHistory('request-1', 1, first.next)).records[0]?.id, 'quote-approval');
  // Cascading reviewed removal can erase the entire eligible personal record without editing history in place.
  assert.throws(() => f.db.prepare('DELETE FROM inquiries WHERE id = ?').run('request-1'), /Reviewed deletion/);
  assert.equal((await r.quoteHistory('request-1')).records.length, 3);
});
