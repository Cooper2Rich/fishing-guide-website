import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';
import { Stripe, checkoutBody } from './stripe.ts';
import type { Session } from './stripe.ts';
import { StripeOperations } from './stripe-operations.ts';
import { Capacity } from './storage/capacity.ts';
import { Outbox } from './storage/outbox.ts';

type Approval = { id: string; inquiry_id: string; booking_deadline_at: number; business_state: string };
type Attempt = { id: string; inquiry_id: string; approval_id: string; generation: number; provider_session_id: string | null;
 provider_payment_id: string | null; native_expires_at: number; state: string; replacement_operation_key: string; verified_at: number | null };
export type CheckoutResult = { state: 'payable'; url: string } | { state: 'unavailable' | 'expired' | 'busy' };
const FINAL_WINDOW = 85_500_000;
const LEASE = 90_000; // Three bounded 10s requests plus SQL; every write is fenced.
const paymentFacts = `EXISTS(SELECT 1 FROM stripe_event_details d JOIN checkout_attempts c ON c.id=d.checkout_id
 WHERE c.inquiry_id=a.inquiry_id AND (json_extract(d.verified_json,'$.paid')=1 OR json_extract(d.verified_json,'$.status')='complete'))`;

/** All entry points are internal or explicit authenticated POSTs. Browser returns
 * and session-expired webhooks never authorize confirmation or capacity reuse. */
