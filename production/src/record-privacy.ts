import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';
import type { InquiryRow } from './storage/records.ts';
import type { StaffActor } from './staff-auth.ts';
import { hashToken, IDLE_AGE, RECENT_AGE, StaffAuthError } from './staff-auth.ts';
import { Capacity, DAY } from './storage/capacity.ts';

export const currentStaffSql = `EXISTS(SELECT 1 FROM administrators a JOIN sessions s ON s.administrator_id=a.id WHERE a.id=? AND a.enabled=1 AND a.role IN ('tyson','cooper')
 AND s.token_hash=? AND s.revoked_at IS NULL AND s.created_at<=? AND s.authenticated_at<=? AND s.expires_at>? AND s.last_seen_at>?)`;
export const staffBindings = (actor:StaffActor, now:number) => [actor.id,actor.tokenHash,now,now,now,now-IDLE_AGE] as const;
export async function privacyAuthorization(db:AtomicDatabase,actor:StaffActor,now:number,recent=false) {
 const row=await db.prepare(`SELECT 1 WHERE ${currentStaffSql}${recent?' AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND authenticated_at>?)':''}`)
  .bind(...staffBindings(actor,now),...(recent?[actor.tokenHash,now-RECENT_AGE]:[])).first();
 if(!row)throw new StaffAuthError(recent?428:403);
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export type DeleteEdit={operation:string;version:number};
export function deleteEdit(fields:Record<string,string>):DeleteEdit {
 if(Object.keys(fields).some(k=>!['csrf','operation','version','stage','confirm'].includes(k))||!uuid.test(fields.operation??'')||!['review','confirm'].includes(fields.stage??'')||!/^[1-9]\d{0,9}$/.test(fields.version??''))throw new RangeError('Review the deletion form.');
 return {operation:fields.operation!,version:Number(fields.version)};
}
export async function deletionBlock(db:AtomicDatabase,id:string,now:number):Promise<string|null> {
 const row=await db.prepare(`SELECT i.*, EXISTS(SELECT 1 FROM financial_deletion_blocks f WHERE f.id=i.id) financial,
 EXISTS(SELECT 1 FROM approvals a WHERE a.inquiry_id=i.id AND a.end_at>? AND i.business_state IN ('completed','no-show')) future,
 EXISTS(SELECT 1 FROM calendar_allocations c WHERE c.inquiry_id=i.id AND c.state='active' AND (c.kind IN ('hold','provisional') OR c.end_at>? OR i.business_state NOT IN ('completed','no-show'))) allocation
 FROM inquiries i WHERE i.id=?`).bind(now,now,id).first<InquiryRow&{financial:number;future:number;allocation:number}>();
 if(!row)return 'Record unavailable; it may already have been deleted.';
 return row.financial||row.future||row.allocation||['preparing-approval','awaiting-deposit','confirmed'].includes(row.business_state)
  ?'Deletion is blocked by an active trip, hold, refund, credit transfer, retained refundable credit or unreconciled financial outcome. Archive remains available.':null;
}
const fingerprint=(id:string,actor:string,edit:DeleteEdit)=>hashToken(JSON.stringify({id,actor,...edit}));
const costs=(rows:number)=>[{budgetId:'intake-requests',units:2},{budgetId:'intake-reads',units:1000+rows*10},{budgetId:'intake-writes',units:50+rows*12},{budgetId:'intake-storage',units:5000},{budgetId:'intake-cpu',units:100}];
export async function reviewDeletion(db:AtomicDatabase,id:string,actor:StaffActor,edit:DeleteEdit,now:number) {
 await privacyAuthorization(db,actor,now,true);
 const blocked=await deletionBlock(db,id,now);if(blocked)throw new RangeError(blocked);
 await deletionWorkload(db,id);
 const key=`delete:${edit.operation}`;const fp=await fingerprint(id,actor.id,edit);
 const capacity=new Capacity(db);const plan=costs(1);
 await db.batch([...capacity.reserveStatements(`review:${edit.operation}`,'existing-work',plan,now,now+DAY),db.prepare(`INSERT INTO deletion_reviews(operation_key,inquiry_id,actor_id,version,fingerprint,created_at)
 SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM inquiries WHERE id=? AND version=?) AND ${currentStaffSql}
 AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND authenticated_at>?) ON CONFLICT(operation_key) DO NOTHING`)
 .bind(key,id,actor.id,edit.version,fp,now,id,edit.version,...staffBindings(actor,now),actor.tokenHash,now-RECENT_AGE),...plan.map(c=>capacity.finishStatement(`review:${edit.operation}`,c.budgetId,'settled'))]);
 const review=await db.prepare('SELECT * FROM deletion_reviews WHERE operation_key=?').bind(key).first<{fingerprint:string;created_at:number}>();
 if(!review||review.fingerprint!==fp||review.created_at+RECENT_AGE<=now)throw new RangeError('Record or operation changed. Reload and review again.');
}
export type DeletionMarker={id:string;deleted_record_id:string;record_kind:'inquiry';actor_id:string;operation_key:string;created_at:number;fingerprint:string;reviewed_version:number;submission_key:string};
async function deletionWorkload(db:AtomicDatabase,id:string){const row=await db.prepare('SELECT row_count FROM deletion_workload WHERE id=?').bind(id).first<{row_count:number}>();if(!row||row.row_count>1000)throw new RangeError('This record exceeds the 1,000 linked-row interactive deletion envelope. No history was removed. Use isolated private recovery review for this larger record.');return row.row_count;}
async function marker(db:AtomicDatabase,key:string){return db.prepare('SELECT * FROM deletion_markers WHERE operation_key=?').bind(key).first<DeletionMarker>();}
export async function deleteReviewedRecord(db:AtomicDatabase,id:string,actor:StaffActor,edit:DeleteEdit,now:number):Promise<void> {
 await privacyAuthorization(db,actor,now,true);
 const key=`delete:${edit.operation}`;const fp=await fingerprint(id,actor.id,edit);
 const prior=await marker(db,key);
 const same=(row:DeletionMarker)=>row.deleted_record_id===id&&row.actor_id===actor.id&&row.fingerprint===fp&&row.reviewed_version===edit.version;
 if(prior){if(!same(prior)||await db.prepare('SELECT id FROM inquiries WHERE id=?').bind(id).first())throw new RangeError('Deletion receipt conflicts with this record or restored state. Review again.');return;}
 const blocked=await deletionBlock(db,id,now);if(blocked)throw new RangeError(blocked);
 const rows=await deletionWorkload(db,id);const capacity=new Capacity(db);const plan=costs(rows);
 try{await db.batch([
  ...capacity.reserveStatements(key,'existing-work',plan,now,now+DAY),
  db.prepare(`INSERT INTO deletion_markers(id,deleted_record_id,record_kind,actor_id,operation_key,created_at,fingerprint,reviewed_version,submission_key)
   SELECT CASE WHEN i.version=? AND ${currentStaffSql} AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND authenticated_at>?)
   AND EXISTS(SELECT 1 FROM deletion_reviews r WHERE r.operation_key=? AND r.inquiry_id=i.id AND r.actor_id=? AND r.version=i.version AND r.fingerprint=? AND r.created_at>? AND r.created_at<=?)
   THEN ? ELSE NULL END,i.id,'inquiry',?,?,?, ?,?,i.intent_key FROM inquiries i WHERE i.id=?`)
   .bind(edit.version,...staffBindings(actor,now),actor.tokenHash,now-RECENT_AGE,key,actor.id,fp,now-RECENT_AGE,now,crypto.randomUUID(),actor.id,key,now,fp,edit.version,id),
  db.prepare(`INSERT INTO deletion_permits(inquiry_id,version,checked_at) SELECT CASE WHEN (SELECT row_count FROM deletion_workload WHERE id=deleted_record_id)<=? THEN deleted_record_id ELSE NULL END,reviewed_version,created_at FROM deletion_markers WHERE operation_key=? AND fingerprint=?`).bind(rows,key,fp),
  db.prepare('DELETE FROM inquiries WHERE id=?').bind(id),
  db.prepare('DELETE FROM deletion_permits WHERE inquiry_id=?').bind(id),
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at) VALUES(?,?,'administrator','record.deleted',?,'{}',?)`).bind(crypto.randomUUID(),actor.id,key,now),
  ...plan.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
 ]);}catch(error){const winner=await marker(db,key);if(winner&&same(winner)&&!await db.prepare('SELECT id FROM inquiries WHERE id=?').bind(id).first())return;
  throw new RangeError('Deletion was not committed. Record, authentication, capacity or financial state changed; reload and review. All linked records remain intact.',{cause:error});}
 const committed=await marker(db,key);if(!committed||!same(committed))throw new RangeError('Deletion receipt could not be verified.');
}

/** US-024 restore integration. No HTTP route calls this. The recovery controller
 * must verify the marker against the later committed private marker ledger,
 * keep the isolated target paused, then reconcile authoritative later facts.
 * Old snapshots may show a trip still active; reconciliation must bring them
 * forward. We never reinterpret a live unresolved refund as completed. */
export async function replayDeletion(db:AtomicDatabase,committed:DeletionMarker,recovery:{isolatedAndPaused:boolean;verifyCommitted:(marker:DeletionMarker)=>Promise<boolean>;reconcile:(db:AtomicDatabase,marker:DeletionMarker)=>Promise<void>},now:number) {
 if(!recovery.isolatedAndPaused||committed.record_kind!=='inquiry'||!uuid.test(committed.id)||!/^delete:[a-f0-9-]{36}$/.test(committed.operation_key)||!/^[a-f0-9]{64}$/.test(committed.fingerprint)
 ||!Number.isSafeInteger(committed.reviewed_version)||committed.reviewed_version<1||!Number.isSafeInteger(committed.created_at)||committed.created_at<0||committed.created_at>now
 ||![committed.deleted_record_id,committed.actor_id,committed.submission_key].every(v=>typeof v==='string'&&v.length>0&&v.length<=128)||!await recovery.verifyCommitted(committed))throw new RangeError('Trusted committed deletion provenance and paused isolated recovery are required.');
 await recovery.reconcile(db,committed);
 const row=await db.prepare('SELECT * FROM inquiries WHERE id=?').bind(committed.deleted_record_id).first<InquiryRow>();
 const old=await marker(db,committed.operation_key);if(old&&Object.keys(old).some(key=>old[key as keyof DeletionMarker]!==committed[key as keyof DeletionMarker]))throw new RangeError('Recovery deletion marker conflict.');
 if(row){if(row.updated_at>committed.created_at)throw new RangeError('Reconcile later record changes before replay.');const blocked=await deletionBlock(db,row.id,now);if(blocked)throw new RangeError(blocked);await deletionWorkload(db,row.id);}
 const statements:PreparedQuery[]=[];
 if(!old)statements.push(db.prepare(`INSERT INTO deletion_markers(id,deleted_record_id,record_kind,actor_id,operation_key,created_at,fingerprint,reviewed_version,submission_key) VALUES(?,?,?,?,?,?,?,?,?)`).bind(committed.id,committed.deleted_record_id,committed.record_kind,committed.actor_id,committed.operation_key,committed.created_at,committed.fingerprint,committed.reviewed_version,committed.submission_key));
 if(row)statements.push(db.prepare('INSERT INTO deletion_permits(inquiry_id,version,checked_at) VALUES(?,?,?)').bind(row.id,row.version,now),db.prepare('DELETE FROM inquiries WHERE id=?').bind(row.id),db.prepare('DELETE FROM deletion_permits WHERE inquiry_id=?').bind(row.id));
 if(statements.length)await db.batch(statements);
}
