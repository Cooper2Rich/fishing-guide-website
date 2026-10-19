import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';
import type { ApprovalRow, InquiryRow, QuoteRow } from './storage/records.ts';
import type { ApprovalQuote, RequestQuote } from './domain/quotes.ts';
import type { ServiceSelection } from './domain/services.ts';
import { createApprovalQuote, INITIAL_PRICES } from './domain/quotes.ts';
import { currentPrices } from './prices.ts';
import { CLOSED_READINESS, currentServicePolicy } from './readiness.ts';
import { calendarInterval, chicagoDay } from './calendar-time.ts';
import { hashToken, StaffAuthError } from './staff-auth.ts';
import { checkoutBody, Stripe } from './stripe.ts';
import type { Session } from './stripe.ts';
import { StripeOperations } from './stripe-operations.ts';
import { customerIssueStatements, customerSecret } from './customer-access.ts';
import { Capacity, DAY } from './storage/capacity.ts';
import { Outbox } from './storage/outbox.ts';

export type ApprovalInput = { operation: string; version: number; selection: ServiceSelection; start: number; end: number;
 deadline: number; meeting: string; gear: string; personalGear: boolean; priceVersion: string; readinessVersion: string };
export type ApprovalReview = ApprovalInput & { quote: ApprovalQuote; originalId: string; revision: number };
type Draft = ApprovalReview & { approval: string; attempt: string; providerKey: string; expires: number; generation?: number };
export type Preparation = { id: string; inquiry_id: string; actor_id: string; fingerprint: string; draft_json: string;
 state: 'preparing' | 'abandoning' | 'approved' | 'rolled-back'; created_at: number; lock_until_at: number; provider_session_id: string | null; version: number };
export type ApprovalResult = 'approved' | 'recovering' | 'rolled-back';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
/** This is the business range, independent of Stripe's shorter native lifetime. */
export function approvalWindow(start: number, end: number, deadline: number, now: number): void {
 calendarInterval(start,end);
 if (![deadline,now].every(Number.isSafeInteger) || deadline < now+1800000 || deadline > now+259200000 || deadline >= start)
   throw new RangeError('Choose an exact deposit deadline 30 minutes through 72 elapsed hours from approval, strictly before the trip starts.');
}
async function owner(db: AtomicDatabase, actor: string) {
 if (!await db.prepare("SELECT id FROM administrators WHERE id=? AND role='tyson' AND enabled=1").bind(actor).first()) throw new StaffAuthError(403);
}
export async function reviewApproval(db: AtomicDatabase, id: string, input: ApprovalInput, now: number, phone = false): Promise<ApprovalReview> {
 if (phone) { calendarInterval(input.start,input.end); if(input.start<=now || input.deadline!==0) throw new RangeError('Choose a future actual interval for the phone arrangement.'); }
 else approvalWindow(input.start,input.end,input.deadline,now);
 if (!uuid.test(input.operation) || !Number.isSafeInteger(input.version) || input.version < 1 || !input.meeting.trim() || input.meeting.length>2000
   || !input.gear.trim() || input.gear.length>2000 || typeof input.personalGear!=='boolean'
   || input.selection.kind==='fishing' && input.selection.lake==='discussion') throw new RangeError('Review the final lake, actual times, meeting and gear arrangements.');
 const row = await db.prepare("SELECT * FROM inquiries WHERE id=? AND business_state='requested' AND kind<>'recommendation' AND version=?").bind(id,input.version).first<InquiryRow>();
 if(phone && (!await db.prepare("SELECT id FROM audit_entries WHERE inquiry_id=? AND action='phone.draft' LIMIT 1").bind(id).first()
   || await db.prepare("SELECT id FROM approvals WHERE inquiry_id=? LIMIT 1").bind(id).first()
   || await db.prepare("SELECT id FROM approval_preparations WHERE inquiry_id=? AND state IN ('preparing','abandoning','approved') LIMIT 1").bind(id).first())) throw new RangeError('Only a standalone phone draft without an online approval can be confirmed here.');
 const original = await db.prepare("SELECT * FROM quotes WHERE inquiry_id=? AND stage='request' ORDER BY revision LIMIT 1").bind(id).first<QuoteRow>();
 if (!row || !original || row.kind!==input.selection.kind) throw new RangeError('This request changed or is not eligible. Reload and review it.');
 const prices = await currentPrices(db); const policy = await currentServicePolicy(db,input.selection,chicagoDay(input.start),now);
 if (prices.id!==input.priceVersion || policy.version!==input.readinessVersion || Object.keys(policy.errors).length) throw new RangeError('Rates or service readiness changed. Reload and review the current eligible service.');
 const revision = (await db.prepare('SELECT COALESCE(MAX(revision),0)+1 n FROM approvals WHERE inquiry_id=?').bind(id).first<{n:number}>())!.n;
 return {...input,meeting:input.meeting.trim(),gear:input.gear.trim(),originalId:original.id,revision,
   quote:createApprovalQuote(JSON.parse(original.snapshot_json) as RequestQuote,revision,input.selection,prices,{...policy.context,date:chicagoDay(input.start)})};
}
// Account-wide measured budgets are shared with intake. Reserve a conservative
// workflow envelope plus actual serialized UTF-8, and both mail quota windows.
export function approvalCosts(review: ApprovalReview) { return [
 {budgetId:'intake-requests',units:10},{budgetId:'intake-reads',units:500},{budgetId:'intake-writes',units:200},
 {budgetId:'intake-storage',units:40000+new TextEncoder().encode(JSON.stringify(review)).byteLength*3},
 {budgetId:'intake-cpu',units:200},{budgetId:'intake-mail-day',units:30},{budgetId:'intake-mail-month',units:30}]; }
