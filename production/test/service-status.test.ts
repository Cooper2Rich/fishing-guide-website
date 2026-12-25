import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reviewCapacity,serviceStatus,OWNER_GATES} from '../src/service-status.ts';
import {scheduledBudget,ScheduledBudgetExhausted} from '../src/scheduled-budget.ts';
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
 const html=await serviceStatus(f.port,'synthetic',NOW,'limits');assert.match(html,/paused/);assert.match(html,/unknown/);assert.match(html,/5 \/ 7.5 \/ 10/);assert.match(html,/Backup and recovery controls/);assert.match(html,/Outstanding reservations/);assert.match(html,/Native account\/CPU\/traffic proof/);
 const checklist=await serviceStatus(f.port,'synthetic',NOW,'launch');
 assert.equal(OWNER_GATES.length,10);for(const[gate]of OWNER_GATES)assert.ok(checklist.includes(gate.replaceAll('&','&amp;')));
});
test('scheduler counts gates, reads, writes and whole batches; refuses transaction before dispatch and never exceeds fifty',async t=>{
 const f=fixture();t.after(f.close);const {db,used}=scheduledBudget(f.port,50);
 for(let i=0;i<36;i++)await db.prepare('SELECT 1').first();
 await db.batch(Array.from({length:14},()=>db.prepare('SELECT 1')));assert.equal(used(),50);
 await assert.rejects(()=>db.prepare('SELECT 1').first(),ScheduledBudgetExhausted);
 const small=scheduledBudget(f.port,1);await assert.rejects(()=>small.db.batch([small.db.prepare('INSERT INTO scheduled_phase VALUES(2,0)'),small.db.prepare('SELECT 1')]),ScheduledBudgetExhausted);
 assert.equal(small.used(),0);assert.equal(f.db.prepare('SELECT count(*) n FROM scheduled_phase').get()?.n,1);
});
