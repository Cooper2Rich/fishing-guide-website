import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { moneySetup } from './change-money-fixture.ts';

import { APPROVAL_NOW as NOW } from './approval-fixture.ts';
import { submitChange } from '../src/changes.ts';
import { blocksFinancialDeletion,resolveChange,progressRefund,refundResultStatements } from '../src/change-money.ts';
import { Stripe,STRIPE_VERSION } from '../src/stripe.ts';
import { STRIPE_CONFIG } from './stripe-fixture.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { setupCheckout } from './checkout-fixture.ts';
import { seedChange } from './change-fixture.ts';
import type { StaffActor } from '../src/staff-auth.ts';
import { completion } from './deposit-fixture.ts';
import { changeFinancialProgress } from '../src/change-view.ts';
import { changeMoneyRoute } from '../src/change-money-http.ts';
import { paymentSummary } from '../src/payment-view.ts';
import { balanceSummary,recordBalance } from '../src/balance.ts';

function provider(id:string,status='pending',before?:()=>Promise<void>,fail=false) {
 let calls=0;const keys:string[]=[];
 const stripe=new Stripe(STRIPE_CONFIG,async(_url,init)=>{calls++;keys.push(new Headers(init?.headers).get('Idempotency-Key')??'');await before?.();if(fail&&calls===1)throw new Error('lost response');return Response.json({id:'re_synthetic',object:'refund',payment_intent:'pi_deposit_fixture',amount:7500,currency:'usd',status,created:NOW/1000,metadata:{booking:'REQUEST-A',refund:id,environment:'preview'}});});
 return {stripe,calls:()=>calls,keys};
}
const refundEvent=(id:string,status:string,event='evt_refund')=>JSON.stringify({id:event,object:'event',livemode:false,api_version:STRIPE_VERSION,type:'refund.updated',created:NOW/1000,data:{object:{id:'re_synthetic',object:'refund',payment_intent:'pi_deposit_fixture',amount:7500,currency:'usd',status,created:NOW/1000,metadata:{booking:'REQUEST-A',refund:id,environment:'preview'}}}});

test('full refund claims one payment; recent enabled session enforced; pending operation is not completed refund; verified success never downgrades',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const r=await s.request();const edit=await s.edit(r.id,'refund');
 await assert.rejects(()=>resolveChange(f.port,'REQUEST-A',{...s.cooper,tokenHash:'e'.repeat(64)},edit,NOW));
 f.db.prepare('UPDATE sessions SET authenticated_at=? WHERE token_hash=?').run(NOW-600000,s.cooper.tokenHash);
 await assert.rejects(()=>resolveChange(f.port,'REQUEST-A',s.cooper,edit,NOW),e=>(e as {status:number}).status===428);
 const id=await resolveChange(f.port,'REQUEST-A',s.actor,edit,NOW);assert.equal(await resolveChange(f.port,'REQUEST-A',s.actor,edit,NOW),id);
 const p=provider(id);await progressRefund(f.port,p.stripe,id,NOW);assert.equal(f.db.prepare('SELECT state FROM refunds').get()!.state,'pending');assert.equal(f.db.prepare('SELECT state FROM credits').get()!.state,'refund-pending');
 assert.equal(JSON.parse(f.db.prepare("SELECT request_json FROM stripe_operations WHERE kind='refund-create'").get()!.request_json as string).body.includes('amount=7500'),true);
 assert.equal(await receiveStripeEvent(f.port,refundEvent(id,'succeeded'),NOW),'processed');
 await receiveStripeEvent(f.port,refundEvent(id,'pending','evt_stale'),NOW);await f.port.batch(refundResultStatements(f.port,id,{id:'re_synthetic',payment:'pi_deposit_fixture',status:'failed',created:NOW},NOW));
 assert.equal(f.db.prepare('SELECT state FROM refunds').get()!.state,'succeeded');assert.equal(f.db.prepare('SELECT state FROM credits').get()!.state,'refunded');assert.equal(f.db.prepare('SELECT count(*) n FROM refunds').get()!.n,1);
 assert.equal((await balanceSummary(f.port,'REQUEST-A'))!.deposit_paid,0);
 assert.match(await changeFinancialProgress(f.port,'REQUEST-A'),/Full \$75 refund verified succeeded/);assert.doesNotMatch(paymentSummary((await balanceSummary(f.port,'REQUEST-A'))!),/Deposit verification pending/);assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-refund-succeeded'").get()!.n,1);
});

