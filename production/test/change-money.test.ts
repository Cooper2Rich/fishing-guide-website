import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { moneySetup } from './change-money-fixture.ts';

import { APPROVAL_NOW as NOW } from './approval-fixture.ts';
import { submitChange } from '../src/changes.ts';
import { blocksFinancialDeletion,resolveChange } from '../src/change-money.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { seedChange } from './change-fixture.ts';
import type { StaffActor } from '../src/staff-auth.ts';
import { paymentSummary } from '../src/payment-view.ts';
import { balanceSummary,recordBalance } from '../src/balance.ts';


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
 assert.equal(g.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'cancelled');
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
