import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';
import type { OutboxRow } from './storage/records.ts';
import { Capacity, DAY } from './storage/capacity.ts';
import { nextRetry, Outbox } from './storage/outbox.ts';
import { Resend } from './resend.ts';
import type { SendResult } from './resend.ts';
import { mailRecipe, mailBody, ObsoleteMail } from './mail-messages.ts';
import type { MailRecipe, StoredRecipe } from './mail-messages.ts';
import { digest } from './stripe.ts';
import { CustomerAccessError } from './customer-access.ts';

/** Indexed, one-item consumption. Submitting more work is a later invocation,
 * never a 25-message provider/SQL fanout. No mail error undoes business state. */
export class MailDelivery {
 readonly db:AtomicDatabase;readonly resend:Resend;readonly secret:string;readonly clock:()=>number;
 constructor(db:AtomicDatabase,resend:Resend,secret:string,clock:()=>number=Date.now){this.db=db;this.resend=resend;this.secret=secret;this.clock=clock;}
 private recipe(id:string){return this.db.prepare('SELECT * FROM mail_recipes WHERE outbox_id=?').bind(id).first<StoredRecipe>();}
 private async finish(row:OutboxRow,state:OutboxRow['state'],code:string|null,due=this.clock(),message:string|null=null){
  await this.db.prepare(`UPDATE outbox SET state=?,exception_code=?,next_attempt_at=?,provider_message_id=COALESCE(provider_message_id,?),
   lease_until_at=NULL,updated_at=?,version=version+1 WHERE id=? AND version=? AND state='sending' AND lease_until_at>?`)
   .bind(state,code,due,message,this.clock(),row.id,row.version,this.clock()).run();
 }
 private async retry(row:OutboxRow,code:string,delay=0){
  const stored=await this.recipe(row.id);const now=this.clock();
  const until=Math.min(row.retry_until_at,(stored?.first_dispatch_at??now)+DAY-300000);
  const next=nextRetry(row.attempts,now,until);const due=next===null?null:Math.max(next,now+delay);
  await this.finish(row,due!==null&&due<=until?'pending':'failed',due!==null&&due<=until?code:stored?.first_dispatch_at!==null&&stored?'reconcile-required':'retry-exhausted',due??now);
 }
 /** Both mail windows and global pacing are fenced in the SAME batch as the
  * durable dispatch witness. Crash/lost response retries keep recipe and key. */
 private async admit(row:OutboxRow,stored:StoredRecipe):Promise<boolean>{
  const now=this.clock();const token=crypto.randomUUID();const capacity=new Capacity(this.db);const key=`mail:${stored.correlation}:${row.attempts}`;
  const plans=(await this.db.prepare(`SELECT b.id,b.window_start_at,b.window_end_at,r.id reservation,r.consumed_units
   FROM usage_budgets b LEFT JOIN budget_reservations r ON r.budget_id=b.id AND r.state='reserved' AND r.units>r.consumed_units
    AND r.operation_key IN
     (SELECT p.id FROM approval_preparations p JOIN approvals a ON a.operation_key='approval:'||p.id
      WHERE p.inquiry_id=? AND p.state='approved' AND a.id=COALESCE(
       (SELECT json_extract(payload_json,'$.approval') FROM outbox WHERE id=?),
       (SELECT d.approval_id FROM deposit_confirmations d JOIN refunds f ON f.payment_id=d.payment_id
        WHERE f.id=(SELECT json_extract(payload_json,'$.refund') FROM outbox WHERE id=?))))
   WHERE b.id IN ('intake-mail-day','intake-mail-month') ORDER BY b.id`).bind(row.inquiry_id,row.id,row.id).all<{id:string;window_start_at:number;window_end_at:number;reservation:string|null;consumed_units:number|null}>()).results;
  if(plans.length!==2)return false;
  const statements:PreparedQuery[]=[this.db.prepare(`UPDATE mail_circuit SET token=?,next_allowed_at=?,version=version+1
   WHERE singleton=1 AND paused=0 AND next_allowed_at<=?`).bind(token,now+1000,now)];
  const proof:string[]=[];const values:(string|number)[]=[];
  for(const plan of plans){
   if(plan.reservation){
    statements.push(this.db.prepare(`UPDATE budget_reservations SET consumed_units=consumed_units+1,version=version+1
     WHERE id=? AND state='reserved' AND consumed_units=? AND consumed_units<units AND EXISTS(SELECT 1 FROM usage_budgets b
      WHERE b.id=budget_id AND b.state='fresh' AND b.measured_at<=? AND b.measured_at>=?-300000 AND b.fresh_until_at>=?
      AND b.window_start_at<=? AND b.window_end_at>? AND b.used+b.reserved<=MIN(b.limit_units,CASE WHEN b.window_end_at-b.window_start_at<=86400000 THEN 100 ELSE 3000 END))`)
     .bind(plan.reservation,plan.consumed_units!,now,now,now,now,now));
    proof.push('EXISTS(SELECT 1 FROM budget_reservations WHERE id=? AND state=\'reserved\' AND consumed_units=?)');values.push(plan.reservation,plan.consumed_units!+1);
   }else{
    statements.push(...capacity.reserveStatements(key,'existing-work',[{budgetId:plan.id,units:1}],now,now+DAY),capacity.finishStatement(key,plan.id,'settled'));
    proof.push('EXISTS(SELECT 1 FROM budget_reservations WHERE budget_id=? AND operation_key=? AND state=\'settled\')');values.push(plan.id,key);
   }
  }
  statements.push(this.db.prepare(`INSERT INTO mail_dispatches(id,outbox_id,attempt,created_at)
   VALUES(CASE WHEN EXISTS(SELECT 1 FROM mail_circuit WHERE singleton=1 AND token=?)
    AND EXISTS(SELECT 1 FROM outbox WHERE id=? AND version=? AND state='sending' AND lease_until_at>?)
    AND ${proof.join(' AND ')} THEN ? ELSE NULL END,?,?,?)`).bind(token,row.id,row.version,now,...values,key,row.id,row.attempts,now),
   this.db.prepare(`UPDATE mail_recipes SET first_dispatch_at=COALESCE(first_dispatch_at,?),dispatches=dispatches+1 WHERE outbox_id=?`).bind(now,row.id));
  try{await this.db.batch(statements);return true;}catch{return false;}
 }
 async run():Promise<void>{
  if(!this.resend.config)return;
  const outbox=new Outbox(this.db);const now=this.clock();
  // Retain ambiguity explicitly if a provider may have accepted a timed-out send.
  await this.db.prepare(`UPDATE outbox SET state='failed',exception_code=CASE WHEN EXISTS(SELECT 1 FROM mail_recipes r WHERE r.outbox_id=outbox.id AND r.first_dispatch_at IS NOT NULL) THEN 'reconcile-required' ELSE 'retry-exhausted' END,
   lease_until_at=NULL,updated_at=?,version=version+1 WHERE id IN(SELECT id FROM outbox WHERE NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=outbox.inquiry_id) AND state IN ('pending','sending') AND retry_until_at<? AND (lease_until_at IS NULL OR lease_until_at<=?) ORDER BY next_attempt_at,id LIMIT 1)`).bind(now,now,now).run();
  const reminder=await this.db.prepare(`SELECT o.* FROM outbox o JOIN approvals a ON a.id=json_extract(o.payload_json,'$.approval') JOIN inquiries i ON i.id=a.inquiry_id
   WHERE NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=o.inquiry_id) AND o.template='customer-trip-reminder' AND o.state IN ('pending','sending') AND o.next_attempt_at<=? AND o.retry_until_at>?
    AND (o.lease_until_at IS NULL OR o.lease_until_at<=?) AND i.business_state='confirmed'
    AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id) AND a.start_at-86400000<=? AND a.start_at-86340000>?
    AND EXISTS(SELECT 1 FROM calendar_allocations c WHERE c.approval_id=a.id AND c.kind='reservation' AND c.state='active')
   ORDER BY o.next_attempt_at,o.id LIMIT 1`).bind(now,now,now,now,now).first<OutboxRow>();
  const candidate=reminder??(await outbox.due(now,1))[0];if(!candidate)return;
  const row=await outbox.claim(candidate,now);if(!row)return;
  let stored=await this.recipe(row.id);
  try{
   if(!this.resend.config){await this.retry(row,'provider-unavailable');return;}
   const fresh=await mailRecipe(this.db,row,this.resend.config,this.clock());
   if(!stored){const correlation=crypto.randomUUID();const body=await mailBody(this.db,fresh,correlation,this.secret,this.clock());
    await this.db.prepare(`INSERT INTO mail_recipes(outbox_id,correlation,recipe_json,body_hash,created_at) VALUES(?,?,?,?,?) ON CONFLICT(outbox_id) DO NOTHING`)
     .bind(row.id,correlation,JSON.stringify(fresh),await digest(body),this.clock()).run();stored=await this.recipe(row.id);
   }
   if(!stored)throw new Error('Recipe unavailable');
   const recipe=JSON.parse(stored.recipe_json) as MailRecipe;
   if(JSON.stringify(fresh)!==stored.recipe_json)throw new ObsoleteMail();
   const body=await mailBody(this.db,recipe,stored.correlation,this.secret,this.clock());
   if(await digest(body)!==stored.body_hash)throw new ObsoleteMail();
   if(stored.first_dispatch_at!==null&&this.clock()>=Math.min(row.retry_until_at,stored.first_dispatch_at+DAY-300000)){
    await this.finish(row,'failed','reconcile-required');return;
   }
   if(!await this.admit(row,stored)){await this.retry(row,'mail-capacity-or-circuit');return;}
   // Re-read after lease + reservations. Revoked links, changed recipient,
   // cancellation/payment or deadline passage cannot authorize a new attempt.
   if(JSON.stringify(await mailRecipe(this.db,row,this.resend.config,this.clock()))!==stored.recipe_json
    ||await digest(await mailBody(this.db,recipe,stored.correlation,this.secret,this.clock()))!==stored.body_hash)throw new ObsoleteMail();
   const owns=await this.db.prepare("SELECT id FROM outbox WHERE id=? AND version=? AND state='sending' AND lease_until_at>?").bind(row.id,row.version,this.clock()).first();
   if(!owns)return;
   const result=await this.resend.send(body,`mail-${stored.correlation}`);
   await this.result(row,result);
  }catch(error){
   if(error instanceof ObsoleteMail||error instanceof CustomerAccessError){
    await this.finish(row,stored?.first_dispatch_at!==null&&stored?'failed':'suppressed',stored?.first_dispatch_at!==null&&stored?'reconcile-required':null);
   }else await this.retry(row,'mail-validation-unavailable');
  }
 }
 private async result(row:OutboxRow,result:SendResult){
  const now=this.clock();
  if(result.kind==='sent'){
   // Signed events can already have completed this row. Never downgrade them.
   const prior=await this.db.prepare('SELECT provider_message_id FROM outbox WHERE id=?').bind(row.id).first<{provider_message_id:string|null}>();
   const other=await this.db.prepare('SELECT id FROM outbox WHERE provider_message_id=? AND id<>?').bind(result.id,row.id).first();
   if(other||prior?.provider_message_id&&prior.provider_message_id!==result.id){await this.finish(row,'failed','provider-identity-mismatch');return;}
   await this.finish(row,'sent',null,now,result.id);
   await this.db.prepare('UPDATE mail_circuit SET failures=0,version=version+1 WHERE singleton=1 AND paused=0').run();
  }else{
   await this.db.prepare(`UPDATE mail_circuit SET failures=failures+1,next_allowed_at=MAX(next_allowed_at,?),version=version+1,
    paused=CASE WHEN ?='permanent' OR failures>=4 THEN 1 ELSE paused END WHERE singleton=1`)
    .bind(now+(result.kind==='transient'?result.retryAfter:60000),result.kind).run();
   if(result.kind==='permanent')await this.finish(row,'failed',result.code);else await this.retry(row,result.code,result.retryAfter);
  }
 }
}
