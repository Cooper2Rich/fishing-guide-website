import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { seedChange,CHANGE_NOW as NOW } from './change-fixture.ts';
import { changePolicy,phoneReceipt,submitChange,recordPersonalAdjustment,changeHistory } from '../src/changes.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { HOUR } from '../src/storage/capacity.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';

test('elapsed policy at 48h plus/at/minus one second, DST gaps/folds, guide before/start and current repeated transfers without cap',()=>{
 const starts=[Date.parse('2026-03-09T08:00:00-05:00'),Date.parse('2026-11-02T08:00:00-06:00')];
 for(const start of starts)for(const [seconds,cancel,change]of [[1,'refund-eligible','transfer-eligible'],[0,'deposit-forfeited','new-deposit-required'],[-1,'deposit-forfeited','new-deposit-required']] as const){const receipt=start-48*HOUR-seconds*1000;assert.equal(changePolicy('cancel',start,receipt),cancel);assert.equal(changePolicy('reschedule',start,receipt),change);}
 const spring=phoneReceipt('2026-03-07T08:00:00-06:00',Date.parse('2026-03-10T00:00:00Z'));assert.equal(changePolicy('cancel',starts[0]!,spring),'deposit-forfeited');
 const fall=phoneReceipt('2026-10-31T08:00:00-05:00',Date.parse('2026-11-03T00:00:00Z'));assert.equal(changePolicy('cancel',starts[1]!,fall),'refund-eligible');
 assert.throws(()=>phoneReceipt('2026-03-08T02:30:00-06:00',NOW),/does not exist/);assert.throws(()=>phoneReceipt('2026-11-01T01:30:00',NOW),/seconds and Chicago offset/);
 const foldNow=Date.parse('2026-11-02T00:00:00Z');assert.equal(phoneReceipt('2026-11-01T01:30:01-06:00',foldNow)-phoneReceipt('2026-11-01T01:30:01-05:00',foldNow),HOUR);
 assert.throws(()=>phoneReceipt('2026-10-19T08:30:00-06:00',foldNow),/offset does not apply/);assert.throws(()=>phoneReceipt('2026-11-02T08:00:00-06:00',foldNow),/future/);assert.throws(()=>phoneReceipt('2026-10-19T08:30:60-05:00',NOW),/seconds/);
 assert.equal(phoneReceipt('1999-10-19T07:00:01-05:00',NOW),Date.parse('1999-10-19T07:00:01-05:00'));
 for(let n=0;n<100;n++){const current=starts[0]!+n*7*24*HOUR;assert.equal(changePolicy('reschedule',current,current-49*HOUR),'transfer-eligible');}
 assert.equal(changePolicy('guide-cancel',NOW,NOW-1),'guide-choice');assert.equal(changePolicy('guide-cancel',NOW,NOW),'personal-review');assert.equal(changePolicy('cancel',NOW,NOW+HOUR,true),'guide-choice');
});

test('staff delayed receipt, immutable replay after cancellation, actor/details collision and no reservation/payment effects',async t=>{
 const f=fixture();t.after(f.close);const s=await seedChange(f.port);const fields=s.fields({received:'2026-10-20T07:00:00-05:00'});
 const now=phoneReceipt('2026-10-22T07:00:00-05:00',s.start);f.db.exec(localBudgetSql(now,0));
 const before=f.db.prepare('SELECT * FROM calendar_allocations').all();const result=await submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},fields,now);
 assert.equal(result.eligibility_decision,'refund-eligible');assert.equal(result.received_at,Date.parse(fields.received!));assert.equal(result.recorded_at,now);assert.equal(result.recorded_by,'admin-fixture');assert.equal(result.scheduled_start_at,s.start);
 for(const [column,value]of [['received_at',result.received_at-1000],['original_approval_id','other-approval'],['eligibility_decision','guide-choice'],['customer_choice','refund'],['reason','changed'],['recorded_by','owner-fixture']] as const)assert.throws(()=>f.db.prepare(`UPDATE change_requests SET ${column}=? WHERE id=?`).run(value,result.id),/immutable/);
 f.db.prepare("UPDATE change_requests SET state='approved' WHERE id=?").run(result.id);f.db.prepare("UPDATE inquiries SET business_state='cancelled',version=version+1 WHERE id=?").run(s.id);
 const replay=await submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},fields,now+HOUR);assert.equal(replay.state,'approved');assert.equal(replay.received_at,result.received_at);
 await assert.rejects(()=>submitChange(f.port,s.id,{kind:'staff',id:'owner-fixture'},fields,now),/different request/);await assert.rejects(()=>submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},{...fields,reason:'Changed'},now),/different request/);
 assert.deepEqual(f.db.prepare('SELECT * FROM calendar_allocations').all(),before);assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()!.n,0);assert.equal(f.db.prepare('SELECT count(*) n FROM refunds').get()!.n,0);assert.equal(f.db.prepare('SELECT count(*) n FROM credits').get()!.n,0);assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template<>'customer-phone-confirmed'").get()!.n,0);assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action='change.received'").get()!.n,1);
});

