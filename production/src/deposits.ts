import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';

/** Append to the authenticated inbox transaction. All authority predicates are
 * SQL reads in that transaction, never an earlier advisory application read.
 * Receipt time may be late; occurrence must precede BOTH original deadlines.
 * A released/replaced/cancelled approval can never be resurrected by money. */
export function depositStatements(db: AtomicDatabase, event: string, now: number): PreparedQuery[] {
 const paid=`event_id=? AND paid=1 AND status='complete'`;
 const nonce=crypto.randomUUID();
 return [
  db.prepare(`INSERT INTO payments(id,inquiry_id,checkout_id,provider,environment,provider_payment_id,operation_key,
   provider_event_id,kind,amount_cents,currency,state,occurred_at,received_at)
   SELECT 'deposit-'||payment,inquiry_id,checkout_id,'stripe','preview',payment,'deposit-'||payload_hash,event_id,
   'deposit',7500,'USD',CASE WHEN paid=1 THEN 'succeeded' ELSE 'pending' END,occurred_at,received_at
   FROM verified_checkout_events WHERE event_id=? AND payment IS NOT NULL
   ON CONFLICT(provider,environment,provider_payment_id) DO NOTHING`).bind(event),
  db.prepare(`UPDATE payments SET state='succeeded',provider_event_id=?,occurred_at=(SELECT occurred_at FROM verified_checkout_events WHERE event_id=?),version=version+1
   WHERE state='pending' AND provider='stripe' AND environment='preview' AND EXISTS
   (SELECT 1 FROM verified_checkout_events v WHERE v.${paid} AND v.payment=payments.provider_payment_id
   AND v.checkout_id=payments.checkout_id AND v.inquiry_id=payments.inquiry_id)` ).bind(event,event,event),
  db.prepare(`INSERT INTO deposit_confirmations(inquiry_id,approval_id,payment_id,event_id,allocation_id,confirmed_at,mutation_nonce)
   SELECT v.inquiry_id,a.id,p.id,v.event_id,h.id,?,? FROM verified_checkout_events v
   JOIN payments p ON p.provider='stripe' AND p.environment='preview' AND p.provider_payment_id=v.payment
    AND p.inquiry_id=v.inquiry_id AND p.checkout_id=v.checkout_id AND p.kind='deposit' AND p.state='succeeded'
   JOIN approvals a ON a.id=v.approval_id AND a.inquiry_id=v.inquiry_id AND a.mode='online'
   JOIN inquiries i ON i.id=a.inquiry_id AND i.business_state='awaiting-deposit'
   JOIN quotes q ON q.id=a.quote_id AND q.inquiry_id=i.id AND q.stage='approval'
   JOIN calendar_allocations h ON h.approval_id=a.id AND h.inquiry_id=i.id AND h.resource='tyson'
    AND h.kind='hold' AND h.state='active' AND h.start_at=a.start_at AND h.end_at=a.end_at AND h.expires_at=a.booking_deadline_at
   WHERE v.${paid} AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id)
   AND v.occurred_at>=a.created_at-a.created_at%1000 AND v.occurred_at>=v.attempt_created_at-v.attempt_created_at%1000
   AND v.occurred_at<=?
   AND v.occurred_at<a.booking_deadline_at AND v.occurred_at<v.native_expires_at
   AND v.native_expires_at<=a.booking_deadline_at AND a.start_at>?
   AND q.currency='USD' AND q.deposit_cents=7500 AND q.total_cents>=7500 AND q.balance_cents=q.total_cents-7500
   AND NOT EXISTS(SELECT 1 FROM payments x WHERE x.inquiry_id=i.id AND x.id<>p.id AND x.kind='deposit' AND x.state IN ('succeeded','pending','unknown'))
   AND NOT EXISTS(SELECT 1 FROM verified_checkout_events x WHERE x.inquiry_id=i.id AND x.checkout_id<>v.checkout_id
     AND (x.paid=1 OR x.status='complete'))
   AND NOT EXISTS(SELECT 1 FROM calendar_allocations x WHERE x.resource='tyson' AND x.state='active' AND x.id<>h.id
     AND x.start_at<a.end_at AND x.end_at>a.start_at)
   ON CONFLICT DO NOTHING`).bind(now,nonce,event,now,now),
  db.prepare(`UPDATE calendar_allocations SET kind='reservation',expires_at=NULL,version=version+1 WHERE kind='hold' AND state='active'
   AND id IN(SELECT allocation_id FROM deposit_confirmations WHERE mutation_nonce=?)`).bind(nonce),
  db.prepare(`UPDATE inquiries SET business_state='confirmed',updated_at=?,version=version+1 WHERE business_state='awaiting-deposit'
   AND id IN(SELECT inquiry_id FROM deposit_confirmations WHERE mutation_nonce=?)`).bind(now,nonce),
  db.prepare(`UPDATE checkout_attempts SET state='paid',provider_payment_id=COALESCE(provider_payment_id,
   (SELECT v.payment FROM verified_checkout_events v WHERE v.event_id=?)),verified_at=?,version=version+1
   WHERE id IN(SELECT checkout_id FROM verified_checkout_events WHERE ${paid})
   AND NOT EXISTS(SELECT 1 FROM checkout_attempts c WHERE c.id<>checkout_attempts.id
     AND c.provider_payment_id=(SELECT payment FROM verified_checkout_events WHERE event_id=?))
   AND (provider_payment_id IS NULL OR provider_payment_id=(SELECT payment FROM verified_checkout_events WHERE event_id=?))`)
    .bind(event,now,event,event,event),
  db.prepare(`UPDATE private_access SET revoked_at=? WHERE scope='payment-only' AND revoked_at IS NULL AND inquiry_id IN
   (SELECT inquiry_id FROM verified_checkout_events WHERE event_id=? AND status='complete')`).bind(now,event),
  db.prepare(`INSERT INTO outbox(id,inquiry_id,event_key,recipient_key,template,payload_json,state,next_attempt_at,retry_until_at,created_at,updated_at)
   SELECT 'confirmation-'||approval_id,inquiry_id,approval_id||':confirmed','customer:'||inquiry_id,'customer-payment-confirmed',
    json_object('approval',approval_id,'payment',payment_id),'pending',?,?,?,? FROM deposit_confirmations WHERE mutation_nonce=?
   ON CONFLICT DO NOTHING`).bind(now,now+86_400_000,now,now,nonce),
  db.prepare(`INSERT INTO audit_entries(id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   SELECT 'confirmation-'||approval_id,'provider',inquiry_id,'deposit.confirmed','confirmation-'||approval_id,
    json_object('approval',approval_id,'payment',payment_id,'event',event_id),? FROM deposit_confirmations WHERE mutation_nonce=?
   ON CONFLICT(operation_key) DO NOTHING`).bind(now,nonce),
  db.prepare(`UPDATE provider_events SET state=CASE WHEN EXISTS(SELECT 1 FROM verified_checkout_events v JOIN deposit_confirmations r
    ON r.approval_id=v.approval_id JOIN payments p ON p.id=r.payment_id AND p.checkout_id=v.checkout_id
    AND (p.provider_payment_id=v.payment OR v.paid=0 AND v.payment IS NULL)
    WHERE v.event_id=?) THEN 'processed' ELSE 'failed' END,
   exception_code=CASE WHEN EXISTS(SELECT 1 FROM verified_checkout_events v JOIN deposit_confirmations r
    ON r.approval_id=v.approval_id JOIN payments p ON p.id=r.payment_id AND p.checkout_id=v.checkout_id
    AND (p.provider_payment_id=v.payment OR v.paid=0 AND v.payment IS NULL)
    WHERE v.event_id=?) THEN NULL
    WHEN EXISTS(SELECT 1 FROM verified_checkout_events WHERE event_id=? AND paid=0) THEN 'payment-pending'
    ELSE 'late-or-conflicting-payment' END,processed_at=?,next_attempt_at=NULL
   WHERE id=? AND EXISTS(SELECT 1 FROM verified_checkout_events WHERE event_id=?)`).bind(event,event,event,now,event,event),
  db.prepare(`UPDATE provider_events SET state='processed',exception_code=NULL,processed_at=?,next_attempt_at=NULL
   WHERE state='failed' AND exception_code='payment-pending' AND id IN
   (SELECT old.event_id FROM verified_checkout_events old JOIN verified_checkout_events paid ON paid.checkout_id=old.checkout_id
    JOIN deposit_confirmations r ON r.approval_id=paid.approval_id JOIN payments p ON p.id=r.payment_id AND p.provider_payment_id=paid.payment
    WHERE paid.event_id=? AND paid.paid=1 AND old.paid=0 AND (old.payment IS NULL OR old.payment=paid.payment))`).bind(now,event),
  db.prepare(`INSERT INTO audit_entries(id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   SELECT 'deposit-event-'||v.event_id,'provider',v.inquiry_id,'deposit.event-applied','deposit-event-'||v.payload_hash,
    json_object('event',v.event_id,'checkout',v.checkout_id,'outcome',e.state,'exception',e.exception_code),?
   FROM verified_checkout_events v JOIN provider_events e ON e.id=v.event_id WHERE v.event_id=?
   ON CONFLICT(operation_key) DO NOTHING`).bind(now,event),
  db.prepare(`UPDATE checkout_lifecycles SET exception_code=(SELECT exception_code FROM provider_events WHERE id=?),
   updated_at=?,version=version+1 WHERE approval_id IN(SELECT approval_id FROM verified_checkout_events WHERE event_id=?)`)
   .bind(event,now,event),
 ];
}

/** Bounded recovery of durable inbox facts left by an interrupted old consumer.
 * Paid provider-query observations alone retain a review exception until a
 * dated authenticated completion event arrives; no occurrence is fabricated.
 * One indexed lookup + one 13-statement batch = at most 14 D1 queries per pass
 * (one query when empty), leaving the backlog durable for later minute passes.
 * The scheduler's combined phase budget is a separate launch gate (US-025). */
export async function recoverDeposits(db:AtomicDatabase,now:number):Promise<boolean> {
 const rows=await db.prepare(`SELECT e.id FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id
   WHERE e.state='received' AND e.event_type='checkout.session.completed' AND d.checkout_id IS NOT NULL
   ORDER BY e.received_at,e.id LIMIT 1`).all<{id:string}>();
 for(const row of rows.results) await db.batch(depositStatements(db,row.id,now));
 return rows.results.length>0;
}
