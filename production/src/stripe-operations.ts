import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';
import { nextRetry } from './storage/outbox.ts';
import { Stripe, StripeError, checkoutBody, opaque, refundResult, sessionResult } from './stripe.ts';
import type { CheckoutExpectation, RefundResult, Session } from './stripe.ts';

type OperationRequest = { path: string; body: string; expected: CheckoutExpectation; deadline: number }
  | { path: string; body: string; payment: string; booking: string; refund: string };
export type StripeOperation = { operation_key: string; environment: 'preview'; kind: 'checkout-create' | 'checkout-expire' | 'refund-create';
  target_id: string; request_json: string; state: 'pending' | 'sending' | 'unknown' | 'succeeded' | 'failed' | 'reconcile';
  result_json: string | null; created_at: number; updated_at: number; lease_until_at: number | null; attempts: number;
  next_attempt_at: number | null; exception_code: string | null; version: number };
export type OperationOutcome = { state: StripeOperation['state']; result: Session | RefundResult | null };

/** Server-only journal. Authorizing approval/refund workflows must call these after
 * their own role, capacity and business-state checks; none is a public endpoint.
 * Each resource/kind can have only ONE immutable operation and provider key. */
export class StripeOperations {
  readonly db: AtomicDatabase; readonly stripe: Stripe;
  constructor(db: AtomicDatabase, stripe: Stripe) { this.db = db; this.stripe = stripe; }
  async get(key: string): Promise<StripeOperation | null> {
    return this.db.prepare('SELECT * FROM stripe_operations WHERE operation_key = ?').bind(key).first<StripeOperation>();
  }
  insertStatement(key: string, kind: StripeOperation['kind'], target: string, recipe: OperationRequest, now: number): PreparedQuery {
    if (![key, target].every(opaque) || !Number.isSafeInteger(now) || now < 0) throw new StripeError('mismatch');
    const json = JSON.stringify(recipe); if (json.length > 8000) throw new StripeError('mismatch');
    return this.db.prepare(`INSERT INTO stripe_operations(operation_key,environment,kind,target_id,request_json,state,created_at,updated_at,next_attempt_at)
      VALUES (?,'preview',?,?,?,'pending',?,?,?) ON CONFLICT(operation_key) DO NOTHING`).bind(key, kind, target, json, now, now, now);
  }
  private async persist(key: string, kind: StripeOperation['kind'], target: string, recipe: OperationRequest, now: number): Promise<StripeOperation> {
    await this.db.batch([this.insertStatement(key, kind, target, recipe, now)]);
    const row = await this.get(key);
    if (!row || row.kind !== kind || row.target_id !== target || row.request_json !== JSON.stringify(recipe)) throw new StripeError('mismatch');
    return row;
  }
  /** Existing attempt + original approved deadline are the source of truth. A
   * replacement generation must be reserved by the later lifecycle workflow. */
  async createCheckout(attempt: string, now: number, leaseToken?:string): Promise<OperationOutcome> {
    const row = await this.checkout(attempt);
    if (!row || !this.stripe.config) throw new StripeError('unavailable');
    // Existing operation is recovered verbatim: never recalculate expiry/body.
    const existing = await this.get(row.replacement_operation_key);
    if (existing) {
      if (existing.kind !== 'checkout-create' || existing.target_id !== attempt) throw new StripeError('mismatch');
      return this.execute(existing.operation_key, now, leaseToken);
    }
    if (row.state !== 'provisioning' || row.provider_session_id !== null || !await this.creationAuthorized(row,now,leaseToken)
      || row.mode !== 'online' || row.deadline <= now) throw new StripeError('mismatch');
    const expected = this.expected(row);
    const body = checkoutBody(expected, row.deadline, now, this.stripe.config.origin);
    await this.persist(row.replacement_operation_key, 'checkout-create', attempt,
      { path: '/v1/checkout/sessions', body, expected, deadline: row.deadline }, now);
    return this.execute(row.replacement_operation_key, now,leaseToken);
  }
  private async creationAuthorized(row: { id:string; approval_id: string; generation: number; business_state: string }, now:number,leaseToken?:string): Promise<boolean> {
    if (row.business_state==='preparing-approval') {
      // Older already-reserved first-generation records retain compatibility.
      // Every staged reapproval is bound to its immutable preparation identity.
      if (row.generation===1) return true;
      return Boolean(await this.db.prepare(`SELECT p.id FROM approval_preparations p WHERE json_extract(p.draft_json,'$.attempt')=?
        AND json_extract(p.draft_json,'$.approval')=? AND json_extract(p.draft_json,'$.generation')=? AND p.state='preparing'
        AND NOT EXISTS(SELECT 1 FROM checkout_attempts WHERE inquiry_id=p.inquiry_id AND (state<>'expired' OR verified_at IS NULL))
        AND NOT EXISTS(SELECT 1 FROM payments WHERE inquiry_id=p.inquiry_id AND state IN ('pending','unknown','succeeded'))
        AND NOT EXISTS(SELECT 1 FROM stripe_event_details d JOIN checkout_attempts c ON c.id=d.checkout_id
          WHERE c.inquiry_id=p.inquiry_id AND (json_extract(d.verified_json,'$.paid')=1 OR json_extract(d.verified_json,'$.status')='complete'))`)
        .bind(row.id,row.approval_id,row.generation).first());
    }
    return row.business_state==='awaiting-deposit' && Boolean(await this.db.prepare(`SELECT l.approval_id FROM checkout_lifecycles l
      JOIN approvals a ON a.id=l.approval_id JOIN calendar_allocations h ON h.approval_id=a.id AND h.kind='hold' AND h.state='active'
      WHERE l.approval_id=? AND l.lease_token=? AND l.lease_until_at>? AND a.booking_deadline_at>?
      AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=a.inquiry_id)
      AND ?=(SELECT id FROM checkout_attempts WHERE inquiry_id=a.inquiry_id ORDER BY generation DESC LIMIT 1)
      AND NOT EXISTS(SELECT 1 FROM checkout_attempts WHERE inquiry_id=a.inquiry_id AND id<>? AND (state<>'expired' OR verified_at IS NULL))
      AND NOT EXISTS(SELECT 1 FROM payments WHERE inquiry_id=a.inquiry_id AND state IN ('pending','unknown','succeeded'))
      AND NOT EXISTS(SELECT 1 FROM stripe_event_details d JOIN checkout_attempts c ON c.id=d.checkout_id
        WHERE c.inquiry_id=a.inquiry_id AND (json_extract(d.verified_json,'$.paid')=1 OR json_extract(d.verified_json,'$.status')='complete'))`)
      .bind(row.approval_id,leaseToken??'',now,now,row.id,row.id).first());
  }
  async expireCheckout(attempt: string, key: string, now: number): Promise<OperationOutcome> {
    const row = await this.checkout(attempt);
    if (!row || !row.provider_session_id || row.environment !== 'preview') throw new StripeError('mismatch');
    await this.persist(key, 'checkout-expire', attempt, { path: `/v1/checkout/sessions/${row.provider_session_id}/expire`,
      body: '', expected: this.expected(row), deadline: row.deadline }, now);
    return this.execute(key, now);
  }
  async createRefund(refund: string, now: number): Promise<OperationOutcome> {
    const row = await this.db.prepare(`SELECT r.*, p.inquiry_id, p.provider_payment_id, p.environment, p.provider, p.state payment_state,
      p.kind payment_kind, p.amount_cents payment_amount, p.currency payment_currency
      FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE r.id = ?`).bind(refund)
      .first<{ operation_key: string; payment_id: string; inquiry_id: string; provider_payment_id: string; environment: string; provider: string;
        state: string; payment_state: string; payment_kind: string; payment_amount: number; payment_currency: string; amount_cents: number; currency: string }>();
    if (!row || row.environment !== 'preview' || row.provider !== 'stripe' || row.payment_state !== 'succeeded' || row.payment_kind !== 'deposit'
      || row.payment_amount !== 7500 || row.payment_currency !== 'USD'
      || row.amount_cents !== 7500 || row.currency !== 'USD' || !opaque(row.provider_payment_id)) throw new StripeError('mismatch');
    const existing = await this.get(row.operation_key);
    if (existing) {
      if (existing.kind !== 'refund-create' || existing.target_id !== row.payment_id) throw new StripeError('mismatch');
      return this.execute(existing.operation_key, now);
    }
    if (row.state !== 'pending') throw new StripeError('mismatch');
    const body = new URLSearchParams({ payment_intent: row.provider_payment_id, amount: '7500',
      'metadata[booking]': row.inquiry_id, 'metadata[refund]': refund, 'metadata[environment]': 'preview' }).toString();
    await this.persist(row.operation_key, 'refund-create', row.payment_id, { path: '/v1/refunds', body,
      payment: row.provider_payment_id, booking: row.inquiry_id, refund }, now);
    return this.execute(row.operation_key, now);
  }
  private async checkout(attempt: string) {
    return this.db.prepare(`SELECT c.*, a.booking_deadline_at deadline, a.mode, i.business_state FROM checkout_attempts c
      JOIN approvals a ON a.id = c.approval_id AND a.inquiry_id = c.inquiry_id JOIN inquiries i ON i.id = c.inquiry_id WHERE c.id = ?`)
      .bind(attempt).first<{ id: string; inquiry_id: string; approval_id: string; generation: number; environment: string;
        state: string; provider_session_id: string | null; native_expires_at: number; deadline: number; mode: string;
        business_state: string; replacement_operation_key: string }>().then(async row => row ?? this.db.prepare(`SELECT
          json_extract(p.draft_json,'$.attempt') id,p.inquiry_id,json_extract(p.draft_json,'$.approval') approval_id,
          COALESCE(json_extract(p.draft_json,'$.generation'),1) generation,'preview' environment,'provisioning' state,p.provider_session_id,
          json_extract(p.draft_json,'$.expires') native_expires_at,json_extract(p.draft_json,'$.deadline') deadline,
          'online' mode,i.business_state,json_extract(p.draft_json,'$.providerKey') replacement_operation_key
          FROM approval_preparations p JOIN inquiries i ON i.id=p.inquiry_id
          WHERE json_extract(p.draft_json,'$.attempt')=? AND p.state IN ('preparing','abandoning')`).bind(attempt).first<NonNullable<typeof row>>());
  }
  private expected(row: { id: string; inquiry_id: string; approval_id: string; generation: number; native_expires_at: number }): CheckoutExpectation {
    return { booking: row.inquiry_id, approval: row.approval_id, attempt: row.id, generation: row.generation, expires: row.native_expires_at };
  }
  /** One CAS claimant may call Stripe. The lease outlasts the hard network bound.
   * A crash reclaims the SAME persisted request/key. No automatic new operation.
   * Calling after >=24h never risks Stripe pruning the key and charging twice. */
  async execute(key: string, now: number, leaseToken?:string): Promise<OperationOutcome> {
    if (!this.stripe.config) throw new StripeError('unavailable');
    const row = await this.get(key); if (!row) throw new StripeError('mismatch');
    if (['succeeded', 'failed', 'reconcile'].includes(row.state)) return this.outcome(row);
    if (row.lease_until_at !== null && row.lease_until_at > now || row.next_attempt_at !== null && row.next_attempt_at > now) return this.outcome(row);
    if (now >= row.created_at + 86_400_000) {
      await this.db.prepare(`UPDATE stripe_operations SET state='reconcile', exception_code='reconcile-required', updated_at=?,
        lease_until_at=NULL, next_attempt_at=NULL, version=version+1 WHERE operation_key=? AND version=?`).bind(now, key, row.version).run();
      return this.outcome((await this.get(key))!);
    }
    const recipe = JSON.parse(row.request_json) as OperationRequest;
    if ('expected' in recipe) {
      const current = await this.checkout(row.target_id);
      if (!current || current.environment !== 'preview' || current.deadline !== recipe.deadline
        || JSON.stringify(this.expected(current)) !== JSON.stringify(recipe.expected)) throw new StripeError('mismatch');
      if (row.kind === 'checkout-create' && row.attempts === 0 && (recipe.deadline <= now || !await this.creationAuthorized(current,now,leaseToken)
        || recipe.expected.expires < Math.ceil(now / 1000) * 1000 + 1_800_000)) {
        // A previously lost create might already exist. Do not mark it failed or
        // release capacity: retrieve via reconciliation/expire before rollback.
        await this.db.prepare(`UPDATE stripe_operations SET state='reconcile',exception_code='unsafe-expiry',updated_at=?,
          lease_until_at=NULL,next_attempt_at=NULL,version=version+1 WHERE operation_key=? AND version=?`).bind(now, key, row.version).run();
        return this.outcome((await this.get(key))!);
      }
    } else {
      const current = await this.db.prepare(`SELECT p.provider_payment_id,p.inquiry_id,p.environment,p.state,p.kind,p.amount_cents,p.currency
        FROM payments p JOIN refunds r ON r.payment_id=p.id WHERE p.id=? AND r.id=?`).bind(row.target_id, recipe.refund)
        .first<{ provider_payment_id: string; inquiry_id: string; environment: string; state: string; kind: string; amount_cents: number; currency: string }>();
      if (!current || current.provider_payment_id !== recipe.payment || current.inquiry_id !== recipe.booking || current.environment !== 'preview'
        || current.state !== 'succeeded' || current.kind !== 'deposit' || current.amount_cents !== 7500 || current.currency !== 'USD') throw new StripeError('mismatch');
    }
    const claimed = await this.db.prepare(`UPDATE stripe_operations SET state='sending', attempts=attempts+1, lease_until_at=?,
      updated_at=?,version=version+1 WHERE operation_key=? AND version=? AND state IN ('pending','sending','unknown')
      AND (lease_until_at IS NULL OR lease_until_at<=?)`).bind(now + 30_000, now, key, row.version, now).run();
    if (claimed.meta.changes !== 1) return this.outcome((await this.get(key))!);
    const version = row.version + 1;
    try {
      const raw = await this.stripe.request(recipe.path, recipe.body, row.operation_key);
      const result = 'expected' in recipe ? sessionResult(raw, recipe.expected) : refundResult(raw, recipe.payment, recipe.booking, recipe.refund);
      if ('expected' in recipe && row.kind === 'checkout-expire' && ((result as Session).status !== 'expired'
        || result.id !== recipe.path.split('/')[4])) throw new StripeError('mismatch');
      // Provider truth is journaled. Approval/payment/credit mutations belong to
      // their authorizing workflow, which can append them in a D1 batch.
      // Never retain a raw Stripe URL or customer/card fields in the journal.
      const safe = 'url' in result ? { ...result, url: null } : result;
      await this.db.batch([this.finishStatement(key, version, 'succeeded', JSON.stringify(safe), null, null, now)]);
    } catch (error) {
      // A permanent response after an earlier unknown cannot prove there was no
      // financial effect. Preserve a reconciliation exception rather than fail.
      const permanent = row.attempts === 0 && error instanceof StripeError && error.code === 'permanent';
      const due = permanent ? null : nextRetry(row.attempts + 1, now, row.created_at + 86_400_000 - 1);
      await this.db.batch([this.finishStatement(key, version, permanent ? 'failed' : due === null ? 'reconcile' : 'unknown', null,
        permanent ? 'provider-permanent' : due === null ? 'reconcile-required' : 'provider-unknown', due, now)]);
    }
    return this.outcome((await this.get(key))!);
  }
  finishStatement(key: string, version: number, state: StripeOperation['state'], result: string | null,
    exception: string | null, due: number | null, now: number): PreparedQuery {
    return this.db.prepare(`UPDATE stripe_operations SET state=?,result_json=?,exception_code=?,next_attempt_at=?,lease_until_at=NULL,
      updated_at=?,version=version+1 WHERE operation_key=? AND version=? AND state='sending'`)
      .bind(state, result, exception, due, now, key, version);
  }
  private outcome(row: StripeOperation): OperationOutcome {
    return { state: row.state, result: row.result_json ? JSON.parse(row.result_json) as Session | RefundResult : null };
  }
  /** Bounded recovery list for later scheduled lifecycle processing. */
  async due(now: number): Promise<StripeOperation[]> {
    return (await this.db.prepare(`SELECT * FROM stripe_operations WHERE state IN ('pending','sending','unknown') AND next_attempt_at<=?
      AND (lease_until_at IS NULL OR lease_until_at<=?) ORDER BY next_attempt_at,operation_key LIMIT 25`).bind(now, now).all<StripeOperation>()).results;
  }
  async exceptions(): Promise<StripeOperation[]> {
    return (await this.db.prepare(`SELECT * FROM stripe_operations WHERE state IN ('unknown','failed','reconcile')
      ORDER BY updated_at,operation_key LIMIT 25`).all<StripeOperation>()).results;
  }
}
