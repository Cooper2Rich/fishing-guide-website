import type { AtomicDatabase } from './storage/repositories.ts';

/** One scheduler-minute grace, never arbitrary overdue catch-up. Each approval
 * has its own immutable business confirmation witness. UTC subtraction gives
 * 24 elapsed hours across Chicago DST changes. */
export async function scheduleReminder(db:AtomicDatabase,now:number):Promise<boolean>{
 await db.prepare(`UPDATE notification_schedule SET handled=1 WHERE approval_id IN(SELECT approval_id FROM notification_schedule
  WHERE handled=0 AND due_at<=?-60000 ORDER BY due_at,approval_id LIMIT 100)`).bind(now).run();
 const next=await db.prepare(`SELECT s.approval_id FROM notification_schedule s JOIN approvals a ON a.id=s.approval_id JOIN inquiries i ON i.id=a.inquiry_id
  WHERE s.handled=0 AND s.due_at<=? AND s.due_at>?-60000 AND s.confirmed_at<s.due_at
   AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id) AND i.business_state='confirmed'
   AND EXISTS(SELECT 1 FROM calendar_allocations c WHERE c.approval_id=a.id AND c.kind='reservation' AND c.state='active')
  ORDER BY s.due_at,s.approval_id LIMIT 1`).bind(now,now).first<{approval_id:string}>();if(!next)return false;
 await db.batch([
  db.prepare(`INSERT INTO outbox(id,inquiry_id,event_key,recipient_key,template,payload_json,state,next_attempt_at,retry_until_at,created_at,updated_at)
   SELECT 'reminder-'||a.id,a.inquiry_id,a.id||':reminder','customer:'||a.inquiry_id,'customer-trip-reminder',json_object('approval',a.id),'pending',?,s.due_at+60000,?,?
   FROM notification_schedule s JOIN approvals a ON a.id=s.approval_id JOIN inquiries i ON i.id=a.inquiry_id
   WHERE s.approval_id=? AND s.handled=0 AND s.confirmed_at<s.due_at AND s.due_at<=? AND s.due_at>?-60000
    AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id) AND i.business_state='confirmed'
    AND EXISTS(SELECT 1 FROM calendar_allocations c WHERE c.approval_id=a.id AND c.kind='reservation' AND c.state='active')
   ON CONFLICT(event_key,recipient_key) DO NOTHING`).bind(now,now,now,next.approval_id,now,now),
  db.prepare('UPDATE notification_schedule SET handled=1 WHERE approval_id=? AND handled=0').bind(next.approval_id),
 ]);
 return true;
}
/** Release ONE completed approval envelope per pass, preserving all open-hold
 * headroom and any still queued confirmation/expiry/refund work. No inferred
 * timeout release of an unknown provider outcome occurs here. */
export async function releaseMailEnvelope(db:AtomicDatabase):Promise<void>{
 const row=await db.prepare(`SELECT p.id FROM approval_preparations p JOIN budget_reservations r ON r.operation_key=p.id
  JOIN approvals a ON a.operation_key='approval:'||p.id JOIN inquiries i ON i.id=p.inquiry_id
  WHERE p.state='approved' AND r.state='reserved' AND r.budget_id IN ('intake-mail-day','intake-mail-month')
   AND (i.business_state<>'awaiting-deposit' OR a.revision<>(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id))
   AND NOT EXISTS(SELECT 1 FROM outbox o WHERE o.inquiry_id=i.id AND o.state IN ('pending','sending')
    AND (json_extract(o.payload_json,'$.approval')=a.id OR json_extract(o.payload_json,'$.refund') IN
      (SELECT f.id FROM refunds f JOIN deposit_confirmations d ON d.payment_id=f.payment_id WHERE d.approval_id=a.id)))
   AND NOT EXISTS(SELECT 1 FROM outbox o JOIN mail_recipes m ON m.outbox_id=o.id WHERE o.inquiry_id=i.id AND o.exception_code='reconcile-required'
    AND json_extract(o.payload_json,'$.approval')=a.id)
  ORDER BY p.created_at,p.id LIMIT 1`).first<{id:string}>();if(!row)return;
 await db.prepare(`UPDATE budget_reservations SET state='released',version=version+1 WHERE operation_key=? AND state='reserved'
  AND budget_id IN ('intake-mail-day','intake-mail-month')`).bind(row.id).run();
}