test('webhook success before create response persists; wrong provider identity never consumes position; failed/unknown retries retain original provider key',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const r=await s.request();const id=await resolveChange(f.port,'REQUEST-A',s.actor,await s.edit(r.id,'refund'),NOW);
 const p=provider(id,'pending',async()=>{await receiveStripeEvent(f.port,refundEvent(id,'succeeded'),NOW);});await progressRefund(f.port,p.stripe,id,NOW);
 assert.equal(f.db.prepare('SELECT state FROM refunds').get()!.state,'succeeded');assert.equal(f.db.prepare('SELECT state FROM credits').get()!.state,'refunded');
 assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-refund-succeeded'").get()!.n,1);
 const wrong=refundEvent(id,'succeeded','evt_wrong').replace('pi_deposit_fixture','pi_wrong');assert.equal(await receiveStripeEvent(f.port,wrong,NOW),'failed');
 const g=fixture();t.after(g.close);const q=await moneySetup(g.port);const req=await q.request();const refund=await resolveChange(g.port,'REQUEST-A',q.actor,await q.edit(req.id,'refund'),NOW);const lost=provider(refund,'succeeded',undefined,true);
 await progressRefund(g.port,lost.stripe,refund,NOW);assert.equal(g.db.prepare('SELECT state FROM credits').get()!.state,'refund-pending');
 await progressRefund(g.port,lost.stripe,refund,NOW+60000);assert.equal(g.db.prepare('SELECT state FROM refunds').get()!.state,'succeeded');assert.equal(new Set(lost.keys).size,1);assert.equal(lost.calls(),2);
});

test('competing refund and transfer serialize; conflict rollback protects old slot; repeated transfers retain one payment/credit and original receipts',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const r=await s.request('reschedule');const move=await s.edit(r.id,'transfer');
 const originalBalance=(await balanceSummary(f.port,'REQUEST-A'))!;
 assert.equal(await recordBalance(f.port,'REQUEST-A',s.cooper.id,{approval:originalBalance.approval_id,operation:crypto.randomUUID(),amount:1000,method:'cash',collected:NOW},NOW),'saved');
 await assert.rejects(()=>resolveChange(f.port,'REQUEST-A',s.cooper,move,NOW));
 await f.port.prepare("INSERT INTO calendar_allocations(id,resource,kind,state,start_at,end_at,operation_key,created_by,created_at) VALUES('conflict','tyson','block','active',?,?,'conflict','owner-fixture',?)").bind(move.start,move.end,NOW).run();
 await assert.rejects(()=>resolveChange(f.port,'REQUEST-A',s.actor,move,NOW),/conflicts/);
 assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE inquiry_id='REQUEST-A' AND state='active'").get()!.n,1);
 f.db.prepare("UPDATE calendar_allocations SET state='released' WHERE id='conflict'").run();
 await resolveChange(f.port,'REQUEST-A',s.actor,move,NOW);
 for(let n=0;n<3;n++){const req=await s.request('reschedule');const next=await s.edit(req.id,'transfer');next.start+=n*86400000;next.end+=n*86400000;await resolveChange(f.port,'REQUEST-A',s.actor,next,NOW);}
 assert.equal(f.db.prepare('SELECT count(*) n FROM credits').get()!.n,1);assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,1);assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE inquiry_id='REQUEST-A' AND state='active'").get()!.n,1);
 const balance=(await balanceSummary(f.port,'REQUEST-A'))!;assert.equal(balance.deposit_paid,1);assert.equal(balance.balance_cents,balance.total_cents-7500);
 assert.match(paymentSummary({...balance,business_state:'completed'}),/Trip state: completed with the original verified/);assert.doesNotMatch(paymentSummary({...balance,business_state:'completed'}),/Reservation confirmed/);
 assert.equal(balance.collected,1000);assert.equal(await recordBalance(f.port,'REQUEST-A',s.cooper.id,{approval:balance.approval_id,operation:crypto.randomUUID(),amount:2000,method:'check',collected:NOW},NOW),'saved');
 assert.equal((await balanceSummary(f.port,'REQUEST-A'))!.collected,3000);
 assert.equal(await recordBalance(f.port,'REQUEST-A',s.cooper.id,{approval:balance.approval_id,operation:crypto.randomUUID(),amount:balance.balance_cents+1,method:'cash',collected:NOW},NOW),'stale');
 const guide=await s.request('guide-cancel','transfer');const refund=await s.edit(guide.id,'refund');const transfer=await s.edit(guide.id,'transfer');transfer.start+=20*86400000;transfer.end+=20*86400000;
 const outcomes=await Promise.allSettled([resolveChange(f.port,'REQUEST-A',s.actor,refund,NOW),resolveChange(f.port,'REQUEST-A',s.actor,transfer,NOW)]);assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(await blocksFinancialDeletion(f.port,'REQUEST-A'),true);
});

