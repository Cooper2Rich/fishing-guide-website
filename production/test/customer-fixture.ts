import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { Repositories } from '../src/storage/repositories.ts';
import { seedWorkspace } from './workspace-fixture.ts';
import { INITIAL_PRICES, createApprovalQuote, createRequestQuote } from '../src/domain/quotes.ts';
import type { InquiryRow } from '../src/storage/records.ts';

export const CUSTOMER_SECRET = 'd'.repeat(64);
export async function seedCustomerAccess(db: AtomicDatabase, now: number) {
  await seedWorkspace(db, now);
  const r = new Repositories(db);
  const template = await r.records('inquiries').get({ id: 'TRIP-SAMPLE' }); if (!template) throw new Error('Fixture required.');
  const inquiry: InquiryRow = { ...template, id: 'PAY-SAMPLE', reference: 'PAY-SAMPLE', intent_key: 'pay-sample', business_state: 'awaiting-deposit',
    follow_up: 'STAFF-ONLY-SECRET', notes: 'CUSTOMER-NOTES-SECRET', email: 'private-contact@example.invalid' };
  await r.records('inquiries').insert(inquiry);
  const request = createRequestQuote(inquiry.id, 1, { kind: 'fishing', species: 'bass', lake: 'cedar-creek', duration: 'half-day', partySize: 3 }, INITIAL_PRICES, INITIAL_PRICES.id, { date: '2026-11-02' });
  if (!request.ok) throw new Error('Fixture quote invalid.');
  await r.insertQuote('pay-request', inquiry.id, request.quote, null, now);
  await r.insertQuote('pay-quote', inquiry.id, createApprovalQuote(request.quote, 1, request.quote.breakdown.selection, INITIAL_PRICES, { date: '2026-11-02' }), 'pay-request', now + 1);
  await r.records('approvals').insert({ id: 'pay-approval', inquiry_id: inquiry.id, quote_id: 'pay-quote', revision: 1, approved_by: 'owner-fixture', operation_key: 'pay-approval',
    start_at: now + 4 * 86400000, end_at: now + 4 * 86400000 + 4 * 3600000, booking_deadline_at: now + 3 * 86400000, arrangements_json: '{"internal":"NOT-FOR-GUEST"}', mode: 'online', created_at: now });
  await r.records('checkout_attempts').insert({ id: 'pay-checkout', inquiry_id: inquiry.id, approval_id: 'pay-approval', generation: 1, environment: 'preview', provider_session_id: null, provider_payment_id: null,
    replacement_operation_key: 'pay-checkout', state: 'expired', verified_at: now, native_expires_at: now + 3600000, created_at: now, version: 1 });
}
