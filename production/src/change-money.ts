import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { StaffAuthError, hashToken, RECENT_AGE, IDLE_AGE } from './staff-auth.ts';
import { approvedAccess } from './customer-access.ts';
import { changePolicy, currentGuideCancellation } from './changes.ts';
import type { ChangeReceipt } from './changes.ts';
import { Capacity, DAY } from './storage/capacity.ts';
import { StripeOperations } from './stripe-operations.ts';
import type { RefundResult, Stripe } from './stripe.ts';
import { Outbox } from './storage/outbox.ts';

export type Resolution = {operation:string;request:string;approval:string;version:number;action:'cancel'|'retain'|'refund'|'transfer';start:number;end:number};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
/** Reused by reviewed deletion: unresolved money or a retained refundable
 * position must survive archival/deletion requests. No provider scan is needed. */
export async function blocksFinancialDeletion(db:AtomicDatabase,id:string):Promise<boolean> {
 return Boolean(await db.prepare(`SELECT 1 FROM credits WHERE (source_inquiry_id=? OR target_inquiry_id=?) AND forfeited_at IS NULL AND state<>'refunded'
 UNION ALL SELECT 1 FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.inquiry_id=? AND r.state<>'succeeded'
 UNION ALL SELECT 1 FROM change_requests WHERE inquiry_id=? AND state IN ('requested','reviewing')
 UNION ALL SELECT 1 FROM payments p WHERE p.inquiry_id=? AND p.kind='deposit' AND p.state IN ('pending','unknown','succeeded') AND NOT EXISTS(SELECT 1 FROM credits c WHERE c.original_payment_id=p.id AND (c.state='refunded' OR c.forfeited_at IS NOT NULL))
 UNION ALL SELECT 1 FROM checkout_attempts WHERE inquiry_id=? AND state NOT IN ('expired','paid') LIMIT 1`).bind(id,id,id,id,id,id).first());
}
async function authorized(db:AtomicDatabase,actor:StaffActor,now:number,action:string) {
 const row=await db.prepare(`SELECT a.role,s.authenticated_at FROM administrators a JOIN sessions s ON s.administrator_id=a.id WHERE a.id=? AND a.enabled=1
 AND s.token_hash=? AND s.revoked_at IS NULL AND s.created_at<=? AND s.authenticated_at<=? AND s.expires_at>? AND s.last_seen_at>?
 AND a.role IN ('tyson','cooper')`).bind(actor.id,actor.tokenHash,now,now,now,now-IDLE_AGE).first<{role:string;authenticated_at:number}>();
 if(!row || ['transfer','retain','cancel'].includes(action)&&row.role!=='tyson')throw new StaffAuthError(403);
 if(action==='refund'&&now-row.authenticated_at>=RECENT_AGE)throw new StaffAuthError(428);
}
/** A paid Checkout stays paid. Only unpaid/unverified/unknown attempts, extra
 * payments, and unresolved paid observations block release or financial work. */
const safeMoney=`NOT EXISTS(SELECT 1 FROM checkout_attempts x WHERE x.inquiry_id=i.id AND NOT (x.state='paid' AND EXISTS(SELECT 1 FROM deposit_confirmations d WHERE d.payment_id=p.id AND d.approval_id=x.approval_id)) AND NOT(x.state='expired' AND x.verified_at IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM payments x WHERE x.inquiry_id=i.id AND x.state IN ('pending','unknown','succeeded') AND x.kind='deposit' AND x.id IS NOT p.id)
 AND NOT EXISTS(SELECT 1 FROM verified_checkout_events v WHERE v.inquiry_id=i.id AND (v.paid=1 OR v.status='complete') AND NOT EXISTS(SELECT 1 FROM deposit_confirmations d WHERE d.payment_id=p.id AND d.approval_id=v.approval_id))`;

