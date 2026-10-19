import type { AtomicDatabase } from './storage/repositories.ts';
import type { ChangeRow } from './storage/records.ts';
import { approvedAccess } from './customer-access.ts';
import { chicagoInput } from './calendar-time.ts';
import { hashToken, StaffAuthError } from './staff-auth.ts';
import { Capacity, DAY, HOUR } from './storage/capacity.ts';

export type ChangePolicy = 'refund-eligible' | 'transfer-eligible' | 'deposit-forfeited' | 'new-deposit-required' | 'guide-choice' | 'personal-review';
export type ChangeReceipt = ChangeRow & { receipt_source: 'customer'|'staff-phone'|'guide'; recorded_at:number; recorded_by:string|null;
 actor_binding:string; request_fingerprint:string; mutation_nonce:string; scheduled_start_at:number; guide_request_id:string|null;
 customer_choice:'undecided'|'refund'|'transfer'; personal_adjustment:string|null; effective_policy?:ChangePolicy };
export type ChangeActor = { kind:'staff'; id:string } | { kind:'customer'; token:string };
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function changePolicy(kind:ChangeRow['kind'],start:number,received:number,guideBeforeStart=false):ChangePolicy {
 if(kind==='guide-cancel')return received<start?'guide-choice':'personal-review';
 if(guideBeforeStart)return 'guide-choice';
 if(received>=start)return 'personal-review';
 if(start-received>48*HOUR)return kind==='cancel'?'refund-eligible':'transfer-eligible';
 return kind==='cancel'?'deposit-forfeited':'new-deposit-required';
}
/** Explicit Chicago offset plus seconds preserves folds and exact 48h evidence. */
export function phoneReceipt(raw:string,now:number):number {
 const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}):(\d{2})(-0[56]:00)$/.exec(raw);
 if(!m || Number(m[2])>59)throw new RangeError('Enter phone receipt with seconds and Chicago offset, for example 2026-10-19T08:30:00-05:00.');
 const candidates=['-05:00','-06:00'].map(offset=>({offset,time:Date.parse(`${m[1]}:${m[2]}${offset}`)})).filter(c=>Number.isSafeInteger(c.time)&&c.time>=0&&c.time<=253402300799999&&chicagoInput(c.time)===m[1]);
 if(!candidates.length)throw new RangeError('That Chicago time does not exist or is outside the supported timestamp range. Review the date and daylight-saving transition.');
 const time=candidates.find(c=>c.offset===m[3])?.time;
 if(time===undefined)throw new RangeError('The selected UTC offset does not apply to that Chicago time.');
 if(time>now)throw new RangeError('Phone receipt cannot be in the future. Review Chicago time and offset.');
 return time;
}
async function staff(db:AtomicDatabase,id:string,tyson=false) {
 if(!await db.prepare(`SELECT id FROM administrators WHERE id=? AND enabled=1 AND role IN (${tyson?"'tyson'":"'tyson','cooper'"})`).bind(id).first())throw new StaffAuthError(403);
}
export async function changeHistory(db:AtomicDatabase,id:string):Promise<ChangeReceipt[]> {
 const rows=(await db.prepare('SELECT * FROM change_requests WHERE inquiry_id=? ORDER BY received_at DESC,id DESC LIMIT 25').bind(id).all<ChangeReceipt>()).results;
 const guide=await currentGuideCancellation(db,id);
 return rows.map(row=>({...row,effective_policy:row.kind!=='guide-cancel'&&row.original_approval_id===guide?.original_approval_id?'guide-choice':row.eligibility_decision as ChangePolicy}));
}
/** Shared review seam for later financial operations: a later genuine guide
 * cancellation overrides an earlier customer forfeiture, only on this approval. */
export async function currentGuideCancellation(db:AtomicDatabase,id:string,approval?:string) {
 return db.prepare(`SELECT c.id,c.original_approval_id FROM change_requests c JOIN approvals a ON a.id=c.original_approval_id WHERE c.inquiry_id=? AND c.original_approval_id=(SELECT id FROM approvals WHERE inquiry_id=? ORDER BY revision DESC LIMIT 1) ${approval?'AND a.id=?':''} AND c.kind='guide-cancel' AND c.eligibility_decision='guide-choice' AND c.received_at<a.start_at AND c.state NOT IN ('declined','withdrawn') ORDER BY c.received_at,c.id LIMIT 1`).bind(id,id,...(approval?[approval]:[])).first<{id:string;original_approval_id:string}>();
}
async function oldReceipt(db:AtomicDatabase,key:string,fingerprint:string) {
 const old=await db.prepare('SELECT * FROM change_requests WHERE operation_key=?').bind(key).first<ChangeReceipt>();
 if(old && old.request_fingerprint!==fingerprint)throw new RangeError('This operation was already used for different request details.');
 return old;
}
/** No allocation, business state, payment or mail changes. Every new receipt is
 * fenced to the current approval/version and an enabled actor/live full session
 * inside the atomic batch; replays return history without reapplying effects. */
