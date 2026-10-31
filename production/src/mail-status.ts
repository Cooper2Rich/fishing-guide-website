import { currentStaffSql, staffBindings } from './record-privacy.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import type { OutboxRow } from './storage/records.ts';
import type { RuntimeEnv } from './env.ts';
import type { StaffActor } from './staff-auth.ts';
import { escapeWorkspace as esc, recordPath } from './workspace-view.ts';
import { resendConfig } from './resend.ts';
import { digest } from './stripe.ts';

export async function mailStatus(db:AtomicDatabase,env:RuntimeEnv,csrf:string):Promise<string>{
 const circuit=await db.prepare('SELECT paused,failures,version FROM mail_circuit WHERE singleton=1').first<{paused:number;failures:number;version:number}>();
 const rows=(await db.prepare(`SELECT * FROM outbox ORDER BY updated_at DESC,id DESC LIMIT 25`).all<OutboxRow>()).results;
 const unmatched=await db.prepare("SELECT COUNT(*) count FROM (SELECT id FROM mail_delivery_events WHERE state='unmatched' LIMIT 100)").first<{count:number}>();
 return `<h2>Transactional email</h2><p>${resendConfig(env)?'Controlled Resend test inbox configured. Every preview message goes to a provider test inbox.':'Email delivery is disabled. No provider request is made.'} Real domain and controlled sandbox delivery proof remain launch checks.</p>
  <p>Mail circuit: <strong>${circuit?.paused?'paused for review':'available subject to fresh day/month capacity'}</strong>. Recent provider failures: ${circuit?.failures??0}. Unmatched signed delivery receipts (up to 100): ${unmatched?.count??0}.</p>
  <p>Pending means queued; sending means an attempt may be in progress; sent means provider accepted, not delivered. Delivered means the recipient server accepted the message. Bounced and failed need review. Suppressed means the notification became obsolete before dispatch.</p>
  <ul>${rows.map(row=>`<li><strong>${esc(row.template)}: ${esc(row.state)}</strong>${row.inquiry_id?` - <a href="${recordPath(row.inquiry_id)}">Review trip</a>`:''}<br>Attempts: ${row.attempts}. ${row.exception_code?`Exception: ${esc(row.exception_code)}.`:''}</li>`).join('')||'<li>No mail has been queued.</li>'}</ul>
  <p>Recovery: check the Resend dashboard and the trip record first. For pending provider/rate/capacity failures, refresh trusted day/month usage and correct configuration; finite retries continue. For bounced mail, contact the customer by phone. For reconcile-required, identity mismatch or unmatched receipt, compare the original provider request and receipt before recording a resolution; never create a replacement send key to retry an uncertain message. Reissue an expired/revoked full-record link from the approved trip record. Mail failures do not undo verified payment, cancellation or protected capacity.</p>
  <form method="post" action="/guide/status"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="operation" value="${crypto.randomUUID()}"><input type="hidden" name="version" value="${circuit?.version??0}"><button class="button button-secondary" name="action" value="resume-mail">Resume mail circuit after provider and usage review</button></form>
  <p>Resuming requires fresh capacity in both mail windows. It does not resend failed or uncertain messages. Public launch, live sending and real customer delivery remain disabled.</p>`;
}
export async function resumeMail(db:AtomicDatabase,actor:StaffActor,fields:Record<string,string>,now:number):Promise<void>{
 if(fields.action!=='resume-mail'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(fields.operation??'')
  ||!/^\d{1,12}$/.test(fields.version??'')||Object.keys(fields).some(k=>!['csrf','operation','action','version'].includes(k)))throw new RangeError('Use the mail review form.');
 const key=`mail-review:${fields.operation}`;const fingerprint=await digest(JSON.stringify({actor:actor.id,version:fields.version,action:fields.action}));
 const prior=async()=>{const r=await db.prepare('SELECT actor_id,action,detail_json FROM audit_entries WHERE operation_key=?').bind(key).first<{actor_id:string;action:string;detail_json:string}>();
  if(r&&(r.actor_id!==actor.id||r.action!=='mail.circuit-reviewed'||r.detail_json!==JSON.stringify({fingerprint})))throw new RangeError('Review operation changed.');return Boolean(r);};
 if(await prior())return;
 const nonce=crypto.randomUUID();const version=Number(fields.version);
 try{await db.batch([
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
   VALUES(CASE WHEN ${currentStaffSql}
    AND EXISTS(SELECT 1 FROM mail_circuit WHERE singleton=1 AND version=?)
    AND (SELECT COUNT(*) FROM usage_budgets WHERE id IN ('intake-mail-day','intake-mail-month') AND state='fresh'
     AND measured_at<=? AND measured_at>=?-300000 AND fresh_until_at>=? AND window_start_at<=? AND window_end_at>?
     AND used+reserved<MIN(limit_units,CASE WHEN window_end_at-window_start_at<=86400000 THEN 100 ELSE 3000 END))=2
    THEN ? ELSE NULL END,?,'administrator','mail.circuit-reviewed',?,?,?) ON CONFLICT(operation_key) DO NOTHING`)
   .bind(...staffBindings(actor,now),version,now,now,now,now,now,nonce,actor.id,key,JSON.stringify({fingerprint}),now),
  db.prepare(`UPDATE mail_circuit SET paused=0,failures=0,version=version+1 WHERE singleton=1 AND version=?
   AND EXISTS(SELECT 1 FROM audit_entries WHERE operation_key=? AND id=?)`).bind(version,key,nonce),
 ]);}catch(error){if(!await prior())throw error;}
}
