import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reviewCapacity,serviceStatus,OWNER_GATES} from '../src/service-status.ts';
import {scheduledBudget,ScheduledBudgetExhausted,scheduledPlan} from '../src/scheduled-budget.ts';
import {Capacity,DAY} from '../src/storage/capacity.ts';
import {requireAdmin} from '../src/staff-auth.ts';
import {STAFF_NOW as NOW,staffFixture,staffEnv,staffRequest} from './staff-fixture.ts';
import {photoBudgets} from './testimonial-fixture.ts';
import {fixture} from './sqlite-fixture.ts';
async function setup(){const f=await staffFixture();f.db.exec(photoBudgets());const session=await f.login();const actor=await requireAdmin(staffRequest('/guide',session.cookie),staffEnv,'',f.deps);return {...f,actor};}
const fields=(action='pause-capacity',version='1',circuitVersion='0')=>({action,operation:crypto.randomUUID(),budget:'media-r2-writes',version,circuitVersion});
test('authenticated audited scoped pause preserves existing recovery, unrelated work, reservations and history; explicit fresh reenable',async t=>{
 const f=await setup();t.after(f.close);const c=new Capacity(f.port);const row=f.db.prepare('SELECT * FROM usage_budgets WHERE id=?').get('media-r2-writes');
 await reviewCapacity(f.port,f.actor,fields(),NOW);
 assert.equal(f.db.prepare('SELECT paused FROM operational_circuits').get()?.paused,1);
 await assert.rejects(()=>f.port.batch(c.reserveStatements('blocked','new-work',[{budgetId:'media-r2-writes',units:1}],NOW,NOW+DAY)),/paused/);
 await f.port.batch(c.reserveStatements('recover','existing-work',[{budgetId:'media-r2-writes',units:1}],NOW,NOW+DAY));
 await f.port.batch(c.reserveStatements('unaffected','new-work',[{budgetId:'intake-requests',units:1}],NOW,NOW+DAY));
 assert.equal(f.db.prepare('SELECT count(*) n FROM audit_entries WHERE action=?').get('capacity.circuit-reviewed')?.n,1);
 await assert.rejects(()=>reviewCapacity(f.port,f.actor,fields('resume-capacity','1','1'),NOW)); // reservation version changed
 await reviewCapacity(f.port,f.actor,fields('resume-capacity','2','1'),NOW);
 await f.port.batch(c.reserveStatements('resumed','new-work',[{budgetId:'media-r2-writes',units:1}],NOW,NOW+DAY));
 assert.equal(f.db.prepare('SELECT used FROM usage_budgets WHERE id=?').get('media-r2-writes')?.used,row?.used);
 assert.equal(f.db.prepare('SELECT count(*) n FROM budget_reservations WHERE state=?').get('reserved')?.n,3);
});
test('unknown, stale, threshold and revoked-session reviews cannot reopen circuits; changed circuit version rolls back audit',async t=>{
 const f=await setup();t.after(f.close);await reviewCapacity(f.port,f.actor,fields(),NOW);
 for(const sql of ["state='unknown'","state='stale'","state='fresh',measured_at=0","state='fresh',measured_at="+NOW+",used=99"]){f.db.exec('UPDATE usage_budgets SET '+sql+" WHERE id='media-r2-writes'");await assert.rejects(()=>reviewCapacity(f.port,f.actor,fields('resume-capacity','1','1'),NOW));}
 f.db.exec("UPDATE usage_budgets SET used=0,state='fresh' WHERE id='media-r2-writes'");
 await assert.rejects(()=>reviewCapacity(f.port,f.actor,fields('resume-capacity','1','0'),NOW));
 f.db.exec('UPDATE sessions SET revoked_at='+NOW);
 await assert.rejects(()=>reviewCapacity(f.port,f.actor,fields('resume-capacity','1','1'),NOW));
 assert.equal(f.db.prepare('SELECT count(*) n FROM audit_entries WHERE action=?').get('capacity.circuit-reviewed')?.n,1);
 assert.equal(f.db.prepare('SELECT paused FROM operational_circuits').get()?.paused,1);
});
test('status shows lower preview thresholds, unknown usage, all ten owner gates, backup, reservations and no spending promises',async t=>{
 const f=await setup();t.after(f.close);f.db.exec("UPDATE usage_budgets SET limit_units=10,used=8 WHERE id='intake-requests';UPDATE usage_budgets SET state='unknown' WHERE id='intake-mail-day'");
 const html=await serviceStatus(f.port,staffEnv,'synthetic',NOW);assert.match(html,/paused/);assert.match(html,/unknown/);assert.match(html,/5 \/ 7.5 \/ 10/);assert.match(html,/Last successful snapshot/);assert.match(html,/Outstanding reservations/);assert.match(html,/Native account\/CPU\/traffic proof/);
 assert.equal(OWNER_GATES.length,10);for(const[gate]of OWNER_GATES)assert.ok(html.includes(gate.replaceAll('&','&amp;')));
});
test('scheduler counts gates, reads, writes and whole batches; refuses transaction before dispatch and never exceeds fifty',async t=>{
 const f=fixture();t.after(f.close);const {db,used}=scheduledBudget(f.port,50);
 for(let i=0;i<36;i++)await db.prepare('SELECT 1').first();
 await db.batch(Array.from({length:14},()=>db.prepare('SELECT 1')));assert.equal(used(),50);
 await assert.rejects(()=>db.prepare('SELECT 1').first(),ScheduledBudgetExhausted);
 const small=scheduledBudget(f.port,1);await assert.rejects(()=>small.db.batch([small.db.prepare('INSERT INTO scheduled_phase VALUES(2,0)'),small.db.prepare('SELECT 1')]),ScheduledBudgetExhausted);
 assert.equal(small.used(),0);assert.equal(f.db.prepare('SELECT count(*) n FROM scheduled_phase').get()?.n,1);
});