test('guide cancellation without agreed date releases slot but retains refundable credit; previous guide cannot exempt replacement',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const original=f.db.prepare('SELECT * FROM deposit_confirmations').get();
 const guide=await s.request('guide-cancel');await resolveChange(f.port,'REQUEST-A',s.actor,await s.edit(guide.id,'retain'),NOW);
 assert.equal(f.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'cancelled');assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE inquiry_id='REQUEST-A' AND state='active'").get()!.n,0);assert.equal(await blocksFinancialDeletion(f.port,'REQUEST-A'),true);
 const choice=await s.request('reschedule','transfer');const move=await s.edit(choice.id,'transfer');await resolveChange(f.port,'REQUEST-A',s.actor,move,NOW);assert.deepEqual(f.db.prepare('SELECT * FROM deposit_confirmations').get(),original);
 // New approval, new cutoff: old guide witness must not authorize a late refund.
 const start=move.start;f.db.prepare('UPDATE sessions SET created_at=?,authenticated_at=?,last_seen_at=?,expires_at=?').run(start-1000,start-1000,start-1000,start+100000);f.db.exec(localBudgetSql(start-1000,0));
 const current=f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version;
 const late=await submitChange(f.port,'REQUEST-A',{kind:'staff',id:s.actor.id},{operation:crypto.randomUUID(),approval:`resolve:${move.operation}-approval`,version:String(current),kind:'cancel',reason:'late customer request',received:'2026-10-27T06:59:59-05:00',choice:'undecided'},start-1000);
 const lateEdit=await s.edit(late.id,'refund');await assert.rejects(()=>resolveChange(f.port,'REQUEST-A',s.actor,lateEdit,start-1000),/policy/);
});

test('retained guide credit can be refunded after the cancelled start; unverified payable attempts retain slot',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const guide=await s.request('guide-cancel');await resolveChange(f.port,'REQUEST-A',s.actor,await s.edit(guide.id,'retain'),NOW);
 const later=NOW+5*86400000;f.db.prepare('UPDATE sessions SET created_at=?,authenticated_at=?,last_seen_at=?,expires_at=?').run(later,later,later,later+28800000);f.db.exec(localBudgetSql(later,0));
 const a=f.db.prepare("SELECT id FROM approvals WHERE inquiry_id='REQUEST-A' ORDER BY revision DESC LIMIT 1").get()!.id as string;const version=f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version;
 const choice=await submitChange(f.port,'REQUEST-A',{kind:'staff',id:s.actor.id},{operation:crypto.randomUUID(),approval:a,version:String(version),kind:'cancel',reason:'Customer chooses refund after old start',received:'2026-10-24T07:00:00-05:00',choice:'refund'},later);
 assert.equal(choice.eligibility_decision,'guide-choice');await resolveChange(f.port,'REQUEST-A',s.actor,await s.edit(choice.id,'refund'),later);assert.equal(f.db.prepare('SELECT state FROM credits').get()!.state,'refund-pending');
 const g=fixture();t.after(g.close);const q=await moneySetup(g.port);const req=await q.request();g.db.prepare("UPDATE checkout_attempts SET state='unknown',verified_at=NULL").run();
 await assert.rejects(async()=>resolveChange(g.port,'REQUEST-A',q.actor,await q.edit(req.id,'refund'),NOW));assert.equal(g.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE inquiry_id='REQUEST-A' AND state='active'").get()!.n,1);assert.equal(g.db.prepare('SELECT count(*) n FROM refunds').get()!.n,0);
});

