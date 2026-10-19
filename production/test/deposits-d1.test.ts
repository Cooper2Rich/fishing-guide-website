import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { fileURLToPath,URL } from 'node:url';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { getPlatformProxy,unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { completion } from './deposit-fixture.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import { recordBalance,balanceSummary } from '../src/balance.ts';
import { depositStatements } from '../src/deposits.ts';
async function isolated(t:TestContext) {
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const p=await getPlatformProxy<{DB:D1Database}>({configPath:fileURLToPath(new URL('../wrangler.jsonc',import.meta.url)),environment:'preview',persist:false,remoteBindings:false,envFiles:[]});
 t.after(p.dispose);const db=p.env.DB;const port=atomicDatabaseForD1(db);
 await db.prepare('CREATE TABLE fixture_migrations(name TEXT PRIMARY KEY)').run();let applied=0;
 const dir=new URL('../migrations/',import.meta.url);
 const migrationNames=readdirSync(dir).filter(n=>n.endsWith('.sql')).sort();
 const migrate=async()=>{for(const name of migrationNames) {
  if(await db.prepare('SELECT name FROM fixture_migrations WHERE name=?').bind(name).first())continue;
  await db.batch([...splitSqlQuery(readFileSync(new URL(name,dir),'utf8')).map(sql=>db.prepare(sql)),db.prepare('INSERT INTO fixture_migrations VALUES(?)').bind(name)]);applied++;
 }};
 await migrate();assert.equal(applied,migrationNames.length);await migrate();assert.equal(applied,migrationNames.length);return {db,port};
}
test('actual D1 atomic authenticated money/confirmation rollback; duplicate concurrent paid and expiry transactions never double reserve; offline competing sums cap frozen balance',async t=>{
 const {db,port}=await isolated(t);const s=await setupCheckout(port,{selection:{kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:2}});
 const raw=completion([...s.provider.sessions.values()][0]!,'evt_d1_paid',NOW+1000);
 await db.prepare("CREATE TRIGGER fail_confirmation BEFORE INSERT ON outbox WHEN NEW.template='customer-payment-confirmed' BEGIN SELECT RAISE(ABORT,'fixture outbox failure'); END").run();
 await assert.rejects(()=>receiveStripeEvent(port,raw,NOW+1000),/outbox failure/);
 for(const table of ['provider_events','payments','deposit_confirmations'])assert.equal((await db.prepare(`SELECT count(*) n FROM ${table}`).first<{n:number}>())!.n,0);
 await db.prepare('DROP TRIGGER fail_confirmation').run();
 await s.move(NOW+72*3_600_000);
 await Promise.all([...Array.from({length:6},()=>receiveStripeEvent(port,raw,s.clock())),s.flow.run('REQUEST-A'),s.flow.run('REQUEST-A')]);
 const state=(await db.prepare('SELECT business_state FROM inquiries').first<{business_state:string}>())!.business_state;
 const confirmed=(await db.prepare('SELECT count(*) n FROM deposit_confirmations').first<{n:number}>())!.n;
 assert.equal((await db.prepare('SELECT count(*) n FROM payments').first<{n:number}>())!.n,1);
 assert.equal((await db.prepare('SELECT count(*) n FROM provider_events').first<{n:number}>())!.n,1);
 assert.equal((await db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-payment-confirmed'").first<{n:number}>())!.n,confirmed);
 assert.equal((await db.prepare("SELECT count(*) n FROM calendar_allocations WHERE kind='reservation' AND state='active'").first<{n:number}>())!.n,confirmed);
 assert.equal(state,confirmed?'confirmed':'expired-unpaid');
 if(confirmed) {
  const edit={approval:`${s.input.operation}-approval`,amount:15000,method:'cash',collected:NOW+1000};
  const outcomes=await Promise.all(['owner-fixture','admin-fixture'].map(actor=>recordBalance(port,'REQUEST-A',actor,{...edit,operation:crypto.randomUUID()},s.clock())));
  assert.equal(outcomes.filter(v=>v==='saved').length,1);assert.equal(outcomes.filter(v=>v==='stale').length,1);
  assert.equal((await balanceSummary(port,'REQUEST-A'))!.collected,15000);
  assert.equal(await recordBalance(port,'REQUEST-A','admin-fixture',{...edit,amount:7500,operation:crypto.randomUUID()},s.clock()),'saved');
  assert.equal((await balanceSummary(port,'REQUEST-A'))!.collected,22500);
 }
 const before=await db.prepare('SELECT * FROM inquiries').first();await assert.rejects(()=>receiveStripeEvent(port,raw+' ',s.clock()));assert.deepEqual(await db.prepare('SELECT * FROM inquiries').first(),before);
 assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});

test('actual D1 fresh predicate fences stale paid work after expiry/reuse; original paid receipt replay after cancellation/reapproval has zero business effects',async t=>{
 const {db,port}=await isolated(t);const s=await setupCheckout(port);const first=[...s.provider.sessions.values()][0]!;
 // Force the expiry transaction to win before dated money arrives.
 await s.move(NOW+72*3_600_000);assert.equal((await s.flow.run('REQUEST-A')).state,'expired');
 await db.prepare(`INSERT INTO calendar_allocations(id,resource,kind,state,start_at,end_at,operation_key,created_by,created_at)
   SELECT 'reuse','tyson','block','active',start_at,end_at,'reuse','owner-fixture',? FROM approvals`).bind(s.clock()).run();
 assert.equal(await receiveStripeEvent(port,completion(first,'evt_after_reuse',NOW+1000),s.clock()),'failed');
 assert.equal((await db.prepare('SELECT count(*) n FROM payments').first<{n:number}>())!.n,1);
 assert.equal((await db.prepare('SELECT count(*) n FROM deposit_confirmations').first<{n:number}>())!.n,0);
 assert.equal((await db.prepare("SELECT state FROM calendar_allocations WHERE id='reuse'").first<{state:string}>())!.state,'active');
 // Restore synthetic original hold only to exercise immutable receipt replay.
 await db.prepare("UPDATE calendar_allocations SET state='released' WHERE id='reuse'").run();
 await db.prepare("UPDATE calendar_allocations SET state='active' WHERE kind='hold'").run();
 await db.prepare("UPDATE inquiries SET business_state='awaiting-deposit'").run();
 const raw=completion(first,'evt_once',NOW+1000);assert.equal(await receiveStripeEvent(port,raw,s.clock()),'processed');
 await db.prepare("UPDATE inquiries SET business_state='cancelled'").run();
 await db.prepare("UPDATE calendar_allocations SET state='released' WHERE kind='reservation'").run();
 await port.batch(depositStatements(port,'stripe-evt_once',s.clock()));assert.equal((await db.prepare('SELECT business_state FROM inquiries').first<{business_state:string}>())!.business_state,'cancelled');
 await db.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at)
   SELECT 'new-approval',inquiry_id,quote_id,2,approved_by,'new-approval',start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at FROM approvals`).run();
 await db.prepare("UPDATE inquiries SET business_state='awaiting-deposit'").run();
 await port.batch(depositStatements(port,'stripe-evt_once',s.clock()));assert.equal((await db.prepare('SELECT business_state FROM inquiries').first<{business_state:string}>())!.business_state,'awaiting-deposit');
 assert.equal((await db.prepare('SELECT count(*) n FROM deposit_confirmations').first<{n:number}>())!.n,1);
 assert.equal((await db.prepare("SELECT count(*) n FROM calendar_allocations WHERE state='active'").first<{n:number}>())!.n,0);
});

test('actual D1 paid-first confirmation survives concurrent expiry; both admins competing direct collections always execute atomic remaining-balance cap',async t=>{
 const {db,port}=await isolated(t);const s=await setupCheckout(port,{selection:{kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:2}});
 const raw=completion([...s.provider.sessions.values()][0]!,'evt_paid_first',NOW+1000);
 assert.equal(await receiveStripeEvent(port,raw,NOW+1000),'processed');await s.move(NOW+72*3_600_000);
 await Promise.all([s.flow.run('REQUEST-A'),s.flow.run('REQUEST-A'),receiveStripeEvent(port,raw,s.clock())]);
 assert.equal((await db.prepare('SELECT business_state FROM inquiries').first<{business_state:string}>())!.business_state,'confirmed');
 assert.equal((await db.prepare("SELECT kind FROM calendar_allocations WHERE state='active'").first<{kind:string}>())!.kind,'reservation');
 const edit={approval:`${s.input.operation}-approval`,amount:15000,method:'cash',collected:NOW+1000};
 const outcomes=await Promise.all(['owner-fixture','admin-fixture'].map(actor=>recordBalance(port,'REQUEST-A',actor,{...edit,operation:crypto.randomUUID()},s.clock())));
 assert.equal(outcomes.filter(v=>v==='saved').length,1);assert.equal(outcomes.filter(v=>v==='stale').length,1);
 assert.equal((await balanceSummary(port,'REQUEST-A'))!.collected,15000);
 assert.equal(await recordBalance(port,'REQUEST-A','admin-fixture',{...edit,amount:7500,operation:crypto.randomUUID()},s.clock()),'saved');
 assert.equal((await balanceSummary(port,'REQUEST-A'))!.collected,22500);
 const plan=(await db.prepare(`EXPLAIN QUERY PLAN SELECT e.id FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id
   WHERE e.state='received' AND e.event_type='checkout.session.completed' AND d.checkout_id IS NOT NULL ORDER BY e.received_at,e.id LIMIT 1`).all()).results;
 assert.match(JSON.stringify(plan),/deposit_inbox_due/);assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE/);
 assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
