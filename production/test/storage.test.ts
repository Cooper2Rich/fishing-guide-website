import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { URL } from 'node:url';
import { INITIAL_PRICES, createApprovalQuote, createPriceVersion, createRequestQuote } from '../src/domain/quotes.ts';
import { Repositories } from '../src/storage/repositories.ts';
import type { PreparedDatabase, PreparedQuery, SqlValue } from '../src/storage/repositories.ts';
import type { AllocationRow, ApprovalRow, CheckoutRow, InquiryRow, PaymentRow, QuoteRow } from '../src/storage/records.ts';

const NOW = Date.UTC(2026, 9, 19, 12);
const HOUR = 3600000;
const HASH = 'a'.repeat(64);
const SQL = readFileSync(new URL('../migrations/0001_core.sql', import.meta.url), 'utf8');

/** Execute the exact production prepared SQL against actual SQLite constraints. */
class FixtureQuery implements PreparedQuery {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly values: SqlValue[];
  constructor(db: DatabaseSync, sql: string, values: SqlValue[] = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values: SqlValue[]): PreparedQuery { return new FixtureQuery(this.db, this.sql, values); }
  first<T>(): Promise<T | null> { return Promise.resolve(this.db.prepare(this.sql).get(...this.values) as T | undefined ?? null); }
  all<T>(): Promise<{ results: T[] }> { return Promise.resolve({ results: this.db.prepare(this.sql).all(...this.values) as T[] }); }
  run(): Promise<{ meta: { changes: number } }> {
    return Promise.resolve({ meta: { changes: Number(this.db.prepare(this.sql).run(...this.values).changes) } });
  }
}
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON'); db.exec(SQL);
  const port: PreparedDatabase = { prepare: sql => new FixtureQuery(db, sql) };
  return { db, repositories: new Repositories(port), close: () => db.close() };
}
function inquiry(id = 'request-1', overrides: Partial<InquiryRow> = {}): InquiryRow {
  return { id, reference: `REF-${id}`, intent_key: `intent-${id}`, kind: 'fishing', name: 'Fixture Angler',
    email: 'angler@example.invalid', phone: '903-555-0100', notes: '', details_json: '{}',
    source_recommendation_id: null, business_state: 'requested', archived: 0, follow_up: '',
    created_at: NOW, received_at: NOW, updated_at: NOW, version: 1, ...overrides };
}
function requestQuote(id = 'request-1') {
  const result = createRequestQuote(id, 1, { kind: 'fishing', species: 'bass', lake: 'cedar-creek',
    duration: 'half-day', partySize: 4 }, INITIAL_PRICES, INITIAL_PRICES.id, { date: '2026-10-25' });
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
function approval(overrides: Partial<ApprovalRow> = {}): ApprovalRow {
  return { id: 'approval-1', inquiry_id: 'request-1', quote_id: 'quote-approval', revision: 1,
    approved_by: 'tyson', operation_key: 'approval-operation', start_at: NOW + 96 * HOUR, end_at: NOW + 100 * HOUR,
    booking_deadline_at: NOW + 72 * HOUR, arrangements_json: '{"gear":"provided"}', mode: 'online', created_at: NOW, ...overrides };
}
function checkout(overrides: Partial<CheckoutRow> = {}): CheckoutRow {
  return { id: 'checkout-1', inquiry_id: 'request-1', approval_id: 'approval-1', generation: 1,
    environment: 'preview', provider_session_id: 'cs_fixture', provider_payment_id: null,
    replacement_operation_key: 'checkout-operation', state: 'open', verified_at: null,
    native_expires_at: NOW + 24 * HOUR, created_at: NOW, version: 1, ...overrides };
}
function payment(overrides: Partial<PaymentRow> = {}): PaymentRow {
  return { id: 'payment-1', inquiry_id: 'request-1', checkout_id: 'checkout-1', provider: 'stripe', environment: 'preview',
    provider_payment_id: 'pi_fixture', operation_key: 'payment-operation', provider_event_id: null, kind: 'deposit',
    amount_cents: 7500, currency: 'USD', state: 'succeeded', occurred_at: NOW + HOUR, received_at: NOW + HOUR, version: 1, ...overrides };
}
function allocation(overrides: Partial<AllocationRow> = {}): AllocationRow {
  return { id: 'allocation-1', resource: 'tyson', inquiry_id: 'request-1', approval_id: 'approval-1', kind: 'hold',
    state: 'active', start_at: NOW + 96 * HOUR, end_at: NOW + 100 * HOUR, expires_at: NOW + 72 * HOUR,
    operation_key: 'allocation-operation', created_by: 'tyson', created_at: NOW, version: 1, ...overrides };
}

test('versioned schema has all core records and valid foreign keys from empty SQLite', t => {
  const f = fixture(); t.after(f.close);
  const tables = f.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name);
  assert.equal(tables.length, 25);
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
  f.db.prepare('DELETE FROM inquiries WHERE id = ?').run('recommendation');
  assert.equal((await r.records('inquiries').get({ id: 'converted' }))?.source_recommendation_id, null);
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
  assert.equal((await r.records('quotes').get({ id: 'quote-revised' }))?.total_cents, 60000);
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
  f.db.prepare('DELETE FROM inquiries WHERE id = ?').run('request-1');
  assert.equal((await r.quoteHistory('request-1')).records.length, 0);
});

