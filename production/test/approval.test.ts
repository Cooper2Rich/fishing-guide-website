import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Approvals, approvalWindow, reviewApproval } from '../src/approval.ts';
import { approvedAccess, reconstructCustomerLink } from '../src/customer-access.ts';
import { Stripe } from '../src/stripe.ts';
import { fixture } from './sqlite-fixture.ts';
import type { AtomicDatabase, PreparedQuery } from '../src/storage/repositories.ts';
import { APPROVAL_NOW as NOW, APPROVAL_SECRET, approvalInput, seedApproval, syntheticApprovalStripe } from './approval-fixture.ts';
const HOUR=3600000;
function n(f:ReturnType<typeof fixture>,table:string) { return Number(f.db.prepare(`SELECT count(*) n FROM ${table}`).get()!.n); }
test('approval business deadline accepts exact 31min and 72h; rejects outside bounds and at/after start',()=>{
 for(const delta of [1860000,72*HOUR]) approvalWindow(NOW+73*HOUR,NOW+74*HOUR,NOW+delta,NOW);
 for(const delta of [1800000,1859999,72*HOUR+1]) assert.throws(()=>approvalWindow(NOW+73*HOUR,NOW+74*HOUR,NOW+delta,NOW));
 for(const start of [NOW+HOUR,NOW+HOUR-1]) assert.throws(()=>approvalWindow(start,NOW+2*HOUR,NOW+HOUR,NOW));
 assert.throws(()=>approvalWindow(NOW+4*HOUR,NOW+3*HOUR,NOW+HOUR,NOW));
});
test('Tyson-only final eligible current quote preserves original and rejects unsafe selections and missing capacity/provider',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port); const s=syntheticApprovalStripe();const flow=new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>NOW);
 await assert.rejects(()=>flow.approve('REQUEST-A','admin-fixture',approvalInput()),{status:403});
 const input=approvalInput();const review=await reviewApproval(f.port,'REQUEST-A',input,NOW);
 assert.equal(review.quote.breakdown.totalCents,50000);assert.equal(review.quote.originalRequest.requestId,'REQUEST-A');
 await assert.rejects(()=>reviewApproval(f.port,'REQUEST-A',{...input,selection:{...input.selection,kind:'fishing',species:'white-bass-hybrids',lake:'purtis-creek',duration:'full-day',partySize:4}},NOW));
 await assert.rejects(()=>reviewApproval(f.port,'REQUEST-A',{...input,priceVersion:'stale'},NOW));
 await assert.rejects(()=>new Approvals(f.port,new Stripe(null),APPROVAL_SECRET,()=>NOW).approve('REQUEST-A','owner-fixture',input));
 f.db.prepare("UPDATE usage_budgets SET state='unknown'").run();await assert.rejects(()=>flow.approve('REQUEST-A','owner-fixture',input));
 assert.equal(s.calls.length,0);assert.equal(n(f,'approval_preparations'),0);assert.equal(n(f,'calendar_allocations'),0);
});
test('approval finalizes only after verified provision; duplicates are stable; scoped email is atomic and contains opaque issuance IDs',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);const original=f.db.prepare("SELECT snapshot_json FROM quotes WHERE id='REQUEST-A-original'").get()!.snapshot_json;
 const s=syntheticApprovalStripe();const input=approvalInput();const flow=new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>NOW);
 s.created(async()=>{assert.equal(n(f,'approvals'),0);assert.equal(n(f,'quotes'),2);assert.equal(n(f,'outbox'),0);assert.equal(await approvedAccess(f.port,'REQUEST-A'),null);
   const lock=f.db.prepare('SELECT kind,expires_at,created_at FROM calendar_allocations').get()!;assert.equal(lock.kind,'provisional');assert.equal(Number(lock.expires_at)-Number(lock.created_at),300000);
   assert.equal(n(f,'stripe_operations'),1);});
 assert.equal(await flow.approve('REQUEST-A','owner-fixture',input),'approved');
 assert.equal(await flow.approve('REQUEST-A','owner-fixture',input),'approved');
 assert.equal(s.calls.filter(c=>c.path==='/v1/checkout/sessions').length,1);assert.equal(n(f,'approvals'),1);assert.equal(n(f,'outbox'),1);
 assert.equal(f.db.prepare("SELECT snapshot_json FROM quotes WHERE id='REQUEST-A-original'").get()!.snapshot_json,original);
 assert.deepEqual({...f.db.prepare('SELECT kind,state,expires_at FROM calendar_allocations').get()}, {kind:'hold',state:'active',expires_at:input.deadline});
 const outbox=f.db.prepare('SELECT * FROM outbox').get()!;assert.equal(outbox.recipient_key,'customer:REQUEST-A');assert.equal(outbox.template,'customer-approved-deposit');
 assert.doesNotMatch(String(outbox.payload_json),/https:|#|token|stripe/i);
 const payload=JSON.parse(String(outbox.payload_json)); const a=await reconstructCustomerLink(f.port,APPROVAL_SECRET,payload.paymentIssuance,NOW);
 assert.equal(await reconstructCustomerLink(f.port,APPROVAL_SECRET,payload.paymentIssuance,NOW),a);
 assert.equal(n(f,'customer_link_issuances'),2);assert.equal((await approvedAccess(f.port,'REQUEST-A'))!.approval.booking_deadline_at,input.deadline);
 await assert.rejects(()=>flow.approve('REQUEST-A','owner-fixture',{...input,gear:'changed'}));
 await assert.rejects(()=>flow.approve('REQUEST-B','owner-fixture',input));
});
test('concurrent duplicate and overlapping approvals create one payable session and hold',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);const s=syntheticApprovalStripe();const flow=new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>NOW);const input=approvalInput();
 const outcomes=await Promise.all(Array.from({length:6},()=>flow.approve('REQUEST-A','owner-fixture',input)));
 assert.ok(outcomes.every(v=>v==='approved'||v==='recovering'));assert.equal(n(f,'approvals'),1);assert.equal(n(f,'outbox'),1);
 await assert.rejects(()=>flow.approve('REQUEST-B','owner-fixture',approvalInput()),/overlaps/);
 assert.equal(s.sessions.size,1);assert.equal(n(f,'approval_preparations'),1);assert.equal(n(f,'calendar_allocations'),1);
 assert.equal([...s.sessions.values()][0]!.status,'open');assert.equal(s.calls.filter(c=>c.path.endsWith('/expire')).length,0);
});
test('a delayed duplicate rollback cannot reset a newer preparation or release its capacity',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);let rollbackCount=0;let unblock!:()=>void;let delayed!:()=>void;
 const gate=new Promise<void>(resolve=>{unblock=resolve;});const reached=new Promise<void>(resolve=>{delayed=resolve;});
 const port:AtomicDatabase={prepare:sql=>f.port.prepare(sql),batch:async queries=>{
   const sql=(queries[0] as PreparedQuery & {sql:string}).sql;
   if(sql.includes("'approval.rollback'") && ++rollbackCount===2) {delayed();await gate;}
   return f.port.batch(queries);
 }};
 const s=syntheticApprovalStripe();s.lose();const flow=new Approvals(port,s.stripe,APPROVAL_SECRET,()=>NOW);const input=approvalInput();
 await flow.approve('REQUEST-A','owner-fixture',input);
 // A known first-attempt provider rejection is a valid rollback baseline;
 // fixture the journal fact to isolate the delayed local rollback race.
 s.sessions.clear();f.db.prepare("UPDATE stripe_operations SET state='failed',next_attempt_at=NULL").run();
 const pending=[flow.continue(input.operation,'owner-fixture','REQUEST-A'),flow.continue(input.operation,'owner-fixture','REQUEST-A')];
 await reached;
 assert.equal(f.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'requested');
 const replacement=syntheticApprovalStripe();replacement.lose();const newer=new Approvals(f.port,replacement.stripe,APPROVAL_SECRET,()=>NOW);
 const version=Number(f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version);
 const next=approvalInput({version});assert.equal(await newer.approve('REQUEST-A','owner-fixture',next),'recovering');
 unblock();await Promise.all(pending);
 assert.equal(f.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'preparing-approval');
 assert.equal((await newer.get(next.operation))!.state,'preparing');assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE id=?").get(`${next.operation}-lock`)!.state,'active');
});
test('abandonment safely fences a never-dispatched create; paid/unknown expiry remains protected',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);const input=approvalInput();const s=syntheticApprovalStripe();
 let dispatched=false; const port:AtomicDatabase={prepare:sql=>f.port.prepare(sql),batch:async queries=>{
   const result=await f.port.batch(queries);
   if(!dispatched && (queries[0] as PreparedQuery & {sql:string}).sql.includes('INSERT INTO budget_reservations')) {
     dispatched=true;
     await f.port.prepare("UPDATE approval_preparations SET state='abandoning' WHERE id=?").bind(input.operation).run();
   }
   return result;
 }};
 assert.equal(await new Approvals(port,s.stripe,APPROVAL_SECRET,()=>NOW).approve('REQUEST-A','owner-fixture',input),'rolled-back');assert.equal(s.calls.length,0);
 const version=Number(f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version);const next=approvalInput({version});
 const paid=syntheticApprovalStripe();paid.lose();const flow=new Approvals(f.port,paid.stripe,APPROVAL_SECRET,()=>NOW);await flow.approve('REQUEST-A','owner-fixture',next);
 const session=[...paid.sessions.values()][0]!;session.status='complete';session.payment_status='paid';session.payment_intent='pi_synthetic';
 // The cached create is recovered before any release. Provider payment truth
 // cannot be handled as a terminal unpaid session by this approval workflow.
 await f.port.prepare('UPDATE stripe_operations SET next_attempt_at=? WHERE operation_key=?').bind(NOW,`${next.operation}-create`).run();
 assert.equal(await flow.abandon(next.operation,'owner-fixture','REQUEST-A'),'recovering');assert.equal(n(f,'outbox'),0);
 assert.equal(f.db.prepare('SELECT state FROM calendar_allocations WHERE id=?').get(`${next.operation}-lock`)!.state,'active');
});
test('an abandonment CAS losing to final approval never expires the authorized session',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);let clock=NOW;const s=syntheticApprovalStripe(()=>clock);s.lose();
 const normal=new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>clock);const input=approvalInput();await normal.approve('REQUEST-A','owner-fixture',input);
 let unblock!:()=>void;let delayed!:()=>void;const gate=new Promise<void>(resolve=>{unblock=resolve;});const reached=new Promise<void>(resolve=>{delayed=resolve;});
 const port:AtomicDatabase={batch:queries=>f.port.batch(queries),prepare:sql=>{
   const original=f.port.prepare(sql);
   if(!sql.startsWith("UPDATE approval_preparations SET state='abandoning'")) return original;
   return {...original,bind:(...values)=>{
     const q=original.bind(...values);
     return {bind:q.bind.bind(q),first:q.first.bind(q),all:q.all.bind(q),run:async()=>{delayed();await gate;return q.run();}};
   },first:original.first.bind(original),all:original.all.bind(original),run:original.run.bind(original)};
 }};
 const stale=new Approvals(port,s.stripe,APPROVAL_SECRET,()=>clock);const abandonment=stale.abandon(input.operation,'owner-fixture','REQUEST-A');await reached;
 clock+=60000;assert.equal(await normal.continue(input.operation,'owner-fixture','REQUEST-A'),'approved');
 const before=JSON.stringify(f.db.prepare('SELECT * FROM outbox').all());unblock();assert.equal(await abandonment,'approved');
 assert.equal(s.calls.filter(c=>c.path.endsWith('/expire')).length,0);assert.equal([...s.sessions.values()][0]!.status,'open');
 assert.equal(f.db.prepare('SELECT kind,state FROM calendar_allocations').get()!.kind,'hold');assert.equal(JSON.stringify(f.db.prepare('SELECT * FROM outbox').all()),before);
});
test('lost create response retries same key/body; unknown keeps capacity and no customer access; elapsed abandoned result expires before release',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);let clock=NOW;const s=syntheticApprovalStripe(()=>clock);s.lose();const flow=new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>clock);const input=approvalInput();
 assert.equal(await flow.approve('REQUEST-A','owner-fixture',input),'recovering');assert.equal(n(f,'approvals'),0);assert.equal(n(f,'outbox'),0);assert.equal(n(f,'private_access'),0);
 await assert.rejects(()=>flow.approve('REQUEST-B','owner-fixture',approvalInput()),/overlaps/);
 clock+=300001;assert.deepEqual(await flow.recover(),['rolled-back']);
 const create=s.calls.filter(c=>c.path==='/v1/checkout/sessions');assert.equal(create.length,2);assert.equal(create[0]!.body,create[1]!.body);assert.equal(create[0]!.key,create[1]!.key);
 assert.equal(s.sessions.size,1);assert.equal([...s.sessions.values()][0]!.status,'expired');assert.equal(f.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'requested');
 assert.equal(f.db.prepare('SELECT state FROM calendar_allocations').get()!.state,'released');assert.equal(n(f,'approvals'),0);assert.equal(n(f,'outbox'),0);
 assert.equal(await flow.continue(input.operation,'owner-fixture','REQUEST-A'),'rolled-back');
});
test('permanent first failure at exact shortest boundary safely rolls back without extending deadline',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);const s=syntheticApprovalStripe();s.fail();const input=approvalInput({deadline:NOW+1860000});
 assert.equal(await new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>NOW).approve('REQUEST-A','owner-fixture',input),'rolled-back');
 const recipe=JSON.parse(String(f.db.prepare('SELECT request_json FROM stripe_operations').get()!.request_json));assert.equal(recipe.deadline,NOW+1860000);
 assert.equal(n(f,'outbox'),0);assert.equal(n(f,'approvals'),0);assert.equal(n(f,'quotes'),2);
});
test('returned provider creation time is independently checked after approved31min preflight; latency never extends the deadline',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);const s=syntheticApprovalStripe(()=>NOW+61000);
 const input=approvalInput({deadline:NOW+1860000});const flow=new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>NOW);
 assert.equal(await flow.approve('REQUEST-A','owner-fixture',input),'recovering');
 const body=new URLSearchParams(s.calls[0]!.body);assert.equal(Number(body.get('expires_at'))*1000,input.deadline);
 assert.equal(n(f,'approvals'),0);assert.equal(n(f,'outbox'),0);assert.equal(f.db.prepare('SELECT state FROM calendar_allocations').get()!.state,'active');
 assert.equal(f.db.prepare('SELECT state FROM stripe_operations').get()!.state,'unknown');
});
test('late final batch failure expires session and rolls back every business/access/email write; close/price races also rollback',async t=>{
 for(const mutation of ["CREATE TRIGGER fail_mail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fixture late failure'); END", "UPDATE current_service_readiness SET version_id='closed-race'", "UPDATE current_prices SET price_version_id='new-rate'"]) {
   const f=fixture();t.after(f.close);await seedApproval(f.port);const s=syntheticApprovalStripe(); const input=approvalInput();
   s.created(async()=>{
     if(mutation.includes('closed-race')) f.db.prepare("INSERT INTO service_readiness_versions(id,configuration_json,created_by,created_at) VALUES('closed-race','[]','owner-fixture',?)").run(NOW);
     if(mutation.includes('new-rate')) f.db.prepare("INSERT INTO price_versions(id,currency,rates_json,created_at) SELECT 'new-rate',currency,rates_json,created_at FROM price_versions LIMIT 1").run();
     f.db.exec(mutation);
   });
   assert.equal(await new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>NOW).approve('REQUEST-A','owner-fixture',input),'rolled-back');
   assert.equal(n(f,'approvals'),0);assert.equal(n(f,'quotes'),2);assert.equal(n(f,'outbox'),0);assert.equal(n(f,'private_access'),0);
   assert.equal([...s.sessions.values()][0]!.status,'expired');assert.equal(f.db.prepare('SELECT state FROM calendar_allocations').get()!.state,'released');
 }
});
test('recovered lost response within lock finalizes once; >=24h remains reconcile and does not create a new key',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port);let clock=NOW;const s=syntheticApprovalStripe(()=>clock);s.lose();const flow=new Approvals(f.port,s.stripe,APPROVAL_SECRET,()=>clock);const input=approvalInput();
 assert.equal(await flow.approve('REQUEST-A','owner-fixture',input),'recovering');clock+=60000;assert.equal(await flow.continue(input.operation,'owner-fixture','REQUEST-A'),'approved');
 assert.equal(s.sessions.size,1);assert.equal(n(f,'outbox'),1);
 const other=fixture();t.after(other.close);await seedApproval(other.port);clock=NOW;const unknown=syntheticApprovalStripe(()=>clock);unknown.lose(9);const recovery=new Approvals(other.port,unknown.stripe,APPROVAL_SECRET,()=>clock);const second=approvalInput();
 await recovery.approve('REQUEST-A','owner-fixture',second);clock+=86400000;assert.deepEqual(await recovery.recover(),['recovering']);assert.equal(unknown.calls.length,1);
 assert.equal(other.db.prepare('SELECT state FROM calendar_allocations').get()!.state,'active');assert.equal(other.db.prepare('SELECT state FROM stripe_operations').get()!.state,'reconcile');
});
