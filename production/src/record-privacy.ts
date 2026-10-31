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

 const key=`delete:${edit.operation}`;const fp=await fingerprint(id,actor.id,edit);
 const capacity=new Capacity(db);const plan=costs(1);
 await db.batch([...capacity.reserveStatements(`review:${edit.operation}`,'existing-work',plan,now,now+DAY),db.prepare(`INSERT INTO deletion_reviews(operation_key,inquiry_id,actor_id,version,fingerprint,created_at)
 SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM inquiries WHERE id=? AND version=?) AND ${currentStaffSql}
 AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND authenticated_at>?) ON CONFLICT(operation_key) DO NOTHING`)
 .bind(key,id,actor.id,edit.version,fp,now,id,edit.version,...staffBindings(actor,now),actor.tokenHash,now-RECENT_AGE),...plan.map(c=>capacity.finishStatement(`review:${edit.operation}`,c.budgetId,'settled'))]);
 const review=await db.prepare('SELECT * FROM deletion_reviews WHERE operation_key=?').bind(key).first<{fingerprint:string;created_at:number}>();
 if(!review||review.fingerprint!==fp||review.created_at+RECENT_AGE<=now)throw new RangeError('Record or operation changed. Reload and review again.');
}
export type DeletionMarker={id:string;deleted_record_id:string;record_kind:'inquiry';actor_id:string;operation_key:string;created_at:number;fingerprint:string;reviewed_version:number;submission_key:string;recovery_state_json:string};
export type DeletionJob={inquiry_id:string;operation_key:string;stage:number;passes:number;created_at:number;updated_at:number};
export async function deletionJob(db:AtomicDatabase,id:string){return db.prepare('SELECT * FROM deletion_jobs WHERE inquiry_id=?').bind(id).first<DeletionJob>();}
async function marker(db:AtomicDatabase,key:string){return db.prepare('SELECT * FROM deletion_markers WHERE operation_key=?').bind(key).first<DeletionMarker>();}
// Each pass visits at most four dependency stages, 100 rows per stage. Leaf
// deletion handles immutable self references without editing original history.
const stages:[string,string,string][]=[
 ['mail_dispatches','rowid','outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=?)'],
 ['mail_delivery_events','rowid','outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=?) OR message_id IN(SELECT provider_message_id FROM outbox WHERE inquiry_id=?)'],
 ['mail_recipes','rowid','outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=?)'],
 ['outbox','rowid','inquiry_id=?'],['notification_schedule','rowid','inquiry_id=?'],
 ['change_operations','rowid','inquiry_id=?'],
 ['stripe_operations','rowid',"target_id IN(SELECT id FROM checkout_attempts WHERE inquiry_id=?) OR target_id IN(SELECT id FROM payments WHERE inquiry_id=?) OR target_id IN(SELECT json_extract(draft_json,'$.attempt') FROM approval_preparations WHERE inquiry_id=?)"],
 ['deposit_confirmations','rowid','inquiry_id=?'],
 ['offline_collections','rowid','payment_id IN(SELECT id FROM payments WHERE inquiry_id=?)'],
 ['stripe_event_details','rowid',"checkout_id IN(SELECT id FROM checkout_attempts WHERE inquiry_id=?) OR refund_id IN(SELECT r.id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.inquiry_id=?) OR json_extract(verified_json,'$.booking')=?"],
 ['change_requests','rowid','inquiry_id=? AND NOT EXISTS(SELECT 1 FROM change_requests child WHERE child.guide_request_id=change_requests.id)'],
 ['credits','rowid','(source_inquiry_id=? OR target_inquiry_id=?) AND NOT EXISTS(SELECT 1 FROM credits child WHERE child.previous_credit_id=credits.id)'],
 ['refunds','rowid','payment_id IN(SELECT id FROM payments WHERE inquiry_id=?)'],
 ['payments','rowid','inquiry_id=?'],['checkout_attempts','rowid','inquiry_id=?'],
 ['checkout_lifecycles','rowid','inquiry_id=?'],['calendar_allocations','rowid','inquiry_id=?'],
 ['approval_preparations','rowid','inquiry_id=?'],
 ['customer_sessions','rowid','access_hash IN(SELECT token_hash FROM private_access WHERE inquiry_id=?)'],
 ['customer_link_issuances','rowid','token_hash IN(SELECT token_hash FROM private_access WHERE inquiry_id=?)'],
 ['private_access','rowid','inquiry_id=?'],['approvals','rowid','inquiry_id=?'],
 ['quotes','rowid','inquiry_id=? AND NOT EXISTS(SELECT 1 FROM quotes child WHERE child.original_quote_id=quotes.id)'],
 ['audit_entries','rowid','inquiry_id=?'],
 ['submission_receipts','rowid','reference IN(SELECT reference FROM inquiries WHERE id=?)'],
 ['deletion_reviews','rowid','inquiry_id=?'],
 ['inquiries','rowid','source_recommendation_id=?'],
 // Empty terminal stages keep the database finalization guard explicit.
 ['audit_entries','rowid','inquiry_id=?'],['quotes','rowid','inquiry_id=?'],['outbox','rowid','inquiry_id=?'],
];
function stageQueries(db:AtomicDatabase,id:string,start:number):PreparedQuery[]{
 const result:PreparedQuery[]=[];
 for(let stage=start;stage<Math.min(stages.length,start+4);stage++){
  const [table,column,where]=stages[stage]!;const ids=Array.from({length:(where.match(/\?/g)??[]).length},()=>id);
  const guard='EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=? AND stage=?)';
  result.push(db.prepare(table==='inquiries'?
   `UPDATE inquiries SET source_recommendation_id=NULL WHERE rowid IN(SELECT rowid FROM inquiries WHERE (${where}) AND ${guard} LIMIT 100)`:
   `DELETE FROM ${table} WHERE ${column} IN(SELECT ${column} FROM ${table} WHERE (${where}) AND ${guard} LIMIT 100)`).bind(...ids,id,stage));
  // Do not advance merely because a cyclic/cross-record reference prevents
  // a leaf from being removed. Foreign keys roll the whole pass back.
  const remaining=table==='inquiries'?'source_recommendation_id=?':where.replace(/ AND NOT EXISTS\(SELECT 1 FROM (?:quotes|credits|change_requests) child.*$/,'');
  result.push(db.prepare(`UPDATE deletion_jobs SET stage=stage+1 WHERE inquiry_id=? AND stage=? AND NOT EXISTS(SELECT 1 FROM ${table} WHERE ${remaining})`).bind(id,stage,...Array.from({length:(remaining.match(/\?/g)??[]).length},()=>id)));
 }
 return result;
}
async function drain(db:AtomicDatabase,id:string,job:DeletionJob,now:number,auth?:{actor:StaffActor;edit:DeleteEdit;fp:string}){
 const statements:PreparedQuery[]=[];const capacity=new Capacity(db);const plan=costs(400);const key=`drain:${crypto.randomUUID()}`;
 if(auth)statements.push(...capacity.reserveStatements(key,'existing-work',plan,now,now+DAY));
 // NULL is a hard transaction failure, so a late session revocation or losing
 // continuation CAS cannot allow any following cleanup statement to execute.
 const check=auth?` AND ${currentStaffSql} AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND authenticated_at>?) AND EXISTS(SELECT 1 FROM deletion_markers WHERE operation_key=? AND actor_id=? AND fingerprint=? AND reviewed_version=?)`:'';
 statements.push(db.prepare(`INSERT INTO deletion_permits(inquiry_id,version,checked_at) SELECT CASE WHEN j.passes=?${check} THEN i.id ELSE NULL END,i.version,? FROM inquiries i JOIN deletion_jobs j ON j.inquiry_id=i.id WHERE i.id=? AND j.operation_key=?`)
 .bind(job.passes,...(auth?[...staffBindings(auth.actor,now),auth.actor.tokenHash,now-RECENT_AGE,job.operation_key,auth.actor.id,auth.fp,auth.edit.version]:[]),now,id,job.operation_key),
 db.prepare('UPDATE deletion_jobs SET passes=passes+1,updated_at=? WHERE inquiry_id=? AND passes=?').bind(now,id,job.passes),
 ...stageQueries(db,id,job.stage),
 db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at) SELECT ?,m.actor_id,'administrator','record.deleted',?,'{}',? FROM deletion_jobs j JOIN deletion_markers m ON m.operation_key=j.operation_key WHERE j.inquiry_id=? AND j.stage=? ON CONFLICT(operation_key) DO NOTHING`).bind(crypto.randomUUID(),job.operation_key,now,id,stages.length),
 db.prepare('DELETE FROM inquiries WHERE id=? AND EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=? AND stage=?)').bind(id,id,stages.length),
 db.prepare('DELETE FROM deletion_permits WHERE inquiry_id=?').bind(id));
 if(auth)statements.push(...plan.map(c=>capacity.finishStatement(key,c.budgetId,'settled')));
 await db.batch(statements);
 return !await deletionJob(db,id);
}
export async function deleteReviewedRecord(db:AtomicDatabase,id:string,actor:StaffActor,edit:DeleteEdit,now:number):Promise<boolean> {
 await privacyAuthorization(db,actor,now,true);
 const key=`delete:${edit.operation}`;const fp=await fingerprint(id,actor.id,edit);
 let prior=await marker(db,key);
 const same=(row:DeletionMarker)=>row.deleted_record_id===id&&row.actor_id===actor.id&&row.fingerprint===fp&&row.reviewed_version===edit.version;
 if(prior&&!same(prior))throw new RangeError('Deletion receipt conflicts with this record or actor.');
 let job=await deletionJob(db,id);
 if(prior&&!job){if(await db.prepare('SELECT id FROM inquiries WHERE id=?').bind(id).first())throw new RangeError('Restored record requires trusted recovery replay.');return true;}
 if(!prior){
  const blocked=await deletionBlock(db,id,now);if(blocked)throw new RangeError(blocked);
  const capacity=new Capacity(db);const plan=costs(1);
  try{await db.batch([
   ...capacity.reserveStatements(key,'existing-work',plan,now,now+DAY),
   db.prepare(`INSERT INTO deletion_markers(id,deleted_record_id,record_kind,actor_id,operation_key,created_at,fingerprint,reviewed_version,submission_key,recovery_state_json)
   SELECT CASE WHEN i.version=? AND ${currentStaffSql} AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND authenticated_at>?)
   AND EXISTS(SELECT 1 FROM deletion_reviews r WHERE r.operation_key=? AND r.inquiry_id=i.id AND r.actor_id=? AND r.version=i.version AND r.fingerprint=? AND r.created_at>? AND r.created_at<=?) THEN ? ELSE NULL END,i.id,'inquiry',?,?,?,?,?,i.intent_key,json_object('businessState',i.business_state,'version',i.version,'updatedAt',i.updated_at,'allocations',json((SELECT json_group_array(json_object('id',id,'state',state)) FROM (SELECT id,state FROM calendar_allocations WHERE inquiry_id=i.id LIMIT 201)))) FROM inquiries i WHERE i.id=?`)
   .bind(edit.version,...staffBindings(actor,now),actor.tokenHash,now-RECENT_AGE,key,actor.id,fp,now-RECENT_AGE,now,crypto.randomUUID(),actor.id,key,now,fp,edit.version,id),
   db.prepare('INSERT INTO deletion_jobs(inquiry_id,operation_key,created_at,updated_at) VALUES(?,?,?,?)').bind(id,key,now,now),
   ...plan.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
  ]);}catch(error){throw new RangeError('Deletion was not admitted. Record version, financial state, authentication or capacity changed. Reload the current record and review again; no personal rows were removed.',{cause:error});}
  prior=await marker(db,key);job=await deletionJob(db,id);
 }
 if(!prior||!same(prior)||!job||job.operation_key!==key)throw new RangeError('Deletion job changed. Reload its original review.');
 return drain(db,id,job,now,{actor,edit,fp});
}
/** Only the isolated restore controller supplies verified later provenance and
 * reconciliation. There is no HTTP force or financial-uncertainty bypass. */
export async function replayDeletion(db:AtomicDatabase,committed:DeletionMarker,recovery:{isolatedAndPaused:boolean;verifyCommitted:(marker:DeletionMarker)=>Promise<boolean>;reconcile:(db:AtomicDatabase,marker:DeletionMarker)=>Promise<void>},now:number){
 if(!recovery.isolatedAndPaused||committed.record_kind!=='inquiry'||!uuid.test(committed.id)||!/^delete:[a-f0-9-]{36}$/.test(committed.operation_key)||!/^[a-f0-9]{64}$/.test(committed.fingerprint)||!Number.isSafeInteger(committed.reviewed_version)||committed.reviewed_version<1||!Number.isSafeInteger(committed.created_at)||committed.created_at<0||committed.created_at>now||![committed.deleted_record_id,committed.actor_id,committed.submission_key].every(v=>typeof v==='string'&&v.length>0&&v.length<=128)||!await recovery.verifyCommitted(committed))throw new RangeError('Trusted committed deletion provenance and paused isolated recovery are required.');
 const id=committed.deleted_record_id;let old=await marker(db,committed.operation_key);
 if(old&&Object.keys(old).some(k=>old![k as keyof DeletionMarker]!==committed[k as keyof DeletionMarker]))throw new RangeError('Recovery deletion marker conflict.');
 let job=await deletionJob(db,id);
 if(!job){await recovery.reconcile(db,committed);const row=await db.prepare('SELECT * FROM inquiries WHERE id=?').bind(id).first<InquiryRow>();
  if(row&&(row.updated_at>committed.created_at||row.intent_key!==committed.submission_key))throw new RangeError('Reconcile later record changes before replay.');
  if(row){const blocked=await deletionBlock(db,id,now);if(blocked)throw new RangeError(blocked);}
  const q:PreparedQuery[]=[];
  if(!old)q.push(db.prepare('INSERT INTO deletion_markers(id,deleted_record_id,record_kind,actor_id,operation_key,created_at,fingerprint,reviewed_version,submission_key,recovery_state_json) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(committed.id,id,committed.record_kind,committed.actor_id,committed.operation_key,committed.created_at,committed.fingerprint,committed.reviewed_version,committed.submission_key,committed.recovery_state_json));
  if(row)q.push(db.prepare('INSERT INTO deletion_jobs(inquiry_id,operation_key,created_at,updated_at) VALUES(?,?,?,?)').bind(id,committed.operation_key,committed.created_at,now));
  if(q.length)await db.batch(q);job=await deletionJob(db,id);old=committed;
 }
 if(job&&job.operation_key!==committed.operation_key)throw new RangeError('Recovery deletion job conflict.');
 return job?drain(db,id,job,now):true;
}
