import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import { fixture } from './sqlite-fixture.ts';
import { seedApproval,approvalInput,APPROVAL_NOW as NOW,APPROVAL_SECRET } from './approval-fixture.ts';
import { phoneFields } from './phone-fixture.ts';
import { savePhoneDraft,confirmPhone } from '../src/phone.ts';
import { balanceSummary,recordBalance } from '../src/balance.ts';
import { saveWorkspaceEdit } from '../src/workspace-store.ts';
import { paymentSummary } from '../src/payment-view.ts';
import { customerRecord } from '../src/customer-view.ts';
import { approvedAccess,issueCustomerLink,exchangeCustomerLink } from '../src/customer-access.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { setupCheckout } from './checkout-fixture.ts';

test('both admins draft complete frozen quotes, only enabled Tyson confirms; full total due and offline provenance survive archive/retry',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,[]);
 for(const actor of ['owner-fixture','admin-fixture']) {
  const fields=phoneFields();const id=await savePhoneDraft(f.port,actor,fields,NOW);
  assert.equal(await savePhoneDraft(f.port,actor,fields,NOW+1000),id);
  await assert.rejects(()=>savePhoneDraft(f.port,actor,{...fields,name:'different'},NOW),/different phone/);
  assert.equal(f.db.prepare('SELECT total_cents FROM quotes WHERE inquiry_id=?').get(id)!.total_cents,37500);
  assert.equal(f.db.prepare('SELECT count(*) n FROM calendar_allocations').get()!.n,actor==='owner-fixture'?0:1);
  const input=approvalInput({deadline:0,start:NOW+(actor==='owner-fixture'?4:5)*86400000,end:NOW+(actor==='owner-fixture'?4:5)*86400000+3600000});
  await assert.rejects(()=>confirmPhone(f.port,id,'admin-fixture',input,NOW),e=>(e as {status:number}).status===403);
  await confirmPhone(f.port,id,'owner-fixture',input,NOW);await confirmPhone(f.port,id,'owner-fixture',input,NOW+1000);
  const summary=(await balanceSummary(f.port,id))!;assert.equal(summary.balance_cents,37500);assert.equal(summary.deposit_paid,0);assert.match(paymentSummary(summary),/phone arrangement/);assert.doesNotMatch(paymentSummary(summary),/verified \$75 deposit credited/);
  const collection={approval:summary.approval_id,operation:crypto.randomUUID(),amount:10000,method:'cash',collected:NOW};
  assert.equal(await recordBalance(f.port,id,'admin-fixture',collection,NOW),'saved');assert.equal(await recordBalance(f.port,id,'admin-fixture',collection,NOW),'saved');
  assert.equal((await balanceSummary(f.port,id))!.collected,10000);
  assert.equal(await saveWorkspaceEdit(f.port,id,'admin-fixture',{action:'archive',operation:crypto.randomUUID(),version:2,value:''},NOW),'saved');
  assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE inquiry_id=?").get(id)!.state,'active');
  f.db.prepare("UPDATE inquiries SET business_state='cancelled' WHERE id=?").run(id);
  await confirmPhone(f.port,id,'owner-fixture',input,NOW+2000);
  assert.equal(f.db.prepare('SELECT business_state FROM inquiries WHERE id=?').get(id)!.business_state,'cancelled');
 }
 assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,0);
 assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()!.n,0);assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-phone-confirmed'").get()!.n,2);assert.equal(f.db.prepare('SELECT count(*) n FROM private_access').get()!.n,0);
 assert.equal(f.db.prepare("SELECT count(*) n FROM payments WHERE provider='manual' AND checkout_id IS NULL AND provider_event_id IS NULL AND provider_payment_id IS NULL").get()!.n,2);
 assert.equal(f.db.prepare("SELECT count(*) n FROM budget_reservations WHERE state<>'settled'").get()!.n,0);
});