test('populated synthetic checkout renewal and approval recovery complete within a dedicated fifty-statement phase',async t=>{
 const {setupCheckout}=await import('./checkout-fixture.ts');const {CheckoutLifecycle}=await import('../src/checkout-lifecycle.ts');
 const {Approvals}=await import('../src/approval.ts');const {APPROVAL_SECRET,APPROVAL_NOW,seedApproval,approvalInput,syntheticApprovalStripe}=await import('./approval-fixture.ts');
 const checkout=fixture();t.after(checkout.close);const c=await setupCheckout(checkout.port);await c.move(APPROVAL_NOW+86400000+1000);
 const limited=scheduledBudget(checkout.port);await scheduledPlan(limited.db,c.clock());
 await new CheckoutLifecycle(limited.db,c.provider.stripe,c.clock).recover(1);
 console.log('US025 populated checkout renewal statement count',limited.used());
 assert.ok(limited.used()<=50);assert.equal(checkout.db.prepare('SELECT count(*) n FROM checkout_attempts').get()?.n,2);
 console.log('US025 renewal result',checkout.db.prepare('SELECT state,provider_session_id FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get(),checkout.db.prepare('SELECT exception_code,lease_token,next_check_at FROM checkout_lifecycles').get());
 const latest=checkout.db.prepare('SELECT state,provider_session_id FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get()!;assert.equal(latest.state,'open');assert.ok(latest.provider_session_id);assert.equal(checkout.db.prepare('SELECT lease_token FROM checkout_lifecycles').get()?.lease_token,null);assert.equal(checkout.db.prepare("SELECT count(*) n FROM budget_reservations WHERE operation_key LIKE 'checkout-%' AND state='reserved'").get()?.n,0);
 await c.move(APPROVAL_NOW+48*3600000+15*60000);const final=scheduledBudget(checkout.port);await scheduledPlan(final.db,c.clock());await new CheckoutLifecycle(final.db,c.provider.stripe,c.clock).recover(1);console.log('US025 final-window preparation count',final.used());assert.ok(final.used()<=50);assert.equal(checkout.db.prepare('SELECT lease_token FROM checkout_lifecycles').get()?.lease_token,null);assert.equal(checkout.db.prepare('SELECT native_expires_at FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get()?.native_expires_at,APPROVAL_NOW+72*3600000);
 const approval=fixture();t.after(approval.close);await seedApproval(approval.port);let now=APPROVAL_NOW;const s=syntheticApprovalStripe(()=>now);s.lose();const a=new Approvals(approval.port,s.stripe,APPROVAL_SECRET,()=>now);await a.approve('REQUEST-A','owner-fixture',approvalInput());now+=300001;
 const recovery=scheduledBudget(approval.port);await scheduledPlan(recovery.db,now);
 await new Approvals(recovery.db,s.stripe,APPROVAL_SECRET,()=>now).recover(now,1);
 console.log('US025 populated approval rollback statement count',recovery.used());
 assert.ok(recovery.used()<=50);assert.equal(approval.db.prepare('SELECT state FROM approval_preparations').get()?.state,'rolled-back');
});
