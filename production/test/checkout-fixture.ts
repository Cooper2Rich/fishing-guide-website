import assert from 'node:assert/strict';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { Repositories } from '../src/storage/repositories.ts';
import type { ApprovalInput } from '../src/approval.ts';
import type { ApprovalRow } from '../src/storage/records.ts';
import { createApprovalQuote, INITIAL_PRICES } from '../src/domain/quotes.ts';
import type { RequestQuote } from '../src/domain/quotes.ts';
import { customerIssueStatements, reconstructCustomerLink } from '../src/customer-access.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import { APPROVAL_NOW as NOW, APPROVAL_SECRET, approvalInput, seedApproval } from './approval-fixture.ts';

export async function setupCheckout(db: AtomicDatabase, patch: Partial<ApprovalInput> = {}) {
  const id = 'REQUEST-A';
  const actor = 'owner-fixture';
  const input = approvalInput(patch);
  await seedApproval(db, [id]);
  const original = (await db.prepare("SELECT id,snapshot_json FROM quotes WHERE inquiry_id=? AND stage='request'").bind(id).first<{ id: string; snapshot_json: string }>())!;
  const quote = createApprovalQuote(JSON.parse(original.snapshot_json) as RequestQuote, 1, input.selection, INITIAL_PRICES, { date: '2026-10-23' });
  const approval: ApprovalRow = {
    id: input.operation + '-approval', approved_by: actor, inquiry_id: id, quote_id: input.operation + '-quote',
    revision: 1, start_at: input.start, end_at: input.end, booking_deadline_at: input.deadline,
    operation_key: 'approval:' + input.operation, mode: 'online', created_at: NOW,
    arrangements_json: JSON.stringify({ meeting: input.meeting, gear: input.gear, personalGear: input.personalGear }),
  };
  const attempt = input.operation + '-checkout';
  const nativeExpiry = Math.min(NOW + 24 * 3_600_000, input.deadline);
  const session = {
    id: 'cs_test_historical', object: 'checkout.session', livemode: false, mode: 'payment',
    currency: 'usd', amount_total: 7500, client_reference_id: id, status: 'open',
    metadata: { booking: id, approval: approval.id, attempt, generation: '1', environment: 'preview' },
    payment_method_types: ['card'], payment_link: null, recovered_from: null, after_expiration: null,
    payment_status: 'unpaid', payment_intent: null, created: NOW / 1000, expires_at: nativeExpiry / 1000,
    url: 'https://checkout.stripe.com/c/pay/synthetic',
  };
  const repo = new Repositories(db);
  await repo.insertQuote(approval.quote_id, id, quote, original.id, NOW);
  await repo.records('approvals').insert(approval);
  await db.batch([
    db.prepare("UPDATE inquiries SET business_state='awaiting-deposit',version=3 WHERE id=?").bind(id),
    db.prepare("INSERT INTO calendar_allocations(id,resource,inquiry_id,approval_id,kind,state,start_at,end_at,expires_at,operation_key,created_by,created_at) VALUES(?,'tyson',?,?,'hold','active',?,?,?,?,?,?)")
      .bind(input.operation + '-lock', id, approval.id, input.start, input.end, input.deadline, approval.operation_key, actor, NOW),
    db.prepare("INSERT INTO checkout_attempts(id,inquiry_id,approval_id,generation,environment,provider_session_id,replacement_operation_key,state,verified_at,native_expires_at,created_at) VALUES(?,?,?,1,'preview',?,?,'open',?,?,?)")
      .bind(attempt, id, approval.id, session.id, attempt, NOW, nativeExpiry, NOW),
  ]);
  const full = await customerIssueStatements(db, APPROVAL_SECRET, approval, 'full-record', crypto.randomUUID(), NOW, actor);
  const payment = await customerIssueStatements(db, APPROVAL_SECRET, approval, 'payment-only', crypto.randomUUID(), NOW, actor);
  await db.batch([...full.statements, ...payment.statements]);
  const link = await reconstructCustomerLink(db, APPROVAL_SECRET, payment.id, NOW);
  assert.ok(link);
  let now = NOW;
  return {
    input, session, link, clock: () => now,
    async move(next: number) {
      now = next;
      for (const sql of localBudgetSql(now, 0).split(';').filter(value => value.trim())) await db.prepare(sql).run();
    },
  };
}