export async function submitChange(db:AtomicDatabase,id:string,actor:ChangeActor,fields:Record<string,string>,now:number):Promise<ChangeReceipt> {
 const allowed=['csrf','operation','approval','version','kind','reason','proposed','choice',...(actor.kind==='staff'?['received']:[])];
 if(Object.keys(fields).some(k=>!allowed.includes(k)) || !uuid.test(fields.operation??'') || !['cancel','reschedule','guide-cancel'].includes(fields.kind??''))throw new RangeError('Review the change request form.');
 const kind=fields.kind as ChangeRow['kind'];const reason=(fields.reason??'').trim();const proposed=(fields.proposed??'').trim();const choice=fields.choice??'undecided';
 if(!reason || reason.length>2000 || proposed.length>2000 || !['undecided','refund','transfer'].includes(choice))throw new RangeError('A reason is required; reason and date preferences may each contain at most 2000 characters.');
 if(actor.kind==='customer' && kind==='guide-cancel')throw new StaffAuthError(403);
 if(actor.kind==='staff')await staff(db,actor.id,kind==='guide-cancel');
 const sessionHash=actor.kind==='customer'?await hashToken(actor.token):'';
 const session=actor.kind==='customer'?await db.prepare(`SELECT s.access_hash FROM customer_sessions s JOIN private_access p ON p.token_hash=s.access_hash JOIN customer_link_issuances l ON l.token_hash=p.token_hash JOIN approvals a ON a.id=l.approval_id WHERE s.token_hash=? AND p.inquiry_id=? AND p.scope='full-record' AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=p.inquiry_id) AND s.revoked_at IS NULL AND p.revoked_at IS NULL AND s.created_at<=? AND p.created_at<=? AND s.expires_at>? AND p.expires_at>? AND p.expires_at<=p.created_at+86400000`).bind(sessionHash,id,now,now,now,now).first<{access_hash:string}>():null;
 if(actor.kind==='customer'&&!session)throw new StaffAuthError(403);
 const binding=actor.kind==='staff'?actor.id:session!.access_hash;
 const key=`change:${fields.operation}`;
 const fingerprint=await hashToken(JSON.stringify({id,actor:binding,scope:actor.kind,approval:fields.approval,version:fields.version,kind,reason,proposed,choice,received:actor.kind==='staff'?fields.received:null}));
 const old=await oldReceipt(db,key,fingerprint);if(old)return old;
 const access=await approvedAccess(db,id);const guide=access?await currentGuideCancellation(db,id,access.approval.id):null;
 if(!access || access.approval.id!==fields.approval || String(access.inquiry.version)!==fields.version || access.inquiry.business_state==='expired-unpaid' || access.inquiry.business_state==='cancelled'&&(!guide||kind==='guide-cancel'))throw new RangeError('The approval or trip state changed. Review the current trip before submitting.');
 const received=actor.kind==='customer'?now:phoneReceipt(fields.received??'',now);
 const policy=changePolicy(kind,access.approval.start_at,received,Boolean(guide));
 if(policy!=='guide-choice' && choice!=='undecided')throw new RangeError('Refund/transfer choice is available for a recorded Tyson cancellation.');
 const nonce=crypto.randomUUID();const capacity=new Capacity(db);
 const costs=[{budgetId:'intake-requests',units:2},{budgetId:'intake-reads',units:200},{budgetId:'intake-writes',units:30},{budgetId:'intake-storage',units:20000+new TextEncoder().encode(reason+proposed).byteLength*3},{budgetId:'intake-cpu',units:50}];
 const authorization=actor.kind==='staff'?`EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN (${kind==='guide-cancel'?"'tyson'":"'tyson','cooper'"}))`:
 `EXISTS(SELECT 1 FROM customer_sessions s JOIN private_access p ON p.token_hash=s.access_hash JOIN customer_link_issuances l ON l.token_hash=p.token_hash WHERE s.token_hash=? AND p.inquiry_id=i.id AND p.scope='full-record' AND l.approval_id=a.id AND s.revoked_at IS NULL AND p.revoked_at IS NULL AND s.created_at<=? AND p.created_at<=? AND s.expires_at>? AND p.expires_at>? AND p.expires_at<=p.created_at+86400000)`;
 const actorValues=actor.kind==='staff'?[actor.id]:[sessionHash,now,now,now,now];
 try {await db.batch([
  ...capacity.reserveStatements(key,'existing-work',costs,now,now+DAY),
  db.prepare(`INSERT INTO change_requests(id,inquiry_id,original_approval_id,kind,reason,proposed_details_json,state,eligibility_decision,operation_key,received_at,
   receipt_source,recorded_at,recorded_by,actor_binding,request_fingerprint,mutation_nonce,scheduled_start_at,guide_request_id,customer_choice)
   VALUES(CASE WHEN EXISTS(SELECT 1 FROM inquiries i JOIN approvals a ON a.inquiry_id=i.id WHERE i.id=? AND i.version=? AND a.id=? AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id)
    AND i.business_state NOT IN ('requested','preparing-approval','expired-unpaid') AND (i.business_state<>'cancelled' OR (?<>'' AND ?<>'guide-cancel')) AND ${authorization}
    AND COALESCE((SELECT id FROM change_requests WHERE inquiry_id=i.id AND original_approval_id=a.id AND kind='guide-cancel' AND eligibility_decision='guide-choice' AND received_at<a.start_at AND state NOT IN ('declined','withdrawn') ORDER BY received_at,id LIMIT 1),'')=?) THEN ? ELSE NULL END,?,?,?,?,?,'requested',?,?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(operation_key) DO UPDATE SET id=CASE WHEN request_fingerprint=excluded.request_fingerprint THEN id ELSE NULL END`)
   .bind(id,access.inquiry.version,access.approval.id,guide?.id??'',kind,...actorValues,guide?.id??'',key,id,access.approval.id,kind,reason,JSON.stringify({preferences:proposed}),policy,key,received,
    actor.kind==='customer'?'customer':kind==='guide-cancel'?'guide':'staff-phone',now,actor.kind==='staff'?actor.id:null,binding,fingerprint,nonce,access.approval.start_at,guide?.id??null,choice),
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM change_requests WHERE operation_key=? AND mutation_nonce=?)`)
   .bind(crypto.randomUUID(),actor.kind==='staff'?actor.id:null,actor.kind==='staff'?'administrator':'customer',id,'change.received',key,JSON.stringify({approval:access.approval.id,policy,received,recorded:now,source:actor.kind,guide:guide?.id??null}),now,key,nonce),
  ...costs.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
 ]);}catch(error){const saved=await oldReceipt(db,key,fingerprint);if(saved)return saved;throw error;}
 const saved=await oldReceipt(db,key,fingerprint);if(!saved)throw new Error('Receipt could not be verified.');return saved;
}

export async function recordPersonalAdjustment(db:AtomicDatabase,id:string,actor:string,fields:Record<string,string>,now:number):Promise<void> {
 await staff(db,actor,true);
 const rationale=(fields.adjustment??'').trim();
 if(Object.keys(fields).some(k=>!['csrf','operation','request','approval','version','adjustment'].includes(k)) || !uuid.test(fields.operation??'') || !rationale || rationale.length>2000)throw new RangeError('Record the personal decision and adjustment rationale (1-2000 characters).');
 const key=`change-personal:${fields.operation}`;const fingerprint=await hashToken(JSON.stringify({id,actor,request:fields.request,version:fields.version,approval:fields.approval,rationale}));
 const recorded=async()=>{const prior=await db.prepare('SELECT detail_json FROM audit_entries WHERE operation_key=?').bind(key).first<{detail_json:string}>();if(prior&&JSON.parse(prior.detail_json).fingerprint!==fingerprint)throw new RangeError('Operation already used for another personal adjustment.');return Boolean(prior);};
 if(await recorded())return;
 const audit=crypto.randomUUID();const capacity=new Capacity(db);const costs=[{budgetId:'intake-requests',units:1},{budgetId:'intake-reads',units:100},{budgetId:'intake-writes',units:20},{budgetId:'intake-storage',units:12000},{budgetId:'intake-cpu',units:30}];
 try {await db.batch([
  ...capacity.reserveStatements(key,'existing-work',costs,now,now+DAY),
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   VALUES(CASE WHEN EXISTS(SELECT 1 FROM change_requests c JOIN inquiries i ON i.id=c.inquiry_id JOIN approvals a ON a.id=c.original_approval_id WHERE c.id=? AND i.id=? AND c.version=? AND a.id=? AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id) AND c.eligibility_decision='personal-review' AND c.state IN ('requested','reviewing') AND (c.kind='guide-cancel' OR NOT EXISTS(SELECT 1 FROM change_requests g WHERE g.inquiry_id=i.id AND g.original_approval_id=a.id AND g.kind='guide-cancel' AND g.eligibility_decision='guide-choice' AND g.received_at<a.start_at AND g.state NOT IN ('declined','withdrawn'))) AND EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role='tyson')) THEN ? ELSE NULL END,?,'administrator',?,'change.personal-adjustment',?,?,?)`)
   .bind(fields.request??'',id,Number(fields.version),fields.approval??'',actor,audit,actor,id,key,JSON.stringify({fingerprint,rationale,request:fields.request,approval:fields.approval}),now),
  db.prepare(`UPDATE change_requests SET state='reviewing',personal_adjustment=?,decided_by=?,decided_at=?,version=version+1 WHERE id=? AND EXISTS(SELECT 1 FROM audit_entries WHERE id=?)`).bind(rationale,actor,now,fields.request??'',audit),
  ...costs.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
 ]);}catch(error){if(await recorded())return;throw error;}
}