test('customer server receipt survives lost response and retry across cutoff; no backdate/guide impersonation; live full-session atomic fence',async t=>{
 const f=fixture();t.after(f.close);const s=await seedChange(f.port);const before=s.start-48*HOUR-1000;
 // Issue session at the policy boundary; ordinary full-record access remains 24h.
 f.db.prepare('UPDATE private_access SET created_at=?,expires_at=?').run(before-1000,before+86400000-1000);f.db.prepare('UPDATE customer_sessions SET created_at=?,expires_at=?').run(before-1000,before+86400000-1000);f.db.exec(localBudgetSql(before,0));
 const fields=s.fields();const actor={kind:'customer' as const,token:s.session.token};const result=await submitChange(f.port,s.id,actor,fields,before);const replay=await submitChange(f.port,s.id,actor,fields,before+2000);
 assert.equal(result.eligibility_decision,'refund-eligible');assert.equal(replay.received_at,before);assert.equal(replay.recorded_by,null);
 await assert.rejects(()=>submitChange(f.port,s.id,actor,s.fields({received:'2026-10-19T07:00:00-05:00'}),before),/form/);await assert.rejects(()=>submitChange(f.port,s.id,actor,s.fields({kind:'guide-cancel'}),before),/access/);
 let raced=false;const revoked:AtomicDatabase={prepare:sql=>f.port.prepare(sql),batch:async queries=>{if(!raced){raced=true;f.db.exec('UPDATE customer_sessions SET revoked_at=1');}return f.port.batch(queries);}};
 await assert.rejects(()=>submitChange(revoked,s.id,actor,s.fields(),before));assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,1);
});

