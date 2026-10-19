import type { AtomicDatabase } from './storage/repositories.ts';
import { hashToken } from './staff-auth.ts';
import { chicagoTime } from './calendar-time.ts';
import { usdCents } from './prices.ts';

export type BalanceEdit={approval:string;operation:string;amount:number;method:string;collected:number};
export function balanceEdit(fields:Record<string,string>,now:number):BalanceEdit {
 if(Object.keys(fields).some(k=>!['csrf','approval','operation','amount','method','collected','offset'].includes(k))
  || !/^[a-f0-9-]{36}$/.test(fields.operation??'') || !fields.approval || fields.approval.length>100
  || !['cash','check','bank-transfer','other-direct'].includes(fields.method??'')) throw new RangeError('Enter an amount, direct collection method and actual collection time.');
 const amount=usdCents(fields.amount??''); const collected=chicagoTime(fields.collected??'',fields.offset);
 if(!Number.isSafeInteger(amount) || amount<1 || collected>now) throw new RangeError('Use a positive amount and a collection time that is not in the future.');
 return {approval:fields.approval,operation:fields.operation!,amount,method:fields.method!,collected};
}
/** Offline bookkeeping only. No Stripe dependency or stored-card action exists.
 * Current approval, enabled administrator and remaining amount are rechecked
 * inside the write batch, including competing partial collections. */
export async function recordBalance(db:AtomicDatabase,id:string,actor:string,edit:BalanceEdit,now:number):Promise<'saved'|'stale'|'conflict'> {
 const key=`balance:${edit.operation}`; const fingerprint=await hashToken(JSON.stringify({id,actor,...edit}));
 // Also validate internal callers; HTTP parsing is not an authorization boundary.
 if(!/^[a-f0-9-]{36}$/.test(edit.operation) || !Number.isSafeInteger(edit.amount) || edit.amount<1
  || !Number.isSafeInteger(edit.collected) || edit.collected<0 || edit.collected>now
  || !['cash','check','bank-transfer','other-direct'].includes(edit.method)) throw new RangeError('Invalid offline collection.');
 await db.batch([
  db.prepare(`INSERT INTO payments(id,inquiry_id,provider,environment,operation_key,kind,amount_cents,currency,state,occurred_at,received_at)
   SELECT ? ,i.id,'manual','preview',?,'balance',?,'USD','succeeded',?,? FROM inquiries i
   JOIN approvals a ON a.inquiry_id=i.id JOIN quotes q ON q.id=a.quote_id
   LEFT JOIN deposit_confirmations r ON r.approval_id=a.id AND r.inquiry_id=i.id
   WHERE i.id=? AND a.id=? AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id)
   AND i.business_state IN ('confirmed','completed','no-show') AND ?>=a.created_at
   AND (a.mode='phone' OR r.approval_id IS NOT NULL)
   AND q.balance_cents=q.total_cents-7500 AND ?<=(q.total_cents-CASE WHEN EXISTS(SELECT 1 FROM credits c WHERE c.current_approval_id=a.id AND c.state='available' AND c.forfeited_at IS NULL) OR r.approval_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credits c WHERE c.original_payment_id=r.payment_id) THEN 7500 ELSE 0 END)-COALESCE((SELECT SUM(p.amount_cents)
    FROM payments p JOIN offline_collections o ON o.payment_id=p.id WHERE p.inquiry_id=i.id AND p.kind='balance' AND p.state='succeeded'),0)
   AND EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper'))
   AND NOT EXISTS(SELECT 1 FROM payments WHERE operation_key=?)`)
   .bind(key,key,edit.amount,edit.collected,now,id,edit.approval,edit.collected,edit.amount,actor,key),
  db.prepare(`INSERT INTO offline_collections(payment_id,approval_id,actor_id,method,collected_at,recorded_at,fingerprint)
   SELECT id,?,?,?,?,?,? FROM payments WHERE id=? AND operation_key=? AND NOT EXISTS(SELECT 1 FROM offline_collections WHERE payment_id=?)`)
   .bind(edit.approval,actor,edit.method,edit.collected,now,fingerprint,key,key,key),
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   SELECT ?,?,'administrator',?,'balance.offline-recorded',?,json_object('payment',o.payment_id,'approval',o.approval_id,
    'amountCents',p.amount_cents,'method',o.method,'collectedAt',o.collected_at,'fingerprint',o.fingerprint),?
   FROM offline_collections o JOIN payments p ON p.id=o.payment_id WHERE o.payment_id=? AND o.fingerprint=?
   ON CONFLICT(operation_key) DO NOTHING`).bind(crypto.randomUUID(),actor,id,key,now,key,fingerprint),
 ]);
 const receipt=await db.prepare('SELECT fingerprint FROM offline_collections WHERE payment_id=?').bind(key).first<{fingerprint:string}>();
 return receipt?receipt.fingerprint===fingerprint?'saved':'conflict':'stale';
}
export type BalanceSummary={approval_id:string;mode:'online'|'phone';business_state:string;total_cents:number;balance_cents:number;deposit_paid:number;collected:number;transferred?:number;original_deadline?:number|null};
export async function balanceSummary(db:AtomicDatabase,id:string):Promise<BalanceSummary|null> {
 return db.prepare(`SELECT a.id approval_id,a.mode,i.business_state,q.total_cents,q.total_cents-CASE WHEN EXISTS(SELECT 1 FROM credits c WHERE c.current_approval_id=a.id AND c.state='available' AND c.forfeited_at IS NULL) OR EXISTS(SELECT 1 FROM deposit_confirmations d WHERE d.approval_id=a.id AND NOT EXISTS(SELECT 1 FROM credits c WHERE c.original_payment_id=d.payment_id)) THEN 7500 ELSE 0 END balance_cents,
   (EXISTS(SELECT 1 FROM credits c WHERE c.current_approval_id=a.id AND c.state='available' AND c.forfeited_at IS NULL) OR EXISTS(SELECT 1 FROM deposit_confirmations d WHERE d.approval_id=a.id AND NOT EXISTS(SELECT 1 FROM credits c WHERE c.original_payment_id=d.payment_id))) deposit_paid,
   EXISTS(SELECT 1 FROM credits c JOIN deposit_confirmations d ON d.payment_id=c.original_payment_id WHERE c.current_approval_id=a.id AND d.approval_id<>a.id) transferred,
   (SELECT original.booking_deadline_at FROM credits c JOIN deposit_confirmations d ON d.payment_id=c.original_payment_id JOIN approvals original ON original.id=d.approval_id WHERE c.current_approval_id=a.id) original_deadline,
   COALESCE((SELECT SUM(p.amount_cents) FROM payments p JOIN offline_collections o ON o.payment_id=p.id
     WHERE p.inquiry_id=i.id AND p.state='succeeded'),0) collected
   FROM approvals a JOIN inquiries i ON i.id=a.inquiry_id JOIN quotes q ON q.id=a.quote_id WHERE a.inquiry_id=? ORDER BY a.revision DESC LIMIT 1`).bind(id).first<BalanceSummary>();
}