test('atomic overlap includes archived reservations and unresolved elapsed online holds; adjacent actual interval works',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,[]);const a=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);const b=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);
 const input=approvalInput({deadline:0});await confirmPhone(f.port,a,'owner-fixture',input,NOW);
 f.db.prepare('UPDATE inquiries SET archived=1 WHERE id=?').run(a);
 await assert.rejects(()=>confirmPhone(f.port,b,'owner-fixture',approvalInput({deadline:0}),NOW),/overlaps/);
 assert.equal(f.db.prepare("SELECT count(*) n FROM quotes WHERE inquiry_id=? AND stage='approval'").get(b)!.n,0);
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries WHERE id=?').get(b)!.business_state,'requested');
 await confirmPhone(f.port,b,'owner-fixture',approvalInput({deadline:0,start:input.end,end:input.end+1800000}),NOW);
 const c=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);
 f.db.prepare("INSERT INTO calendar_allocations(id,resource,inquiry_id,kind,state,start_at,end_at,expires_at,operation_key,created_by,created_at) VALUES('elapsed','tyson',?,'provisional','active',?,?,?,'elapsed','owner-fixture',?)").run(c,NOW+6*86400000,NOW+6*86400000+3600000,NOW+300000,NOW);
 for(const sql of localBudgetSql(NOW+600000,0).split(';').filter(s=>s.trim()))await f.port.prepare(sql).run();
 await assert.rejects(()=>confirmPhone(f.port,c,'owner-fixture',approvalInput({deadline:0,start:NOW+6*86400000,end:NOW+6*86400000+3600000}),NOW+600000),/overlaps/);
});

test('late audit failure rolls back entire phone confirmation and resource charges; current actor, rates/readiness and financial guards rechecked in batch',async t=>{
 for(const mutation of ['audit','actor','rates','readiness','payment','capacity']) {
  const f=fixture();t.after(f.close);await seedApproval(f.port,[]);const id=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);
  const before=f.db.prepare('SELECT used,reserved FROM usage_budgets ORDER BY id').all();
  const port:AtomicDatabase={prepare:s=>f.port.prepare(s),batch:async queries=>{
   if(mutation==='audit')f.db.exec("CREATE TRIGGER fail_phone BEFORE INSERT ON audit_entries WHEN NEW.action='phone.confirmed' BEGIN SELECT RAISE(ABORT,'late fixture failure'); END");
   if(mutation==='actor')f.db.exec("UPDATE administrators SET enabled=0 WHERE id='owner-fixture'");
   if(mutation==='rates')f.db.exec("UPDATE current_prices SET price_version_id=NULL; INSERT INTO price_versions(id,currency,rates_json,created_at) SELECT 'changed','USD',rates_json,created_at FROM price_versions LIMIT 1; UPDATE current_prices SET price_version_id='changed'");
   if(mutation==='readiness')f.db.exec("DELETE FROM current_service_readiness");
   if(mutation==='payment')f.db.prepare("INSERT INTO payments(id,inquiry_id,provider,environment,operation_key,kind,amount_cents,currency,state,occurred_at,received_at) VALUES('prior',?,'manual','preview','prior','balance',1,'USD','pending',?,?)").run(id,NOW,NOW);
   if(mutation==='capacity')f.db.exec("UPDATE usage_budgets SET state='paused' WHERE id='intake-storage'");
   return f.port.batch(queries);
  }};
  await assert.rejects(()=>confirmPhone(port,id,'owner-fixture',approvalInput({deadline:0}),NOW),mutation);
  assert.equal(f.db.prepare('SELECT count(*) n FROM approvals').get()!.n,0,mutation);assert.equal(f.db.prepare('SELECT count(*) n FROM calendar_allocations').get()!.n,0,mutation);
  assert.equal(f.db.prepare('SELECT count(*) n FROM quotes WHERE inquiry_id=?').get(id)!.n,1,mutation);
  assert.deepEqual(f.db.prepare('SELECT used,reserved FROM usage_budgets ORDER BY id').all(),before,mutation);
 }
});