export class CheckoutLifecycle {
 readonly db: AtomicDatabase; readonly operations: StripeOperations; readonly clock: () => number;
 constructor(db: AtomicDatabase, stripe: Stripe, clock: () => number = Date.now) { this.db=db; this.operations=new StripeOperations(db,stripe); this.clock=clock; }
 private approval(id: string) {
   return this.db.prepare(`SELECT a.id,a.inquiry_id,a.booking_deadline_at,i.business_state FROM approvals a
     JOIN inquiries i ON i.id=a.inquiry_id WHERE i.id=? AND a.mode='online' ORDER BY a.revision DESC LIMIT 1`).bind(id).first<Approval>();
 }
 private attempts(a: Approval) { return this.db.prepare('SELECT * FROM checkout_attempts WHERE approval_id=? ORDER BY generation LIMIT 101').bind(a.id).all<Attempt>(); }
 private async owns(a: Approval, token: string) {
   return Boolean(await this.db.prepare('SELECT approval_id FROM checkout_lifecycles WHERE approval_id=? AND lease_token=? AND lease_until_at>?')
     .bind(a.id,token,this.clock()).first());
 }
 private fence(a: Approval, token: string) { return this.db.prepare(`INSERT INTO audit_entries(id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   VALUES(CASE WHEN EXISTS(SELECT 1 FROM checkout_lifecycles WHERE approval_id=? AND lease_token=? AND lease_until_at>?) THEN ? ELSE NULL END,
   'system',?,'checkout.reconcile',?,'{}',?)`).bind(a.id,token,this.clock(),crypto.randomUUID(),a.inquiry_id,crypto.randomUUID(),this.clock()); }
 private revoke(a: Approval, now: number): PreparedQuery { return this.db.prepare("UPDATE private_access SET revoked_at=? WHERE inquiry_id=? AND scope='payment-only' AND revoked_at IS NULL").bind(now,a.inquiry_id); }
 private async exception(a: Approval, token: string, code: string) {
   const now=this.clock();
   await this.db.batch([this.fence(a,token),this.db.prepare('UPDATE checkout_lifecycles SET exception_code=?,updated_at=?,version=version+1 WHERE approval_id=? AND lease_token=?')
     .bind(code,now,a.id,token),...(code?[new Outbox(this.db).enqueueStatement({id:crypto.randomUUID(),inquiryId:a.inquiry_id,
       eventKey:`${a.id}:checkout-recovery`,recipientKey:'tyson',template:'staff-checkout-recovery',payload:{approval:a.id}},now)]:[])]);
 }
 private expected(c: Attempt) { return {booking:c.inquiry_id,approval:c.approval_id,attempt:c.id,generation:c.generation,expires:c.native_expires_at}; }
 private receipt(a:Approval) { return this.db.prepare(`SELECT p.checkout_id FROM deposit_confirmations r JOIN payments p ON p.id=r.payment_id
   WHERE r.approval_id=?`).bind(a.id).first<{checkout_id:string}>(); }
 private async payable(a:Approval,c:Attempt,token:string) {
   return Boolean(await this.db.prepare(`SELECT a.id FROM approvals a JOIN inquiries i ON i.id=a.inquiry_id
     JOIN calendar_allocations h ON h.approval_id=a.id AND h.kind='hold' AND h.state='active'
     JOIN checkout_lifecycles l ON l.approval_id=a.id
     WHERE a.id=? AND i.business_state='awaiting-deposit' AND a.booking_deadline_at>?
     AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=a.inquiry_id)
     AND l.lease_token=? AND l.lease_until_at>?
     AND h.start_at=a.start_at AND h.end_at=a.end_at AND h.expires_at=a.booking_deadline_at
     AND ?=(SELECT id FROM checkout_attempts WHERE inquiry_id=a.inquiry_id ORDER BY generation DESC LIMIT 1)
     AND NOT (${paymentFacts}) AND NOT EXISTS(SELECT 1 FROM payments WHERE inquiry_id=a.inquiry_id AND state IN ('pending','unknown','succeeded'))`)
     .bind(a.id,this.clock(),token,this.clock(),c.id).first());
 }
 private async facts(a: Approval, token: string) {
   const row=await this.db.prepare(`SELECT a.id FROM approvals a WHERE a.id=? AND (${paymentFacts}
     OR EXISTS(SELECT 1 FROM payments WHERE inquiry_id=a.inquiry_id AND state IN ('pending','unknown','succeeded'))
     OR EXISTS(SELECT 1 FROM checkout_attempts WHERE inquiry_id=a.inquiry_id AND state='paid'))`).bind(a.id).first();
   if (!row) return false;
   // A dated authenticated inbox receipt is the confirmation authority. Query
   // observations alone still require review and never invent occurrence time.
   await this.db.batch([this.fence(a,token),this.revoke(a,this.clock())]);
   const confirmed=await this.db.prepare(`SELECT r.approval_id FROM deposit_confirmations r WHERE r.approval_id=?
     AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.inquiry_id=r.inquiry_id AND p.kind='deposit' AND p.id<>r.payment_id AND p.state IN ('pending','unknown','succeeded'))
     AND NOT EXISTS(SELECT 1 FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id
       JOIN checkout_attempts c ON c.id=d.checkout_id WHERE c.inquiry_id=r.inquiry_id AND e.state='failed')`).bind(a.id).first();
   await this.exception(a,token,confirmed?'':a.booking_deadline_at<=this.clock() || a.business_state!=='awaiting-deposit'?'late-or-conflicting-payment':'payment-review-required');
   return true;
 }
 private async verify(a: Approval,c: Attempt,token: string,expire: boolean): Promise<Session | null> {
   let session: Session;
   if (!c.provider_session_id) {
     const outcome=await this.operations.createCheckout(c.id,this.clock(),token);
     if (outcome.state!=='succeeded' || !outcome.result || !('expires' in outcome.result)) return null;
     session=outcome.result;
     await this.db.batch([this.fence(a,token),this.db.prepare('UPDATE checkout_attempts SET provider_session_id=?,version=version+1 WHERE id=? AND provider_session_id IS NULL')
       .bind(session.id,c.id)]);
     c={...c,provider_session_id:session.id};
   }
   session=await this.operations.stripe.session(c.provider_session_id!,this.expected(c));
   if (session.status==='open' && !session.paid && expire) {
     if (!await this.owns(a,token)) return null;
     await this.operations.expireCheckout(c.id,`expire-${c.id}`,this.clock());
     // Even a lost expire response is resolved by a NEW authoritative query.
     session=await this.operations.stripe.session(c.provider_session_id!,this.expected(c));
   }
   const now=this.clock(); const state=session.paid?'paid':session.status==='expired'?'expired':session.status==='open'?'open':'unknown';
   const statements=[this.fence(a,token),this.db.prepare(`UPDATE checkout_attempts SET state=?,provider_payment_id=?,verified_at=?,version=version+1 WHERE id=? AND state<>'paid'`)
     .bind(state,session.payment,now,c.id)];
   if (session.status==='expired' && !session.paid) {
     // Terminal provider truth also resolves an unknown expiry journal. A stale
     // in-flight finisher is fenced by the operation version increment.
     statements.push(this.db.prepare(`UPDATE stripe_operations SET state='succeeded',result_json=?,exception_code=NULL,
       next_attempt_at=NULL,lease_until_at=NULL,updated_at=?,version=version+1
       WHERE kind='checkout-expire' AND target_id=? AND state<>'succeeded'`).bind(JSON.stringify({...session,url:null}),now,c.id));
     statements.push(this.db.prepare(`UPDATE provider_events SET state='processed',processed_at=?,exception_code=NULL WHERE state='received'
       AND id IN(SELECT event_id FROM stripe_event_details WHERE checkout_id=? AND json_extract(verified_json,'$.status')='expired'
       AND json_extract(verified_json,'$.paid')=0)`).bind(now,c.id));
   }
   if (session.status==='complete' || session.paid) statements.push(this.revoke(a,now));
   await this.db.batch(statements);
   if (session.status==='complete' || session.paid) { await this.exception(a,token,'payment-review-required'); return null; }
   return session;
 }
 async run(id: string): Promise<CheckoutResult> { return this.advance(id,false); }
 /** Authorizing cancellation reuses the same lease and native verification,
  * but closes every unpaid attempt and never creates a replacement. The
  * resolution transaction still rechecks financial truth before slot release. */
 async closeForResolution(id: string): Promise<void> { await this.advance(id,true); }
 private async advance(id: string,closing: boolean): Promise<CheckoutResult> {
   const a=await this.approval(id); if (!a) return {state:'unavailable'};
   const start=this.clock();
   // Deadline access revocation does not depend on a provider, lease or budget.
   if (a.booking_deadline_at<=start) await this.revoke(a,start).run();
   await this.db.prepare(`INSERT INTO checkout_lifecycles(approval_id,inquiry_id,next_check_at,updated_at) VALUES(?,?,?,?)
     ON CONFLICT(approval_id) DO NOTHING`).bind(a.id,id,start,start).run();
   const token=crypto.randomUUID();
   const claim=await this.db.prepare(`UPDATE checkout_lifecycles SET lease_token=?,lease_until_at=?,updated_at=?,version=version+1
     WHERE approval_id=? AND (lease_until_at IS NULL OR lease_until_at<=?)`).bind(token,start+LEASE,start,a.id,start).run();
   if (claim.meta.changes!==1) return {state:'busy'};
   const wake=(await this.db.prepare('SELECT wake_sequence FROM checkout_lifecycles WHERE approval_id=?').bind(a.id).first<{wake_sequence:number}>())!.wake_sequence;
   const cap=new Capacity(this.db); const budget=`checkout-${token}`; let reserved=false;
   try {
     const receipt=await this.receipt(a);
     if (!receipt && await this.facts(a,token)) return {state:'unavailable'};
     // A confirmed payment can leave a newer raw session open. Its cleanup is
     // durable provider work, independent of the atomic financial receipt.
     // No cleanup failure may undo confirmation or free its reserved capacity.
     if(receipt) {
       const remaining=(await this.attempts(a)).results.filter(c=>c.id!==receipt.checkout_id && c.state!=='expired' && c.state!=='failed');
       if(!remaining.length) { await this.facts(a,token); return {state:'unavailable'}; }
       if(!this.operations.stripe.config) { await this.exception(a,token,'confirmed-checkout-cleanup-unavailable');return {state:'unavailable'}; }
       await this.db.batch(cap.reserveStatements(budget,'existing-work',[
         {budgetId:'intake-requests',units:10},{budgetId:'intake-reads',units:500},{budgetId:'intake-writes',units:200},
         {budgetId:'intake-storage',units:16000},{budgetId:'intake-cpu',units:200}],start,start+LEASE));reserved=true;
       let providerRequests=0;
       for(const c of remaining.slice(0,3)) {
         // A lost create may need its original key replay before GET/expire/GET.
         // Keep that fourth request inside the reserved ten-request envelope.
         const requests=c.provider_session_id?3:4;
         if(providerRequests+requests>10)break;
         providerRequests+=requests;
         if(c.state==='paid') {await this.exception(a,token,'additional-payment-review-required');return {state:'unavailable'};}
         const terminal=await this.verify(a,c,token,true);
         if(!terminal || terminal.status!=='expired') {await this.exception(a,token,'confirmed-checkout-cleanup-required');return {state:'unavailable'};}
       }
       const pending=(await this.attempts(a)).results.some(c=>c.id!==receipt.checkout_id && c.state!=='expired' && c.state!=='failed');
       if(pending)await this.exception(a,token,'confirmed-checkout-cleanup-required');
       else await this.facts(a,token);
       return {state:'unavailable'};
     }
     if (!this.operations.stripe.config) { await this.exception(a,token,'provider-unavailable'); return {state:'unavailable'}; }
     // Existing booking/recovery priority still needs fresh measured headroom.
     await this.db.batch(cap.reserveStatements(budget,'existing-work',[
       {budgetId:'intake-requests',units:10},{budgetId:'intake-reads',units:500},{budgetId:'intake-writes',units:200},
       {budgetId:'intake-storage',units:16000},{budgetId:'intake-cpu',units:200}],start,start+LEASE)); reserved=true;
     const list=(await this.attempts(a)).results;
     if (!list.length || list.length>100) { await this.exception(a,token,'attempt-reconciliation-required'); return {state:'unavailable'}; }
     const final=a.booking_deadline_at-start<=FINAL_WINDOW;
     let current: Session | null=null;
     for (const c of list) {
       // Re-query every payable/unclear attempt. Never trust a webhook's old open
       // snapshot or replace a completed/processing/unknown prior generation.
       const last=c.id===list.at(-1)!.id;
       const mustExpire=closing || a.business_state!=='awaiting-deposit' || a.booking_deadline_at<=this.clock() || !last || final && c.native_expires_at!==a.booking_deadline_at;
       const s=await this.verify(a,c,token,mustExpire);
       if (!s) { await this.exception(a,token,'payment-or-provider-reconciliation'); return {state:'unavailable'}; }
       if (!last && s.status!=='expired' || mustExpire && s.status!=='expired') { await this.exception(a,token,'expiry-unverified'); return {state:'unavailable'}; }
       current=s;
     }
     if (await this.facts(a,token)) return {state:'unavailable'};
     if (a.booking_deadline_at<=this.clock()) {
       const now=this.clock();
       // Fresh all-attempt receipts, no payment/inbox race, same current approval
       // and active hold are required INSIDE the release transaction.
       await this.db.batch([this.fence(a,token),this.db.prepare(`UPDATE inquiries SET business_state='expired-unpaid',updated_at=?,version=version+1
         WHERE id=? AND business_state='awaiting-deposit' AND EXISTS(SELECT 1 FROM approvals a WHERE a.id=?
         AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=a.inquiry_id) AND a.booking_deadline_at<=?
         AND NOT (${paymentFacts}) AND NOT EXISTS(SELECT 1 FROM payments WHERE inquiry_id=a.inquiry_id AND state IN ('pending','unknown','succeeded'))
         AND NOT EXISTS(SELECT 1 FROM checkout_attempts WHERE approval_id=a.id AND (state<>'expired' OR verified_at<?)))`)
         .bind(now,id,a.id,now,start),
         this.db.prepare(`UPDATE calendar_allocations SET state='released',version=version+1 WHERE approval_id=? AND kind='hold' AND state='active'
           AND EXISTS(SELECT 1 FROM inquiries WHERE id=? AND business_state='expired-unpaid')`).bind(a.id,id),
         this.db.prepare(`INSERT INTO outbox(id,inquiry_id,event_key,recipient_key,template,payload_json,state,next_attempt_at,retry_until_at,created_at,updated_at)
          SELECT 'expired-'||a.id,i.id,a.id||':expired','customer:'||i.id,'customer-expired',json_object('approval',a.id),'pending',?,?,?,?
          FROM approvals a JOIN inquiries i ON i.id=a.inquiry_id WHERE a.id=? AND i.business_state='expired-unpaid'
           AND NOT EXISTS(SELECT 1 FROM calendar_allocations WHERE approval_id=a.id AND state='active')
          ON CONFLICT(event_key,recipient_key) DO NOTHING`).bind(now,now+86400000,now,now,a.id)]);
       const released=await this.db.prepare("SELECT id FROM calendar_allocations WHERE approval_id=? AND state='active'").bind(a.id).first();
       await this.exception(a,token,released?'expiry-reconciliation-required':''); return {state:released?'unavailable':'expired'};
     }
     if (a.business_state!=='awaiting-deposit') return {state:'unavailable'};
     if (closing) { await this.exception(a,token,''); return {state:'unavailable'}; }
     if (current?.status==='open' && current.url) {
       if (!await this.payable(a,list.at(-1)!,token)) {
         await this.verify(a,list.at(-1)!,token,true); await this.exception(a,token,'approval-changed-during-reconciliation');
         return {state:'unavailable'};
       }
       await this.exception(a,token,''); return {state:'payable',url:current.url};
     }
     if (current?.status!=='expired' || a.booking_deadline_at-this.clock()<1_800_000) { await this.exception(a,token,'final-attempt-unavailable'); return {state:'unavailable'}; }
     const now=this.clock(); const generation=list.at(-1)!.generation+1; const attempt=crypto.randomUUID(); const key=`create-${attempt}`;
     const expires=Math.min(a.booking_deadline_at,Math.floor(now/1000)*1000+86_400_000);
     const expected={booking:id,approval:a.id,attempt,generation,expires};
     const body=checkoutBody(expected,a.booking_deadline_at,now,this.operations.stripe.config.origin);
     await this.db.batch([this.fence(a,token),this.db.prepare(`INSERT INTO checkout_attempts(id,inquiry_id,approval_id,generation,environment,
       replacement_operation_key,state,native_expires_at,created_at) VALUES(?,?,?,?,'preview',?,'provisioning',?,?)`)
       .bind(attempt,id,a.id,generation,key,expires,now),this.operations.insertStatement(key,'checkout-create',attempt,
         {path:'/v1/checkout/sessions',body,expected,deadline:a.booking_deadline_at},now)]);
     const c=(await this.attempts(a)).results.at(-1)!;
     current=await this.verify(a,c,token,false);
     if (current?.status==='open' && current.url && await this.payable(a,c,token) && !await this.facts(a,token)) {
       await this.exception(a,token,''); return {state:'payable',url:current.url};
     }
     if (current?.status==='open' && await this.owns(a,token)) await this.verify(a,c,token,true);
     await this.exception(a,token,'creation-reconciliation-required'); return {state:'unavailable'};
   } catch {
     if (await this.owns(a,token)) await this.exception(a,token,'provider-or-capacity-unavailable');
     return {state:'unavailable'};
   } finally {
     if (reserved) await this.db.prepare("UPDATE budget_reservations SET state='settled',version=version+1 WHERE operation_key=? AND state='reserved'").bind(budget).run();
     const latest=await this.approval(id);let next:number|null=null;
     if(latest?.id===a.id && latest.business_state==='awaiting-deposit') {
       const c=(await this.attempts(a)).results.at(-1);
       const status=await this.db.prepare('SELECT exception_code FROM checkout_lifecycles WHERE approval_id=?').bind(a.id).first<{exception_code:string|null}>();
       const retry=await this.db.prepare(`SELECT MIN(next_attempt_at) due FROM stripe_operations WHERE target_id=? AND state IN ('pending','sending','unknown')`)
         .bind(c?.id??'').first<{due:number|null}>();
       // The minute scheduler handles due work; a healthy session needs no
       // minute-by-minute provider polling or repeated capacity envelope.
       next=!status?.exception_code && c?.state==='open'
         ?Math.min(c.native_expires_at,a.booking_deadline_at-FINAL_WINDOW>this.clock()?a.booking_deadline_at-FINAL_WINDOW:a.booking_deadline_at)
         :c?.state==='paid'?Math.max(this.clock()+60_000,a.booking_deadline_at):Math.max(this.clock()+60_000,retry?.due??0);
     }
     if(latest?.id===a.id && await this.receipt(a)) {
       const pending=await this.db.prepare(`SELECT c.id FROM checkout_attempts c JOIN payments p ON p.id=
         (SELECT payment_id FROM deposit_confirmations WHERE approval_id=?)
         WHERE c.approval_id=? AND c.id<>p.checkout_id AND c.state NOT IN ('expired','failed') LIMIT 1`).bind(a.id,a.id).first();
       if(pending)next=this.clock()+60_000;
     }
     await this.db.prepare(`UPDATE checkout_lifecycles SET lease_token=NULL,lease_until_at=NULL,
       next_check_at=CASE WHEN approval_id<>(SELECT id FROM approvals WHERE inquiry_id=? ORDER BY revision DESC LIMIT 1) THEN NULL
       WHEN wake_sequence<>? THEN MIN(COALESCE(next_check_at,?),?) ELSE ? END,updated_at=?,version=version+1
       WHERE approval_id=? AND lease_token=?`).bind(id,wake,this.clock(),this.clock(),next,this.clock(),a.id,token).run();
   }
 }
 /** Indexed, fair one-minute reconciliation. Bounded work and elapsed-time guard
  * keep outages from creating unbounded provider fanout in a scheduled invocation. */
 async recover(limit=3): Promise<void> {
   const start=this.clock();
   const rows=await this.db.prepare(`SELECT inquiry_id FROM checkout_lifecycles WHERE next_check_at<=?
     ORDER BY next_check_at,approval_id LIMIT ?`).bind(start,limit).all<{inquiry_id:string}>();
   for (const row of rows.results) { if (this.clock()-start>45_000) break; await this.run(row.inquiry_id); }
 }
}