export class Approvals {
 readonly db: AtomicDatabase; readonly operations: StripeOperations; readonly secret: string; readonly clock: ()=>number;
 constructor(db: AtomicDatabase,stripe: Stripe,secret: string,clock: ()=>number=Date.now) {
   this.db=db; this.operations=new StripeOperations(db,stripe); this.secret=secret; this.clock=clock;
 }
 get(id: string) { return this.db.prepare('SELECT * FROM approval_preparations WHERE id=?').bind(id).first<Preparation>(); }
 async approve(id: string,actor: string,input: ApprovalInput): Promise<ApprovalResult> {
   await owner(this.db,actor); customerSecret(this.secret);
   const fingerprint=await hashToken(JSON.stringify({id,actor,input})); const prior=await this.get(input.operation);
   if (prior) { if (prior.inquiry_id!==id || prior.actor_id!==actor || prior.fingerprint!==fingerprint) throw new RangeError('This operation belongs to a different approval.'); return this.resume(prior); }
   if (!this.operations.stripe.config) throw new RangeError('Checkout provisioning is unavailable. Call Tyson; this request has not been approved.');
   const now=this.clock(); const review=await reviewApproval(this.db,id,input,now);
   const generation=(await this.db.prepare('SELECT COALESCE(MAX(generation),0)+1 n FROM checkout_attempts WHERE inquiry_id=?').bind(id).first<{n:number}>())!.n;
   const draft: Draft={...review,generation,approval:`${input.operation}-approval`,attempt:`${input.operation}-checkout`,providerKey:`${input.operation}-create`,
     expires:Math.min(input.deadline,Math.floor(now/1000)*1000+86400000)};
   const expected={booking:id,approval:draft.approval,attempt:draft.attempt,generation,expires:draft.expires};
   const body=checkoutBody(expected,input.deadline,now,this.operations.stripe.config.origin);
   const lockUntil=Math.min(now+300000,input.start-1); const cap=new Capacity(this.db);
   try { await this.db.batch([
     ...cap.reserveStatements(input.operation,'new-work',approvalCosts(review),now,now+DAY),
     this.db.prepare(`INSERT INTO approval_preparations(id,inquiry_id,actor_id,fingerprint,draft_json,state,created_at,lock_until_at)
       VALUES (CASE WHEN EXISTS(SELECT 1 FROM inquiries WHERE id=? AND version=? AND business_state='requested')
       AND EXISTS(SELECT 1 FROM administrators WHERE id=? AND role='tyson' AND enabled=1)
       AND (SELECT COALESCE(price_version_id,?) FROM current_prices WHERE singleton=1)=?
       AND (SELECT COALESCE(version_id,?) FROM current_service_readiness WHERE singleton=1)=? THEN ? ELSE NULL END,?,?,?,?,'preparing',?,?)`)
       .bind(id,input.version,actor,INITIAL_PRICES.id,input.priceVersion,CLOSED_READINESS,input.readinessVersion,input.operation,id,actor,fingerprint,JSON.stringify(draft),now,lockUntil),
     this.db.prepare("UPDATE inquiries SET business_state='preparing-approval',updated_at=?,version=version+1 WHERE id=?").bind(now,id),
     this.db.prepare(`INSERT INTO calendar_allocations(id,resource,inquiry_id,kind,state,start_at,end_at,expires_at,operation_key,created_by,created_at)
       VALUES (?,'tyson',?,'provisional','active',?,?,?,?,?,?)`).bind(`${input.operation}-lock`,id,input.start,input.end,lockUntil,`approval:${input.operation}`,actor,now),
     this.operations.insertStatement(draft.providerKey,'checkout-create',draft.attempt,{path:'/v1/checkout/sessions',body,expected,deadline:input.deadline},now),
     this.audit(input.operation,actor,id,'approval.prepare',now),
   ]); } catch(error) {
     const winner=await this.get(input.operation);
     if (winner && winner.fingerprint===fingerprint && winner.actor_id===actor && winner.inquiry_id===id) return this.resume(winner);
     if (String(error).includes('calendar interval conflicts')) throw new RangeError('This interval overlaps a hold, reservation, block or unresolved provider outcome. Review the calendar.',{cause:error});
     throw error;
   }
   return this.resume((await this.get(input.operation))!);
 }
 private audit(id:string,actor:string,inquiry:string,action:string,now:number):PreparedQuery {
   return this.db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
     VALUES (?,?,'administrator',?,?,?,?,?)`).bind(crypto.randomUUID(),actor,inquiry,action,`${action}:${id}`,JSON.stringify({preparation:id}),now);
 }
 /** Bounded internal reconciliation also handles crashed/abandoned preparations.
  * Unknown results keep the allocation active even after the five minute lock.
  * Only verified terminal unpaid truth (or a never-dispatched operation) releases it. */
 async recover(now=this.clock(),limit=25):Promise<ApprovalResult[]> {
   const rows=(await this.db.prepare("SELECT * FROM approval_preparations WHERE state IN ('preparing','abandoning') AND lock_until_at<=? ORDER BY lock_until_at,id LIMIT ?").bind(now,limit).all<Preparation>()).results;
   const results:ApprovalResult[]=[]; for(const row of rows) { try { results.push(await this.resume(row)); } catch { results.push('recovering'); } } return results;
 }
 async abandon(operation:string,actor:string,id:string):Promise<ApprovalResult> {
   await owner(this.db,actor); const row=await this.get(operation);
   if(!row || row.actor_id!==actor || row.inquiry_id!==id) throw new RangeError('Preparation unavailable.');
   await this.db.prepare("UPDATE approval_preparations SET state='abandoning',version=version+1 WHERE id=? AND state='preparing'").bind(operation).run();
   return this.resume((await this.get(operation))!);
 }
 async continue(operation:string,actor:string,id:string):Promise<ApprovalResult> {
   await owner(this.db,actor); const row=await this.get(operation);
   if(!row || row.actor_id!==actor || row.inquiry_id!==id) throw new RangeError('Preparation unavailable.');
   return this.resume(row);
 }
 private async resume(row:Preparation):Promise<ApprovalResult> {
   if(row.state==='approved') return 'approved'; if(row.state==='rolled-back') return 'rolled-back';
   const d=JSON.parse(row.draft_json) as Draft; let now=this.clock();
   if(row.state==='abandoning' || now>=row.lock_until_at) {
     await this.db.prepare("UPDATE approval_preparations SET state='abandoning',version=version+1 WHERE id=? AND state='preparing'").bind(row.id).run();
     row=(await this.get(row.id))!;
   }
   let operation=await this.operations.get(d.providerKey);
   if(!operation) throw new Error('Missing durable checkout operation.');
   if(row.state==='abandoning' && operation.attempts===0 && operation.state==='pending') {
     // Fence dispatch before releasing: a concurrent executor's CAS can win,
     // in which case this UPDATE changes nothing and recovery retains capacity.
     await this.db.prepare("UPDATE stripe_operations SET state='failed',exception_code='provider-permanent',next_attempt_at=NULL,version=version+1 WHERE operation_key=? AND version=? AND attempts=0 AND state='pending'").bind(d.providerKey,operation.version).run();
   } else await this.operations.createCheckout(d.attempt,now);
   operation=(await this.operations.get(d.providerKey))!;
   if(operation.state==='failed') return this.rollback(row);
   if(operation.state!=='succeeded' || !operation.result_json) return 'recovering';
   const created=JSON.parse(operation.result_json) as Session;
   await this.db.prepare('UPDATE approval_preparations SET provider_session_id=? WHERE id=? AND provider_session_id IS NULL').bind(created.id,row.id).run();
   // Re-read provider truth before exposing payment access. A completed/paid or
   // unknown session is an exception; it can never be optimistically released.
   let current:Session;
   try { current=await this.operations.stripe.session(created.id,{booking:row.inquiry_id,approval:d.approval,attempt:d.attempt,generation:d.generation??1,expires:d.expires}); }
   catch { return 'recovering'; }
   now=this.clock(); row=(await this.get(row.id))!;
   if(row.state==='approved') return 'approved';
   if(row.state==='preparing' && now<row.lock_until_at && current.status==='open' && !current.paid && current.expires>now) {
     try { return await this.finalize(row,d,current,now); } catch {
       // Another identical caller may have committed the winning transaction.
       // Never expire its now-authorized checkout after losing that race.
       if((await this.get(row.id))!.state==='approved') return 'approved';
     }
   }
   await this.db.prepare("UPDATE approval_preparations SET state='abandoning',version=version+1 WHERE id=? AND state='preparing'").bind(row.id).run();
   if((await this.get(row.id))!.state==='approved') return 'approved';
   if(current.paid || current.status==='complete') return 'recovering';
   if(current.status!=='expired') {
     const outcome=await this.operations.expireCheckout(d.attempt,`${row.id}-expire`,this.clock());
     if(outcome.state!=='succeeded' || (outcome.result as Session|null)?.status!=='expired') return 'recovering';
   }
   return this.rollback(row);
 }
 private async rollback(row:Preparation):Promise<ApprovalResult> {
   const now=this.clock(); const d=JSON.parse(row.draft_json) as Draft; const receipt=crypto.randomUUID();
   await this.db.batch([
     this.db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
       SELECT ?,?,'administrator',?,'approval.rollback',?,'{}',? WHERE EXISTS(SELECT 1 FROM approval_preparations WHERE id=? AND state IN ('preparing','abandoning'))
       ON CONFLICT(operation_key) DO NOTHING`).bind(receipt,row.actor_id,row.inquiry_id,`approval.rollback:${row.id}`,now,row.id),
     this.db.prepare("UPDATE approval_preparations SET state='rolled-back',version=version+1 WHERE id=? AND EXISTS(SELECT 1 FROM audit_entries WHERE id=?)").bind(row.id,receipt),
     this.db.prepare("UPDATE inquiries SET business_state='requested',updated_at=?,version=version+1 WHERE id=? AND business_state='preparing-approval' AND EXISTS(SELECT 1 FROM audit_entries WHERE id=?)").bind(now,row.inquiry_id,receipt),
     this.db.prepare("UPDATE calendar_allocations SET state='released',version=version+1 WHERE id=? AND EXISTS(SELECT 1 FROM audit_entries WHERE id=?)").bind(`${row.id}-lock`,receipt),
     ...approvalCosts(d).map(c=>this.db.prepare("UPDATE budget_reservations SET state=?,version=version+1 WHERE operation_key=? AND budget_id=? AND state='reserved' AND EXISTS(SELECT 1 FROM audit_entries WHERE id=?)").bind(c.budgetId.includes('mail')?'released':'settled',row.id,c.budgetId,receipt)),
   ]);
   return (await this.get(row.id))!.state==='approved'?'approved':'rolled-back';
 }
 private async finalize(row:Preparation,d:Draft,session:Session,now:number):Promise<ApprovalResult> {
   const approval:ApprovalRow={id:d.approval,inquiry_id:row.inquiry_id,quote_id:`${row.id}-quote`,revision:d.revision,approved_by:row.actor_id,
     operation_key:`approval:${row.id}`,start_at:d.start,end_at:d.end,booking_deadline_at:d.deadline,arrangements_json:JSON.stringify({meeting:d.meeting,gear:d.gear,personalGear:d.personalGear}),mode:'online',created_at:row.created_at};
   const full=await customerIssueStatements(this.db,this.secret,approval,'full-record',crypto.randomUUID(),now,row.actor_id);
   const payment=await customerIssueStatements(this.db,this.secret,approval,'payment-only',crypto.randomUUID(),now,row.actor_id);
   const b=d.quote.breakdown; const cap=new Capacity(this.db);
   await this.db.batch([
     // A NOT NULL failure makes every later statement roll back on a stale
     // actor, price/readiness close, abandonment, elapsed lock or inquiry edit.
     this.db.prepare(`INSERT INTO quotes(id,inquiry_id,stage,revision,price_version_id,original_quote_id,snapshot_json,currency,base_cents,surcharge_cents,total_cents,deposit_cents,balance_cents,created_at)
       VALUES(CASE WHEN EXISTS(SELECT 1 FROM approval_preparations p JOIN inquiries i ON i.id=p.inquiry_id WHERE p.id=? AND p.state='preparing' AND p.lock_until_at>? AND i.business_state='preparing-approval' AND i.version=?)
       AND EXISTS(SELECT 1 FROM administrators WHERE id=? AND role='tyson' AND enabled=1)
       AND EXISTS(SELECT 1 FROM calendar_allocations WHERE id=? AND inquiry_id=? AND kind='provisional' AND state='active' AND start_at=? AND end_at=? AND expires_at=? AND operation_key=?)
       AND (SELECT COALESCE(price_version_id,?) FROM current_prices WHERE singleton=1)=?
       AND (SELECT COALESCE(version_id,?) FROM current_service_readiness WHERE singleton=1)=? THEN ? ELSE NULL END,?,'approval',?,?,?,?, 'USD',?,?,?,7500,?,?)`)
       .bind(row.id,now,d.version+1,row.actor_id,`${row.id}-lock`,row.inquiry_id,d.start,d.end,row.lock_until_at,`approval:${row.id}`,INITIAL_PRICES.id,d.priceVersion,CLOSED_READINESS,d.readinessVersion,approval.quote_id,row.inquiry_id,d.revision,d.priceVersion,d.originalId,JSON.stringify(d.quote),b.baseCents,b.surchargeCents,b.totalCents,b.balanceCents,now),
     this.db.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,'online',?)`).bind(approval.id,row.inquiry_id,approval.quote_id,d.revision,row.actor_id,approval.operation_key,d.start,d.end,d.deadline,approval.arrangements_json,row.created_at),
     this.db.prepare("UPDATE calendar_allocations SET kind='hold',approval_id=?,expires_at=?,version=version+1 WHERE id=? AND state='active' AND kind='provisional'").bind(approval.id,d.deadline,`${row.id}-lock`),
     this.db.prepare("UPDATE inquiries SET business_state='awaiting-deposit',updated_at=?,version=version+1 WHERE id=?").bind(now,row.inquiry_id),
     this.db.prepare(`INSERT INTO checkout_attempts(id,inquiry_id,approval_id,generation,environment,provider_session_id,replacement_operation_key,state,verified_at,native_expires_at,created_at)
       VALUES(?,?,?,?,'preview',?,?,'open',?,?,?)`).bind(d.attempt,row.inquiry_id,approval.id,d.generation??1,session.id,d.providerKey,now,d.expires,row.created_at),
     ...full.statements,...payment.statements,
     new Outbox(this.db).enqueueStatement({id:`${row.id}-mail`,inquiryId:row.inquiry_id,eventKey:`${approval.id}:approved`,recipientKey:`customer:${row.inquiry_id}`,
       template:'customer-approved-deposit',payload:{approval:approval.id,fullIssuance:full.id,paymentIssuance:payment.id}},now),
     ...approvalCosts(d).filter(c=>!c.budgetId.includes('mail')).map(c=>cap.finishStatement(row.id,c.budgetId,'settled')),
     this.db.prepare("UPDATE approval_preparations SET state='approved',version=version+1 WHERE id=? AND state='preparing'").bind(row.id),
     this.audit(row.id,row.actor_id,row.inquiry_id,'approval.commit',now),
   ]);
   return 'approved';
 }
}