test('validation, seasonal readiness and financial hold cannot be bypassed; partial offline sums cap full phone amount',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,[]);
 for(const patch of [{phone:''},{email:'bad'},{kind:'alien'},{species:'crappie'},{species:'white-bass-hybrids',duration:'full-day'},{partySize:'5'},{priceVersion:'old'}])await assert.rejects(()=>savePhoneDraft(f.port,'admin-fixture',phoneFields(patch),NOW));
 await assert.rejects(()=>savePhoneDraft(f.port,'missing',phoneFields(),NOW),e=>(e as {status:number}).status===403);
 const id=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);await confirmPhone(f.port,id,'owner-fixture',approvalInput({deadline:0}),NOW);
 const approval=(await balanceSummary(f.port,id))!.approval_id;
 const results=await Promise.all([20000,40000].map(amount=>recordBalance(f.port,id,'admin-fixture',{approval,operation:crypto.randomUUID(),amount,method:'check',collected:NOW},NOW)));
 assert.equal(results.filter(r=>r==='saved').length,1);assert.ok((await balanceSummary(f.port,id))!.collected<=37500);
 const online=fixture();t.after(online.close);await setupCheckout(online.port);await assert.rejects(()=>confirmPhone(online.port,'REQUEST-A','owner-fixture',approvalInput({deadline:0,version:3}),NOW));assert.equal(online.db.prepare("SELECT business_state FROM inquiries WHERE id='REQUEST-A'").get()!.business_state,'awaiting-deposit');assert.equal(online.db.prepare('SELECT count(*) n FROM checkout_attempts').get()?.n,1);
});

test('phone full-record reissue/exchange shows zero credit and full total with truthful mode labels',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,[]);const id=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);await confirmPhone(f.port,id,'owner-fixture',approvalInput({deadline:0}),NOW);
 const path=await issueCustomerLink(f.port,APPROVAL_SECRET,id,'full-record',crypto.randomUUID(),NOW,'admin-fixture');
 await assert.rejects(()=>issueCustomerLink(f.port,APPROVAL_SECRET,id,'payment-only',crypto.randomUUID(),NOW,'admin-fixture'));
 const access=await approvedAccess(f.port,id);assert.ok(access);const exchanged=await exchangeCustomerLink(f.port,path.split('#')[1]!,id,'full-record',NOW);assert.ok(exchanged);
 const html=await customerRecord('full-record',id,{...access,expires:NOW+86400000},'csrf',await balanceSummary(f.port,id)).text();
 assert.match(html,/Phone arrangement total before recorded collections<\/dt><dd>\$375\.00/);assert.match(html,/Verified deposit credit<\/dt><dd>\$0\.00/);assert.doesNotMatch(html,/verified \$75 deposit credited|Deposit verification pending/);
});

test('electronics phone draft preserves appointment notes, exact duration and full offline amount without deposit or payment access',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,[]);
 const fields=phoneFields({kind:'electronics',appointmentNotes:'Synthetic boat and Athens meeting notes'});
 for(const key of ['species','lake','duration','partySize','equipment','equipmentNotes'])delete fields[key];
 const id=await savePhoneDraft(f.port,'admin-fixture',fields,NOW);
 assert.match(f.db.prepare('SELECT details_json FROM inquiries WHERE id=?').get(id)!.details_json as string,/Athens meeting notes/);
 const input=approvalInput({selection:{kind:'electronics',location:'athens-area'},deadline:0,end:NOW+4*86400000+37*60000});
 await confirmPhone(f.port,id,'owner-fixture',input,NOW);
 const summary=(await balanceSummary(f.port,id))!;assert.equal(summary.total_cents,20000);assert.equal(summary.balance_cents,20000);assert.equal(summary.deposit_paid,0);
 assert.equal(f.db.prepare('SELECT end_at-start_at duration FROM approvals WHERE inquiry_id=?').get(id)!.duration,37*60000);
 assert.equal(await recordBalance(f.port,id,'admin-fixture',{approval:summary.approval_id,operation:crypto.randomUUID(),amount:20000,method:'bank-transfer',collected:NOW},NOW),'saved');
 assert.equal((await balanceSummary(f.port,id))!.collected,20000);assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,0);
 await assert.rejects(()=>issueCustomerLink(f.port,APPROVAL_SECRET,id,'payment-only',crypto.randomUUID(),NOW,'owner-fixture'));
});