test('Tyson guide precedence inside 48h retains customer choice after start, but older guide approval does not exempt a replacement',async t=>{
 const f=fixture();t.after(f.close);const s=await seedChange(f.port);const now=s.start-HOUR;f.db.exec(localBudgetSql(now,0));
 const receipt='2026-10-23T06:00:00-05:00';assert.equal(Date.parse(receipt),now);
 const earlierCustomer=await submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},s.fields({received:receipt}),now);assert.equal(earlierCustomer.eligibility_decision,'deposit-forfeited');
 await assert.rejects(()=>submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},s.fields({kind:'guide-cancel',received:receipt}),now),/access/);
 const guide=await submitChange(f.port,s.id,{kind:'staff',id:'owner-fixture'},s.fields({kind:'guide-cancel',received:receipt}),now);assert.equal(guide.eligibility_decision,'guide-choice');
 const history=await changeHistory(f.port,s.id);assert.equal(history.find(r=>r.id===earlierCustomer.id)!.effective_policy,'guide-choice');assert.equal(history.find(r=>r.id===earlierCustomer.id)!.eligibility_decision,'deposit-forfeited');
 f.db.prepare("UPDATE inquiries SET business_state='cancelled',version=version+1 WHERE id=?").run(s.id);
 const later=s.start+HOUR;f.db.exec(localBudgetSql(later,0));
 const choice=await submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},s.fields({version:'3',received:'2026-10-23T08:00:00-05:00',choice:'refund'}),later);assert.equal(choice.eligibility_decision,'guide-choice');assert.equal(choice.guide_request_id,guide.id);assert.equal(choice.customer_choice,'refund');
 const approval=f.db.prepare('SELECT * FROM approvals WHERE id=?').get(s.approval)!;f.db.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at) VALUES(?,?,?,2,?,?,?, ?,NULL,'{}','phone',?)`).run('replacement',s.id,approval.quote_id!,'owner-fixture','replacement',later+HOUR,later+2*HOUR,later);
 f.db.prepare("UPDATE inquiries SET business_state='confirmed' WHERE id=?").run(s.id);
 const next=await submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},s.fields({version:'3',approval:'replacement',received:'2026-10-23T08:00:00-05:00'}),later);assert.equal(next.scheduled_start_at,later+HOUR);assert.equal(next.eligibility_decision,'deposit-forfeited');assert.equal(next.guide_request_id,null);
});

test('post-start adjustment is Tyson-only and audited with explicit rationale; atomic late failure and stale approval fence roll everything back',async t=>{
 const f=fixture();t.after(f.close);const s=await seedChange(f.port);const now=s.start+HOUR;f.db.exec(localBudgetSql(now,0));
 const r=await submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},s.fields({received:'2026-10-23T08:00:00-05:00'}),now);assert.equal(r.eligibility_decision,'personal-review');
 const edit={operation:crypto.randomUUID(),request:r.id,approval:s.approval,version:'1',adjustment:'Discussed service personally; review a courtesy adjustment after confirming collections.'};
 await assert.rejects(()=>recordPersonalAdjustment(f.port,s.id,'admin-fixture',edit,now),/access/);await assert.rejects(()=>recordPersonalAdjustment(f.port,s.id,'owner-fixture',{...edit,adjustment:''},now),/rationale/);
 await recordPersonalAdjustment(f.port,s.id,'owner-fixture',edit,now);await recordPersonalAdjustment(f.port,s.id,'owner-fixture',edit,now+1000);
 const saved=f.db.prepare('SELECT * FROM change_requests WHERE id=?').get(r.id)!;assert.equal(saved.state,'reviewing');assert.equal(saved.decided_by,'owner-fixture');assert.equal(saved.personal_adjustment,edit.adjustment);assert.equal(saved.decided_at,now);
 const count=f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n;f.db.exec("CREATE TRIGGER late_change BEFORE INSERT ON audit_entries WHEN NEW.action='change.received' BEGIN SELECT RAISE(ABORT,'late audit failure'); END");
 await assert.rejects(()=>submitChange(f.port,s.id,{kind:'staff',id:'admin-fixture'},s.fields({received:'2026-10-23T08:00:00-05:00'}),now),/late audit/);assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,count);
 f.db.exec('DROP TRIGGER late_change');const stale:AtomicDatabase={prepare:sql=>f.port.prepare(sql),batch:async queries=>{f.db.prepare('UPDATE inquiries SET version=version+1 WHERE id=?').run(s.id);return f.port.batch(queries);}};
 await assert.rejects(()=>submitChange(stale,s.id,{kind:'staff',id:'admin-fixture'},s.fields({received:'2026-10-23T08:00:00-05:00'}),now));assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,count);assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE inquiry_id=?").get(s.id)!.state,'active');
 await submitChange(f.port,s.id,{kind:'staff',id:'owner-fixture'},s.fields({version:'3',kind:'guide-cancel',received:'2026-10-23T06:00:00-05:00'}),now);
 await assert.rejects(()=>recordPersonalAdjustment(f.port,s.id,'owner-fixture',{...edit,operation:crypto.randomUUID(),version:'2',adjustment:'Stale personal instruction must not override the guide cancellation.'},now));
 assert.equal((await changeHistory(f.port,s.id)).find(c=>c.id===r.id)!.effective_policy,'guide-choice');assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action='change.personal-adjustment'").get()!.n,1);
});

test('intake admission rejects unknown/paused capacity and actor disabled between advisory read and write',async t=>{
 const f=fixture();t.after(f.close);const s=await seedChange(f.port);const fields=s.fields({received:'2026-10-18T07:00:00-05:00'});const actor={kind:'staff' as const,id:'admin-fixture'};
 f.db.exec("UPDATE usage_budgets SET state='unknown' WHERE id='intake-writes'");await assert.rejects(()=>submitChange(f.port,s.id,actor,fields,NOW),/capacity/);assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,0);
 f.db.exec(localBudgetSql(NOW,0));f.db.exec("UPDATE usage_budgets SET used=limit_units WHERE id='intake-writes'");await assert.rejects(()=>submitChange(f.port,s.id,actor,fields,NOW),/capacity/);
 f.db.exec("UPDATE usage_budgets SET used=0 WHERE id='intake-writes'");const disabled:AtomicDatabase={prepare:sql=>f.port.prepare(sql),batch:async queries=>{f.db.exec("UPDATE administrators SET enabled=0 WHERE id='admin-fixture'");return f.port.batch(queries);}};
 await assert.rejects(()=>submitChange(disabled,s.id,actor,fields,NOW));assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,0);assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action='change.received'").get()!.n,0);
});
