import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { paid } from './deposit-fixture.ts';
import { APPROVAL_NOW as NOW,APPROVAL_SECRET } from './approval-fixture.ts';
import { balanceEdit,balanceSummary,recordBalance } from '../src/balance.ts';
import { customerRoute,customerCookie } from '../src/customer-http.ts';
import { exchangeCustomerLink,reconstructCustomerLink } from '../src/customer-access.ts';
const selection={kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:2} as const;

test('direct partial balances are actor/time/method audited offline only; atomic balance cap, exact decimals, retry and archive independence',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port,{selection});await paid(f.port,s);
 const edit={approval:`${s.input.operation}-approval`,operation:crypto.randomUUID(),amount:10000,method:'cash',collected:NOW};
 assert.equal(await recordBalance(f.port,'REQUEST-A','admin-fixture',edit,NOW),'saved');
 assert.equal(await recordBalance(f.port,'REQUEST-A','admin-fixture',edit,NOW+1000),'saved');
 assert.equal(await recordBalance(f.port,'REQUEST-A','owner-fixture',edit,NOW+1000),'conflict');
 assert.equal(await recordBalance(f.port,'REQUEST-A','owner-fixture',{...edit,operation:crypto.randomUUID(),amount:12501},NOW),'stale');
 const rest={...edit,operation:crypto.randomUUID(),amount:12500,method:'bank-transfer'};
 assert.equal(await recordBalance(f.port,'REQUEST-A','owner-fixture',rest,NOW),'saved');
 const summary=(await balanceSummary(f.port,'REQUEST-A'))!;assert.equal(summary.collected,22500);
 assert.deepEqual(f.db.prepare("SELECT provider,provider_payment_id,provider_event_id,checkout_id FROM payments WHERE kind='balance'").all().map(r=>({...r})),
  Array.from({length:2},()=>({provider:'manual',provider_payment_id:null,provider_event_id:null,checkout_id:null})));
 assert.equal(f.db.prepare('SELECT count(*) n FROM offline_collections').get()!.n,2);assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action='balance.offline-recorded'").get()!.n,2);
 assert.throws(()=>balanceEdit({approval:edit.approval,operation:crypto.randomUUID(),amount:'1e2',method:'cash',collected:'2026-10-19T07:00'},NOW));
 assert.equal(balanceEdit({approval:edit.approval,operation:crypto.randomUUID(),amount:'90071992547409.91',method:'cash',collected:'2026-10-19T07:00'},NOW).amount,Number.MAX_SAFE_INTEGER);
 f.db.exec("UPDATE administrators SET enabled=0 WHERE id='admin-fixture'");
 assert.equal(await recordBalance(f.port,'REQUEST-A','admin-fixture',{...edit,operation:crypto.randomUUID(),amount:1},NOW),'stale');
 await assert.rejects(async()=>f.port.prepare("UPDATE offline_collections SET method='check'").run(),/immutable/);
});

test('full-record customer sees confirmation, true current cancelled state and direct balance without provider/session details',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port,{selection});
 const issuance=f.db.prepare("SELECT l.id FROM customer_link_issuances l JOIN private_access p ON p.token_hash=l.token_hash WHERE p.scope='full-record'").get()!.id as string;
 const link=await reconstructCustomerLink(f.port,APPROVAL_SECRET,issuance,NOW);const session=await exchangeCustomerLink(f.port,link.split('#')[1]!,'REQUEST-A','full-record',NOW);
 const request=new Request('https://preview.invalid/private/full/REQUEST-A',{headers:{Cookie:customerCookie('full-record',session.token,3600)}});
 const env={ASSETS:{fetch:async()=>new Response()},CUSTOMER_ACCESS_SECRET:APPROVAL_SECRET};
 assert.match(await (await customerRoute(request,env,f.port,NOW))!.text(),/Deposit verification pending/);
 await paid(f.port,s);const html=await (await customerRoute(request,env,f.port,NOW))!.text();assert.match(html,/Reservation confirmed/);assert.match(html,/\$225\.00/);assert.doesNotMatch(html,/pi_deposit|cs_test_/);
 f.db.exec("UPDATE inquiries SET business_state='cancelled'");const cancelled=await (await customerRoute(request,env,f.port,NOW))!.text();assert.match(cancelled,/Trip state: cancelled/);assert.doesNotMatch(cancelled,/Reservation confirmed/);
});