test('Tyson-only immutable approval, checkout generations, provider and financial idempotency are separate', async t => {
  const f = fixture(); t.after(f.close); await seed(f); const r = f.repositories;
  await assert.rejects(async () => r.records('approvals').insert(approval({ approved_by: 'cooper' })), /Tyson/);
  await assert.rejects(async () => r.records('approvals').insert(approval({ booking_deadline_at: NOW + 73 * HOUR })), /CHECK/);
  await r.records('approvals').insert(approval());
  assert.throws(() => f.db.prepare('UPDATE approvals SET booking_deadline_at = ?').run(NOW + HOUR), /immutable/);
  await r.records('checkout_attempts').insert(checkout());
  assert.equal((await r.records('approvals').get({ id: 'approval-1' }))?.booking_deadline_at, NOW + 72 * HOUR);
  assert.equal((await r.records('checkout_attempts').get({ id: 'checkout-1' }))?.native_expires_at, NOW + 24 * HOUR);
  await assert.rejects(async () => r.records('checkout_attempts').insert(checkout({ id: 'duplicate', replacement_operation_key: 'new', provider_session_id: 'cs_other' })), /UNIQUE/);
  await assert.rejects(async () => r.records('checkout_attempts').insert(checkout({ id: 'long', generation: 2,
    replacement_operation_key: 'long', provider_session_id: 'cs_long', native_expires_at: NOW + 25 * HOUR })), /CHECK/);
  await r.records('payments').insert(payment());
  await assert.rejects(async () => r.records('payments').insert(payment({ id: 'duplicate', operation_key: 'new' })), /UNIQUE/);
  await assert.rejects(async () => r.records('payments').insert(payment({ id: 'bad', operation_key: 'bad', provider_payment_id: 'pi_bad', amount_cents: 7499 })), /CHECK/);
  const event = { id: 'event-1', provider: 'stripe' as const, environment: 'preview' as const, provider_event_id: 'evt_fixture',
    event_type: 'payment.succeeded', payload_hash: HASH, state: 'received' as const, occurred_at: NOW, received_at: NOW,
    processed_at: null, attempts: 0, next_attempt_at: NOW, exception_code: null };
  await r.records('provider_events').insert(event);
  await assert.rejects(async () => r.records('provider_events').insert({ ...event, id: 'event-2' }), /UNIQUE/);
});

test('archive CAS protects stale edits and leaves quote, reservation, payment and outbox independent', async t => {
  const f = fixture(); t.after(f.close); await seed(f); const r = f.repositories;
  await r.records('approvals').insert(approval()); await r.records('calendar_allocations').insert(allocation());
  await r.records('checkout_attempts').insert(checkout()); await r.records('payments').insert(payment());
  const outbox = { id: 'mail-1', inquiry_id: 'request-1', event_key: 'request-received', recipient_key: 'tyson', template: 'staff-alert',
    payload_json: '{}', state: 'pending' as const, provider_message_id: null, attempts: 0, next_attempt_at: NOW,
    retry_until_at: NOW + 24 * HOUR, lease_until_at: null, exception_code: null, created_at: NOW, updated_at: NOW, version: 1 };
  await r.records('outbox').insert(outbox);
  await assert.rejects(async () => r.records('outbox').insert({ ...outbox, id: 'mail-duplicate' }), /UNIQUE/);
  f.db.prepare("UPDATE inquiries SET business_state = 'confirmed' WHERE id = ?").run('request-1');
  assert.equal(await r.editInquiry('request-1', 1, { archived: 1, followUp: 'Call next week' }, NOW + 1), true);
  assert.equal(await r.editInquiry('request-1', 1, { archived: 0, followUp: 'stale overwrite' }, NOW + 2), false);
  const row = await r.records('inquiries').get({ id: 'request-1' });
  assert.equal(row?.version, 2); assert.equal(row?.follow_up, 'Call next week'); assert.equal(row?.archived, 1);
  assert.equal(row?.business_state, 'confirmed');
  assert.equal((await r.records('calendar_allocations').get({ id: 'allocation-1' }))?.state, 'active');
  assert.equal((await r.records('payments').get({ id: 'payment-1' }))?.state, 'succeeded');
  assert.equal((await r.records('outbox').get({ id: 'mail-1' }))?.state, 'pending');
  assert.equal((await r.quoteHistory('request-1')).records.length, 2);
  assert.throws(() => f.db.prepare('DELETE FROM inquiries WHERE id = ?').run('request-1'), /FOREIGN KEY/);
  assert.equal(await r.editInquiry('request-1', 2, { archived: 0, followUp: '' }, NOW + 3), true);
});