test('phone cancellation has zero Stripe credit; verified terminal-unpaid cancellation is safe and late money cannot resurrect a slot',async t=>{
 const f=fixture();t.after(f.close);const s=await seedChange(f.port);const actor:StaffActor={id:'owner-fixture',role:'tyson',tokenHash:'d'.repeat(64),csrf:'a'.repeat(64),authenticatedAt:NOW};
 await f.port.prepare(`INSERT INTO sessions(token_hash,administrator_id,csrf_hash,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,'owner-fixture',?,?,?,?,?)`).bind(actor.tokenHash,'a'.repeat(64),NOW,NOW,NOW,NOW+28800000).run();
 const r=await submitChange(f.port,s.id,{kind:'staff',id:actor.id},s.fields({received:'2026-10-19T07:00:00-05:00'}),NOW);
 const edit={operation:crypto.randomUUID(),request:r.id,approval:s.approval,version:2,action:'refund' as const,start:0,end:0};await assert.rejects(()=>resolveChange(f.port,s.id,actor,edit,NOW),/No verified/);await resolveChange(f.port,s.id,actor,{...edit,operation:crypto.randomUUID(),action:'cancel'},NOW);
 assert.equal(f.db.prepare('SELECT count(*) n FROM credits').get()!.n,0);assert.equal((await balanceSummary(f.port,s.id))!.deposit_paid,0);
 const g=fixture();t.after(g.close);const q=await setupCheckout(g.port);await g.port.prepare(`INSERT INTO sessions(token_hash,administrator_id,csrf_hash,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,'owner-fixture',?,?,?,?,?)`).bind(actor.tokenHash,'a'.repeat(64),NOW,NOW,NOW,NOW+28800000).run();
 const approval=`${q.input.operation}-approval`;const i=g.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!;
 const req=await submitChange(g.port,'REQUEST-A',{kind:'staff',id:actor.id},{operation:crypto.randomUUID(),approval,version:String(i.version),kind:'cancel',received:'2026-10-19T07:00:00-05:00',reason:'unpaid cancellation'},NOW);
 const cancel={...edit,operation:crypto.randomUUID(),request:req.id,approval,version:Number(i.version),action:'cancel' as const};await assert.rejects(()=>resolveChange(g.port,'REQUEST-A',actor,cancel,NOW));
 g.db.prepare("UPDATE checkout_attempts SET state='expired',verified_at=?").run(NOW);await resolveChange(g.port,'REQUEST-A',actor,cancel,NOW);
 const session=[...q.provider.sessions.values()][0]!;assert.equal(await receiveStripeEvent(g.port,completion(session,'evt_after_cancel',NOW),NOW),'failed');assert.equal(g.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'cancelled');assert.equal(g.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,0);assert.equal(await blocksFinancialDeletion(g.port,'REQUEST-A'),true);
});

