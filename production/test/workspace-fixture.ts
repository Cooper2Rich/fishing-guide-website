import { INITIAL_PRICES, createApprovalQuote, createRequestQuote } from '../src/domain/quotes.ts';
import { Repositories } from '../src/storage/repositories.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import type { InquiryRow } from '../src/storage/records.ts';

/** Synthetic, disposable records only; shared by exact-SQL and browser proofs. */
export async function seedWorkspace(db: AtomicDatabase, now: number) {
  const r = new Repositories(db);
  const row = (id: string, patch: Partial<InquiryRow> = {}): InquiryRow => ({ id, reference: id, intent_key: `intent-${id}`, kind: 'fishing',
    name: 'Sample Angler', email: 'angler@example.invalid', phone: '903-555-0100', notes: 'Bring personal rods <script>unsafe</script>',
    details_json: JSON.stringify({ selection: { kind: 'fishing', species: 'bass', lake: 'cedar-creek', duration: 'half-day', partySize: 4 }, preferredDate: '2026-10-25', equipment: 'personal' }),
    source_recommendation_id: null, business_state: 'requested', archived: 0, follow_up: '', created_at: now, received_at: now, updated_at: now, version: 1, ...patch });
  await r.records('inquiries').insert(row('REC-SAMPLE', { kind: 'recommendation', phone: null, name: 'Recommendation Sample', details_json: '{"water":"lake-fork","otherWater":""}', notes: 'Original recommendation meaning retained' }));
  await r.records('inquiries').insert(row('TRIP-SAMPLE', { source_recommendation_id: 'REC-SAMPLE', business_state: 'confirmed' }));
  await r.insertPriceVersion(INITIAL_PRICES, now, null);
  const quote = createRequestQuote('TRIP-SAMPLE', 1, { kind: 'fishing', species: 'bass', lake: 'cedar-creek', duration: 'half-day', partySize: 4 }, INITIAL_PRICES, INITIAL_PRICES.id, { date: '2026-10-25' });
  if (!quote.ok) throw new Error('Invalid synthetic fixture.');
  await r.insertQuote('sample-quote', 'TRIP-SAMPLE', quote.quote, null, now);
  const approved = createApprovalQuote(quote.quote, 1, quote.quote.breakdown.selection, INITIAL_PRICES, { date: '2026-10-25' });
  await r.insertQuote('sample-approval-quote', 'TRIP-SAMPLE', approved, 'sample-quote', now + 1);
  await r.records('approvals').insert({ id: 'sample-approval', inquiry_id: 'TRIP-SAMPLE', quote_id: 'sample-approval-quote', revision: 1, approved_by: 'owner-fixture', operation_key: 'sample-approval', start_at: now + 86400000, end_at: now + 90000000, booking_deadline_at: null, arrangements_json: '{}', mode: 'phone', created_at: now });
  await r.records('payments').insert({ id: 'sample-payment', inquiry_id: 'TRIP-SAMPLE', checkout_id: null, provider: 'manual', environment: 'preview', provider_payment_id: null, provider_event_id: null,
    operation_key: 'sample-payment', kind: 'deposit', amount_cents: 7500, currency: 'USD', state: 'succeeded', occurred_at: now, received_at: now, version: 1 });
  await r.records('calendar_allocations').insert({ id: 'sample-calendar', inquiry_id: 'TRIP-SAMPLE', approval_id: 'sample-approval', resource: 'tyson', kind: 'reservation', state: 'active', start_at: now + 86400000, end_at: now + 90000000, expires_at: null, created_by: 'owner-fixture', created_at: now, version: 1, operation_key: 'sample-calendar' });
  await r.records('outbox').insert({ id: 'sample-alert', inquiry_id: 'TRIP-SAMPLE', event_key: 'sample-alert', recipient_key: 'tyson', template: 'staff-request-received', payload_json: '{}', state: 'pending', provider_message_id: null, attempts: 0, next_attempt_at: now, retry_until_at: now + 86400000, lease_until_at: null, exception_code: null, created_at: now, updated_at: now, version: 1 });
  for (let index = 0; index < 29; index++) await r.records('inquiries').insert(row(`PAGE-${String(index).padStart(2, '0')}`, { name: 'Pagination Sample', kind: index % 2 ? 'electronics' : 'fishing', archived: index === 0 ? 1 : 0, created_at: now - 1, received_at: now - 1, updated_at: now - 1 }));
}