test('allocation conflict writes are atomic with half-open adjacency and archived holds still block', async t => {
  const f = fixture(); t.after(f.close); await seed(f); const r = f.repositories;
  await r.records('approvals').insert(approval()); await r.records('calendar_allocations').insert(allocation());
  await r.editInquiry('request-1', 1, { archived: 1, followUp: '' }, NOW + 1);
  const next = allocation({ id: 'adjacent', operation_key: 'adjacent', kind: 'block', inquiry_id: null, approval_id: null,
    start_at: NOW + 100 * HOUR, end_at: NOW + 101 * HOUR, expires_at: null });
  await r.records('calendar_allocations').insert(next);
  await assert.rejects(async () => r.records('calendar_allocations').insert({ ...next, id: 'overlap', operation_key: 'overlap',
    start_at: NOW + 99 * HOUR }), /conflicts/);
  assert.throws(() => f.db.prepare('UPDATE calendar_allocations SET start_at = ? WHERE id = ?').run(NOW + 99 * HOUR, 'adjacent'), /conflicts/);
});

test('keyset pages are bounded, indexed, stable for equal timestamps and bound injection as values', async t => {
  const f = fixture(); t.after(f.close); const r = f.repositories;
  for (let i = 0; i < 13; i++) await r.records('inquiries').insert(inquiry(`page-${i.toString().padStart(2, '0')}`));
  const seen: string[] = []; let page = await r.inquiries(false, 4);
  while (true) {
    assert.ok(page.records.length <= 4); seen.push(...page.records.map(row => row.id));
    if (!page.next) break;
    page = await r.inquiries(false, 4, page.next);
  }
  assert.equal(seen.length, 13); assert.equal(new Set(seen).size, 13); assert.equal(seen[0], 'page-12');
  assert.equal((await r.inquiries(true, 4)).records.length, 0);
  for (const limit of [0, -1, 101, 1.2, Infinity]) await assert.rejects(() => r.inquiries(false, limit), /Page size/);
  await assert.rejects(() => r.inquiries(false, 2, { createdAt: NaN, id: 'x' }), /cursor/);
  assert.equal(await r.inquiryByIntent("' OR 1=1 --"), null);
  assert.equal(await r.records('inquiries').get({ id: "' OR 1=1 --" }), null);
  const plans = f.db.prepare('EXPLAIN QUERY PLAN SELECT * FROM inquiries WHERE archived = ? AND (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(0, NOW, 'page-06', 5).map(row => row.detail).join(' ');
  assert.match(plans, /inquiries_inbox/); assert.doesNotMatch(plans, /TEMP B-TREE|SCAN inquiries/);
});

test('operational records retain refund/credit/change linkage, content visibility, budgets and backup object references', async t => {
  const f = fixture(); t.after(f.close); await seed(f); const r = f.repositories;
  await r.records('approvals').insert(approval()); await r.records('checkout_attempts').insert(checkout());
  await r.records('payments').insert(payment());
  const refund = { id: 'refund-1', payment_id: 'payment-1', provider_refund_id: 're_fixture', operation_key: 'refund-op',
    provider_event_id: null, amount_cents: 7500, currency: 'USD' as const, state: 'pending' as const,
    requested_by: 'tyson', occurred_at: null, received_at: NOW + HOUR, version: 1 };
  await r.records('refunds').insert(refund);
  await assert.rejects(async () => r.records('refunds').insert({ ...refund, id: 'refund-duplicate', operation_key: 'new-refund' }), /UNIQUE/);
  await r.records('credits').insert({ id: 'credit-1', original_payment_id: 'payment-1', source_inquiry_id: 'request-1',
    target_inquiry_id: null, previous_credit_id: null, operation_key: 'credit-op', amount_cents: 7500, currency: 'USD',
    state: 'available', created_at: NOW, updated_at: NOW, version: 1 });
  await r.records('change_requests').insert({ id: 'change-1', inquiry_id: 'request-1', original_approval_id: 'approval-1',
    replacement_approval_id: null, kind: 'reschedule', reason: 'Fixture change', proposed_details_json: '{}',
    state: 'requested', eligibility_decision: null, decided_by: null, operation_key: 'change-op',
    received_at: NOW + HOUR, decided_at: null, version: 1 });
  const asset = { id: 'photo-1', object_key: 'preview/fixture-photo', environment: 'preview' as const, mime_type: 'image/jpeg' as const,
    bytes: 1024, width: 1000, height: 800, checksum: HASH, source: 'Fixture source', license_credit: 'Fixture permission',
    visibility: 'private' as const, created_by: 'cooper', created_at: NOW, version: 1 };
  await r.records('assets').insert(asset);
  await assert.rejects(async () => r.records('assets').insert({ ...asset, id: 'huge', object_key: 'preview/huge', width: 10000, height: 10000 }), /CHECK/);
  const content = { id: 'story-1', kind: 'testimonial' as const, environment: 'preview' as const, title: 'Fixture', body: 'Fixture story',
    settings_json: '{}', asset_id: 'photo-1', price_version_id: null, visibility: 'published' as const,
    permission_to_publish: 1 as const, is_demo: 1 as const, updated_by: 'cooper', created_at: NOW, updated_at: NOW, version: 1 };
  await r.records('content').insert(content);
  await assert.rejects(async () => r.records('content').insert({ ...content, id: 'no-permission', permission_to_publish: 0 }), /CHECK/);
  await assert.rejects(async () => r.records('content').insert({ ...content, id: 'live-demo', environment: 'live' }), /CHECK/);
  await r.records('square_cache').insert({ id: 'square-1', square_item_id: 'square-fixture', featured: 1,
    verified_url: 'https://example.invalid/item', approved_image_url: 'https://example.invalid/image', display_json: '{}',
    refreshed_at: NOW, fresh_until_at: NOW + 900000, stale_until_at: NOW + 1800000, version: 1 });
  await r.records('usage_budgets').insert({ id: 'budget-1', resource: 'r2-storage', window_start_at: NOW,
    window_end_at: NOW + 24 * HOUR, measured_at: NOW, used: 0, reserved: 1000, limit_units: 10000,
    backup_headroom: 2000, state: 'fresh', version: 1 });
  const reservation = { id: 'reserve-1', budget_id: 'budget-1', operation_key: 'backup-op', purpose: 'backup' as const,
    units: 1000, state: 'reserved' as const, created_at: NOW, expires_at: NOW + HOUR, version: 1 };
  await r.records('budget_reservations').insert(reservation);
  await assert.rejects(async () => r.records('budget_reservations').insert({ ...reservation, id: 'reserve-duplicate' }), /UNIQUE/);
  await r.records('submission_counters').insert({ id: 'count-1', scope: 'ip-hour', subject_hash: HASH,
    window_start_at: NOW, expires_at: NOW + HOUR, count: 1 });
  const backup = { id: 'backup-1', schema_version: 1, object_key: 'private/fixture-snapshot', state: 'complete' as const,
    bytes: 2000, checksum: HASH, record_count: 25, operation_key: 'backup-op', exception_code: null, created_at: NOW,
    completed_at: NOW + 1, retain_until_at: NOW + 7 * 24 * HOUR };
  await r.records('backup_manifests').insert(backup);
  await assert.rejects(async () => r.records('backup_manifests').insert({ ...backup, id: 'bad-backup', object_key: 'bad', operation_key: 'bad', checksum: null }), /CHECK/);
  await r.records('backup_asset_references').insert({ backup_id: 'backup-1', asset_id: 'photo-1' });
  assert.equal((await r.records('backup_asset_references').get({ backup_id: 'backup-1', asset_id: 'photo-1' }))?.asset_id, 'photo-1');
  assert.throws(() => f.db.prepare('DELETE FROM assets WHERE id = ?').run('photo-1'), /FOREIGN KEY/);
  await r.records('deletion_markers').insert({ id: 'delete-1', deleted_record_id: 'opaque-deleted-reference', record_kind: 'inquiry',
    actor_id: 'tyson', operation_key: 'deletion-op', created_at: NOW });
  await r.records('audit_entries').insert({ id: 'audit-1', actor_id: 'tyson', actor_kind: 'administrator', inquiry_id: 'request-1',
    action: 'fixture-reviewed', operation_key: 'audit-op', detail_json: '{}', created_at: NOW });
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});