test('delayed genuine before-start guide receipt reverses forfeiture after an earlier transfer, using the same original payment',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const initial=await s.request('reschedule');const move=await s.edit(initial.id,'transfer');await resolveChange(f.port,'REQUEST-A',s.actor,move,NOW);
 const now=NOW+7*86400000;f.db.prepare('UPDATE sessions SET created_at=?,authenticated_at=?,last_seen_at=?,expires_at=?').run(now,now,now,now+28800000);f.db.exec(localBudgetSql(now,0));
 const approval=`resolve:${move.operation}-approval`;const version=f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version;
 const receipt=await submitChange(f.port,'REQUEST-A',{kind:'staff',id:s.actor.id},{operation:crypto.randomUUID(),approval,version:String(version),kind:'cancel',reason:'customer inside 48 hours',received:'2026-10-26T07:00:00-05:00'},now);
 await resolveChange(f.port,'REQUEST-A',s.actor,await s.edit(receipt.id,'cancel'),now);assert.equal(f.db.prepare('SELECT forfeited_at FROM credits').get()!.forfeited_at,now);
 const entry=NOW+9*86400000;f.db.prepare('UPDATE sessions SET created_at=?,authenticated_at=?,last_seen_at=?,expires_at=?').run(entry,entry,entry,entry+28800000);f.db.exec(localBudgetSql(entry,0));
 const current=f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version;
 const guide=await submitChange(f.port,'REQUEST-A',{kind:'staff',id:s.actor.id},{operation:crypto.randomUUID(),approval,version:String(current),kind:'guide-cancel',reason:'Delayed entry of Tyson actual before-start cancellation',received:'2026-10-26T07:00:00-05:00',choice:'refund'},entry);
 await resolveChange(f.port,'REQUEST-A',s.actor,await s.edit(guide.id,'refund'),entry);assert.equal(f.db.prepare('SELECT forfeited_at FROM credits').get()!.forfeited_at,null);assert.equal(f.db.prepare('SELECT state FROM credits').get()!.state,'refund-pending');
});


test('confirmed unpaid cancellation closes the provider without creating a replacement',async t=>{
 for(const alreadyExpired of [false,true]) {
  const f=fixture();t.after(f.close);const q=await setupCheckout(f.port);
  const actor:StaffActor={id:'owner-fixture',role:'tyson',tokenHash:'a'.repeat(64),csrf:'b'.repeat(64),authenticatedAt:NOW};
  await f.port.prepare("INSERT INTO sessions(token_hash,administrator_id,csrf_hash,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,'owner-fixture',?,?,?,?,?)").bind(actor.tokenHash,actor.csrf,NOW,NOW,NOW,NOW+28800000).run();
  if(alreadyExpired) {const native=[...q.provider.sessions.values()][0]!;native.status='expired';native.url=null;}
  const approval=f.db.prepare("SELECT id FROM approvals WHERE inquiry_id='REQUEST-A'").get()!.id as string;
  const version=Number(f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version);
  const req=await submitChange(f.port,'REQUEST-A',{kind:'staff',id:actor.id},{operation:crypto.randomUUID(),approval,version:String(version),kind:'cancel',received:'2026-10-19T07:00:00-05:00',reason:'Cancel unpaid approved trip'},NOW);
  const fields={operation:crypto.randomUUID(),request:req.id,approval,version:String(f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version),action:'cancel',confirmed:'yes'};
  const result=await changeMoneyRoute(new Request('https://preview.example.test/guide/requests/REQUEST-A/changes/resolve',{method:'POST'}),f.port,q.provider.stripe,actor,'REQUEST-A',fields,NOW,'',(_title,body,status=200)=>new Response(body,{status}),q.clock);
  assert.equal(result.status,303);
  assert.equal(f.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'cancelled');
  assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()!.n,1);
  assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE state='active'").get()!.n,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()!.n,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM refunds').get()!.n,0);
  assert.equal(q.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').length,1);
  const callCount=q.provider.calls.length;
  const repeat=await changeMoneyRoute(new Request('https://preview.example.test/guide/requests/REQUEST-A/changes/resolve',{method:'POST'}),f.port,q.provider.stripe,actor,'REQUEST-A',fields,NOW,'',(_title,body,status=200)=>new Response(body,{status}),q.clock);
  assert.equal(repeat.status,303);assert.equal(q.provider.calls.length,callCount);
 }
});