export async function resolveChange(db:AtomicDatabase,id:string,actor:StaffActor,edit:Resolution,now:number):Promise<string> {
 if(!uuid.test(edit.operation)||!['cancel','retain','refund','transfer'].includes(edit.action)||!Number.isSafeInteger(edit.version))throw new RangeError('Review the resolution form.');
 await authorized(db,actor,now,edit.action);
 const key=`resolve:${edit.operation}`;const fingerprint=await hashToken(JSON.stringify({id,actor:actor.id,...edit}));
 const prior=async()=>{const row=await db.prepare('SELECT fingerprint,refund_id FROM change_operations WHERE id=?').bind(key).first<{fingerprint:string;refund_id:string|null}>();if(row&&row.fingerprint!==fingerprint)throw new RangeError('Operation already used for different resolution details.');return row;};
 const old=await prior();if(old)return old.refund_id??key;
 const access=await approvedAccess(db,id);const request=await db.prepare('SELECT * FROM change_requests WHERE id=? AND inquiry_id=?').bind(edit.request,id).first<ChangeReceipt>();
 if(!access||!request||request.original_approval_id!==access.approval.id||edit.approval!==access.approval.id||edit.version!==access.inquiry.version||!['requested','reviewing'].includes(request.state))throw new RangeError('Current approval or request changed. Review again.');
 const guide=await currentGuideCancellation(db,id,access.approval.id);
 const policy=changePolicy(request.kind,access.approval.start_at,request.received_at,Boolean(guide));
 if(policy==='personal-review')throw new RangeError('Post-start disputes require Tyson personal adjustment review; no automatic financial action is available.');
 const eligible=['refund-eligible','transfer-eligible','guide-choice'].includes(policy);
 if(edit.action==='refund'&&!['refund-eligible','guide-choice'].includes(policy)||edit.action==='transfer'&&!['transfer-eligible','guide-choice'].includes(policy)||edit.action==='retain'&&policy!=='guide-choice')throw new RangeError('This policy does not authorize the selected financial action.');
 if(edit.action==='transfer'&&(!Number.isSafeInteger(edit.start)||!Number.isSafeInteger(edit.end)||edit.start<=now||edit.end<=edit.start||edit.end-edit.start>24*3600000))throw new RangeError('Choose a future replacement interval of at most 24 hours.');
 const payment=await db.prepare(`SELECT p.id FROM payments p WHERE p.id=COALESCE((SELECT original_payment_id FROM credits WHERE current_approval_id=? AND (forfeited_at IS NULL OR ?<>'') AND state='available'),(SELECT payment_id FROM deposit_confirmations WHERE approval_id=?)) AND p.provider='stripe' AND p.environment='preview' AND p.state='succeeded' AND p.kind='deposit' AND p.amount_cents=7500 AND p.currency='USD'`).bind(access.approval.id,guide?.id??'',access.approval.id).first<{id:string}>();
 if(edit.action==='refund'&&!payment)throw new RangeError('No verified refundable $75 Stripe deposit exists. Manual phone collections cannot be refunded as a Stripe deposit.');
 if(edit.action==='cancel'&&eligible&&payment)throw new RangeError('Keep the refundable credit, transfer it, or request its full refund.');
 const credit=payment?`credit-${payment.id}`:null;const refund=edit.action==='refund'?`refund-${payment!.id}`:null;
 const replacement=edit.action==='transfer'?`${key}-approval`:null;
 const capacity=new Capacity(db);const costs=[{budgetId:'intake-requests',units:3},{budgetId:'intake-reads',units:500},{budgetId:'intake-writes',units:80},{budgetId:'intake-storage',units:40000},{budgetId:'intake-cpu',units:100}];
 try {await db.batch([
  ...capacity.reserveStatements(key,'existing-work',costs,now,now+DAY),
  // Audit is the transaction's CAS/auth/financial witness. NOT NULL aborts the
  // whole batch; the old protected allocation survives any failed replacement.
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   VALUES(CASE WHEN EXISTS(SELECT 1 FROM inquiries i JOIN approvals a ON a.inquiry_id=i.id JOIN change_requests c ON c.original_approval_id=a.id
    LEFT JOIN payments p ON p.id=? WHERE i.id=? AND i.version=? AND a.id=? AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id)
    AND c.id=? AND c.version=? AND c.state IN ('requested','reviewing') AND i.business_state IN ('confirmed','cancelled','awaiting-deposit')
    AND COALESCE((SELECT g.id FROM change_requests g WHERE g.inquiry_id=i.id AND g.original_approval_id=a.id AND g.kind='guide-cancel' AND g.eligibility_decision='guide-choice' AND g.received_at<a.start_at AND g.state NOT IN ('declined','withdrawn') ORDER BY g.received_at,g.id LIMIT 1),'')=?
    AND ${safeMoney}
    AND NOT EXISTS(SELECT 1 FROM credits x WHERE x.original_payment_id=p.id AND (x.current_approval_id IS NOT a.id OR x.state<>'available' OR x.forfeited_at IS NOT NULL AND ?=''))
    AND NOT EXISTS(SELECT 1 FROM refunds WHERE payment_id=p.id)
    AND EXISTS(SELECT 1 FROM administrators u JOIN sessions s ON s.administrator_id=u.id WHERE u.id=? AND u.enabled=1 AND u.role IN (${edit.action==='refund'?"'tyson','cooper'":"'tyson'"}) AND s.token_hash=? AND s.revoked_at IS NULL AND s.created_at<=? AND s.expires_at>? AND s.last_seen_at>? AND s.authenticated_at<=? ${edit.action==='refund'?'AND s.authenticated_at>?':''})) THEN ? ELSE NULL END,?,'administrator',?,'change.resolved',?,?,?)`)
   .bind(payment?.id??null,id,edit.version,edit.approval,request.id,request.version,guide?.id??'',guide?.id??'',actor.id,actor.tokenHash,now,now,now-IDLE_AGE,now,...(edit.action==='refund'?[now-RECENT_AGE]:[]),key,actor.id,id,key,JSON.stringify({fingerprint,policy,action:edit.action,request:request.id}),now),
  ...(credit?[db.prepare(`INSERT INTO credits(id,original_payment_id,source_inquiry_id,target_inquiry_id,operation_key,amount_cents,currency,state,current_approval_id,created_at,updated_at) VALUES(?,?,?,?,?,7500,'USD','available',?,?,?) ON CONFLICT(original_payment_id) DO NOTHING`).bind(credit,payment!.id,id,id,key,edit.approval,now,now)]:[]),
  ...(refund?[db.prepare(`INSERT INTO refunds(id,payment_id,operation_key,amount_cents,currency,state,requested_by,received_at) VALUES(?,?,?,7500,'USD','pending',?,?)`).bind(refund,payment!.id,refund,actor.id,now)]:[]),
  db.prepare("UPDATE calendar_allocations SET state='released',version=version+1 WHERE inquiry_id=? AND approval_id=? AND state='active' AND kind IN ('reservation','hold','buffer')").bind(id,edit.approval),
  ...(replacement?[
   db.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at) SELECT ?,inquiry_id,quote_id,revision+1,?,?,?,?,NULL,json_set(arrangements_json,'$.replacementOf',id,'$.originalMode',COALESCE(json_extract(arrangements_json,'$.originalMode'),mode)),'phone',? FROM approvals WHERE id=?`).bind(replacement,actor.id,key,edit.start,edit.end,now,edit.approval),
   db.prepare(`INSERT INTO calendar_allocations(id,resource,inquiry_id,approval_id,kind,state,start_at,end_at,operation_key,created_by,created_at) VALUES(?,'tyson',?,?,'reservation','active',?,?,?,?,?)`).bind(`${key}-slot`,id,replacement,edit.start,edit.end,key,actor.id,now),
  ]:[]),
  ...(credit?[db.prepare(`UPDATE credits SET current_approval_id=?,state=?,forfeited_at=?,updated_at=?,version=version+1 WHERE id=?`).bind(replacement??edit.approval,refund?'refund-pending':'available',!eligible?now:null,now,credit)]:[]),
  db.prepare(`INSERT INTO change_operations(id,inquiry_id,request_id,approval_id,replacement_id,actor_id,action,fingerprint,credit_id,refund_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(key,id,request.id,edit.approval,replacement,actor.id,edit.action,fingerprint,credit,refund,now),
  db.prepare("UPDATE change_requests SET state='approved',replacement_approval_id=?,decided_by=?,decided_at=?,version=version+1 WHERE id=?").bind(replacement,actor.id,now,request.id),
  db.prepare("UPDATE inquiries SET business_state=?,updated_at=?,version=version+1 WHERE id=?").bind(replacement?'confirmed':'cancelled',now,id),
  db.prepare("UPDATE private_access SET revoked_at=? WHERE inquiry_id=? AND scope='payment-only' AND revoked_at IS NULL").bind(now,id),
  new Outbox(db).enqueueStatement({id:`${key}-mail`,inquiryId:id,eventKey:key,recipientKey:`customer:${id}`,template:refund?'customer-refund-pending':replacement?'customer-change-approved':'customer-cancelled',payload:{approval:replacement??edit.approval,request:request.id,refund,credit}},now),
  ...costs.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
 ]);}catch(error){if(await prior())return refund??key;if(String(error).includes('calendar interval conflicts'))throw new RangeError('Replacement conflicts with the calendar. Existing reservation is still protected.',{cause:error});throw error;}
 return refund??key;
}

/** Verified refund results alone consume the reserved position. Failed and
 * unknown outcomes remain claimed for reconciliation; never free it to transfer. */
export function refundResultStatements(db:AtomicDatabase,id:string,result:RefundResult,now:number,event:string|null=null):PreparedQuery[] {
 const state=result.status==='succeeded'?'succeeded':['failed','canceled'].includes(result.status)?'failed':'pending';
 return [
  db.prepare(`UPDATE refunds SET provider_refund_id=COALESCE(provider_refund_id,?),state=CASE WHEN state='succeeded' OR state='failed' AND ?<>'succeeded' THEN state ELSE ? END,provider_event_id=COALESCE(?,provider_event_id),occurred_at=COALESCE(occurred_at,?),version=version+1 WHERE id=? AND (provider_refund_id IS NULL OR provider_refund_id=?) AND EXISTS(SELECT 1 FROM payments p JOIN credits c ON c.original_payment_id=p.id WHERE p.id=refunds.payment_id AND p.provider_payment_id=? AND c.state IN ('refund-pending','refunded'))`).bind(result.id,state,state,event,result.created,id,result.id,result.payment),
  db.prepare(`UPDATE credits SET state='refunded',updated_at=?,version=version+1 WHERE state='refund-pending' AND original_payment_id IN(SELECT payment_id FROM refunds WHERE id=? AND provider_refund_id=? AND state='succeeded')`).bind(now,id,result.id),
  refundNotification(db,id,now),
 ];
}
export function refundEventStatements(db:AtomicDatabase,event:string,now:number):PreparedQuery[] {
 // All fields here were validated by the authenticated inbox's scope trigger.
 return [db.prepare(`UPDATE refunds SET provider_refund_id=COALESCE(provider_refund_id,(SELECT json_extract(verified_json,'$.id') FROM stripe_event_details WHERE event_id=?)),
 state=CASE WHEN state='succeeded' THEN state WHEN (SELECT json_extract(verified_json,'$.status') FROM stripe_event_details WHERE event_id=?)='succeeded' THEN 'succeeded' WHEN (SELECT json_extract(verified_json,'$.status') FROM stripe_event_details WHERE event_id=?) IN ('failed','canceled') THEN 'failed' ELSE state END,
 provider_event_id=?,occurred_at=COALESCE(occurred_at,(SELECT json_extract(verified_json,'$.created') FROM stripe_event_details WHERE event_id=?)),version=version+1
 WHERE id IN(SELECT refund_id FROM stripe_event_details WHERE event_id=?) AND (provider_refund_id IS NULL OR provider_refund_id=(SELECT json_extract(verified_json,'$.id') FROM stripe_event_details WHERE event_id=?))`).bind(event,event,event,event,event,event,event),
 db.prepare(`UPDATE credits SET state='refunded',updated_at=?,version=version+1 WHERE state='refund-pending' AND original_payment_id IN(SELECT r.payment_id FROM refunds r JOIN stripe_event_details d ON d.refund_id=r.id WHERE d.event_id=? AND r.state='succeeded')`).bind(now,event),
 db.prepare(`UPDATE provider_events SET state='processed',processed_at=?,exception_code=NULL,next_attempt_at=NULL WHERE id=? AND EXISTS(SELECT 1 FROM stripe_event_details d JOIN refunds r ON r.id=d.refund_id WHERE d.event_id=provider_events.id AND r.provider_refund_id=json_extract(d.verified_json,'$.id'))`).bind(now,event),
 db.prepare(`INSERT INTO outbox(id,inquiry_id,event_key,recipient_key,template,payload_json,state,next_attempt_at,retry_until_at,created_at,updated_at) SELECT 'refunded-'||r.id,p.inquiry_id,r.id||':succeeded','customer:'||p.inquiry_id,'customer-refund-succeeded',json_object('refund',r.id,'amountCents',7500),'pending',?,?,?,? FROM refunds r JOIN payments p ON p.id=r.payment_id JOIN stripe_event_details d ON d.refund_id=r.id WHERE d.event_id=? AND r.state='succeeded' ON CONFLICT DO NOTHING`).bind(now,now+DAY,now,now,event)];
}
function refundNotification(db:AtomicDatabase,id:string,now:number):PreparedQuery {
 return db.prepare(`INSERT INTO outbox(id,inquiry_id,event_key,recipient_key,template,payload_json,state,next_attempt_at,retry_until_at,created_at,updated_at) SELECT 'refunded-'||r.id,p.inquiry_id,r.id||':succeeded','customer:'||p.inquiry_id,'customer-refund-succeeded',json_object('refund',r.id,'amountCents',7500),'pending',?,?,?,? FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=? AND r.state='succeeded' ON CONFLICT DO NOTHING`).bind(now,now+DAY,now,now,id);
}
export async function progressRefund(db:AtomicDatabase,stripe:Stripe,id:string,now:number):Promise<void> {
 const row=await db.prepare(`SELECT r.*,p.provider_payment_id,p.inquiry_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=?`).bind(id).first<{id:string;operation_key:string;state:string;provider_refund_id:string|null;provider_payment_id:string;inquiry_id:string}>();
 if(!row||row.state==='succeeded')return;
 if(row.provider_refund_id){try{const result=await stripe.refund(row.provider_refund_id,row.provider_payment_id,row.inquiry_id,id);await db.batch(refundResultStatements(db,id,result,now));}catch{/* Still reserved; next bounded pass or operator reconciliation. */}return;}
 const operations=new StripeOperations(db,stripe);await operations.createRefund(id,now);const op=await operations.get(row.operation_key);
 if(op?.state==='succeeded'&&op.result_json)await db.batch(refundResultStatements(db,id,JSON.parse(op.result_json) as RefundResult,now));
 else if(op?.state==='failed'||op?.state==='reconcile')await db.prepare("UPDATE refunds SET state=?,version=version+1 WHERE id=? AND state<>'succeeded'").bind(op.state==='failed'?'failed':'unknown',id).run();
}
/** One refund per pass, durable backlog. Combined cron free-plan fit is US-025. */
export async function recoverRefunds(db:AtomicDatabase,stripe:Stripe,now:number):Promise<void> {
 if(!stripe.config)return;
 const row=await db.prepare(`SELECT r.id FROM refunds r LEFT JOIN stripe_operations o ON o.operation_key=r.operation_key WHERE r.state IN ('pending','unknown') AND (o.operation_key IS NULL OR o.state='succeeded' OR o.next_attempt_at<=?) ORDER BY r.received_at,r.id LIMIT 1`).bind(now).first<{id:string}>();
 if(row)await progressRefund(db,stripe,row.id,now);
}