test('unpaid cancellation keeps capacity for unknown, busy, stale and paid races',async t=>{
 async function scenario() {
  const f=fixture();t.after(f.close);const q=await setupCheckout(f.port);
  const actor:StaffActor={id:'owner-fixture',role:'tyson',tokenHash:'a'.repeat(64),csrf:'b'.repeat(64),authenticatedAt:NOW};
  await f.port.prepare("INSERT INTO sessions(token_hash,administrator_id,csrf_hash,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,'owner-fixture',?,?,?,?,?)").bind(actor.tokenHash,actor.csrf,NOW,NOW,NOW,NOW+28800000).run();
  const approval=f.db.prepare("SELECT id FROM approvals WHERE inquiry_id='REQUEST-A'").get()!.id as string;
  const req=await submitChange(f.port,'REQUEST-A',{kind:'staff',id:actor.id},{operation:crypto.randomUUID(),approval,version:String(f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version),kind:'cancel',received:'2026-10-19T07:00:00-05:00',reason:'Cancel unpaid approved trip'},NOW);
  const fields={operation:crypto.randomUUID(),request:req.id,approval,version:String(f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version),action:'cancel',confirmed:'yes'};
  const run=(selected=actor)=>changeMoneyRoute(new Request('https://preview.example.test/guide/requests/REQUEST-A/changes/resolve',{method:'POST'}),f.port,q.provider.stripe,selected,'REQUEST-A',fields,q.clock(),'',(_title,body,status=200)=>new Response(body,{status}),q.clock);
  const retained=()=>{assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE state='active'").get()!.n,1);assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()!.n,1);assert.equal(f.db.prepare('SELECT count(*) n FROM change_operations').get()!.n,0);};
  return {f,q,actor,fields,run,retained};
 }
 await t.test('provider unknown cannot release or renew',async()=>{
  const s=await scenario();s.q.provider.outage();assert.equal((await s.run()).status,503);s.retained();assert.equal(s.f.db.prepare('SELECT count(*) n FROM payments').get()!.n,0);
 });
 await t.test('stale version and unauthorized administrator never call provider',async()=>{
  const s=await scenario();s.fields.version='0';const calls=s.q.provider.calls.length;assert.equal((await s.run()).status,409);s.retained();assert.equal(s.q.provider.calls.length,calls);
  s.fields.version=String(s.f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version);
  const cooper:StaffActor={...s.actor,id:'admin-fixture',role:'cooper',tokenHash:'c'.repeat(64)};
  await s.f.port.prepare("INSERT INTO sessions(token_hash,administrator_id,csrf_hash,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,'admin-fixture',?,?,?,?,?)").bind(cooper.tokenHash,cooper.csrf,NOW,NOW,NOW,NOW+28800000).run();
  await assert.rejects(()=>s.run(cooper),e=>(e as {status:number}).status===403);s.retained();assert.equal(s.q.provider.calls.length,calls);
 });
 await t.test('competing lifecycle lease cannot authorize cancellation',async()=>{
  const s=await scenario();let release!:()=>void;let entered!:()=>void;const wait=new Promise<void>(r=>{release=r;});const ready=new Promise<void>(r=>{entered=r;});s.q.provider.retrieved(async()=>{entered();await wait;});
  const running=s.q.flow.run('REQUEST-A');await ready;
  try {assert.equal((await s.run()).status,503);s.retained();}finally{release();await running;}
 });
 await t.test('lease expiry during provider latency retains the slot until a fresh retry',async()=>{
  const s=await scenario();s.q.provider.expiring(async()=>{await s.q.move(NOW+91000);});
  assert.equal((await s.run()).status,503);s.retained();assert.equal(s.f.db.prepare('SELECT state FROM checkout_attempts').get()!.state,'open');
  s.q.provider.expiring(async()=>{});assert.equal((await s.run()).status,303);assert.equal(s.f.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'cancelled');assert.equal(s.q.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').length,1);
 });
 await t.test('native paid observation and delayed event preserve one confirmed slot',async()=>{
  const s=await scenario();const native=[...s.q.provider.sessions.values()][0]!;
  s.q.provider.expiring(async()=>{native.status='complete';native.payment_status='paid';native.payment_intent='pi_cancel_winner';});
  assert.equal((await s.run()).status,503);s.retained();assert.equal(s.f.db.prepare('SELECT state FROM checkout_attempts').get()!.state,'paid');assert.equal(s.f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,0);
  const event=completion(native,'evt_cancel_delayed',NOW);assert.equal(await receiveStripeEvent(s.f.port,event,NOW),'processed');await receiveStripeEvent(s.f.port,event,NOW);
  assert.equal(s.f.db.prepare('SELECT count(*) n FROM payments').get()!.n,1);assert.equal(s.f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,1);assert.equal(s.f.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'confirmed');assert.equal(s.f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE state='active'").get()!.n,1);
 });
});
