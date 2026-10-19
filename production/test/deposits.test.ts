import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { completion,paid } from './deposit-fixture.ts';
import { APPROVAL_NOW as NOW,APPROVAL_SECRET } from './approval-fixture.ts';
import { receiveStripeEvent,stripeWebhookRoute } from '../src/stripe-webhook.ts';
import { STRIPE_ENV } from './stripe-fixture.ts';
import { balanceEdit,balanceSummary,recordBalance } from '../src/balance.ts';
import { depositStatements,recoverDeposits } from '../src/deposits.ts';
import { saveWorkspaceEdit } from '../src/workspace-store.ts';
import { INITIAL_PRICES,createPriceVersion } from '../src/domain/quotes.ts';
import { customerRoute,customerCookie } from '../src/customer-http.ts';
import { exchangeCustomerLink,reconstructCustomerLink } from '../src/customer-access.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
const HOUR=3_600_000;
const selection={kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:2} as const;

test('one authenticated deposit credits full75 despite fees; frozen300 quote confirms once atomically, duplicate identities never add credit',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port,{selection});const quotes=f.db.prepare('SELECT * FROM quotes').all();
 const session=[...s.provider.sessions.values()][0]!;
 const raw=completion(session,'evt_paid',NOW+1000,{application_fee_amount:300,balance_transaction:{fee:300,net:7200}});
 assert.equal(await receiveStripeEvent(f.port,raw,NOW+1000),'processed');
 for(let n=0;n<5;n++)assert.equal(await receiveStripeEvent(f.port,n%2?completion(session,`evt_copy_${n}`,NOW+1000):raw,NOW+2000),'processed');
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'confirmed');
 assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE kind='reservation' AND state='active' AND expires_at IS NULL").get()!.n,1);
 assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,1);
 assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()!.n,1);
 assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-payment-confirmed' AND recipient_key='customer:REQUEST-A'").get()!.n,1);
 assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action='deposit.confirmed'").get()!.n,1);
 const summary=(await balanceSummary(f.port,'REQUEST-A'))!;assert.equal(summary.total_cents,30000);assert.equal(summary.balance_cents,22500);assert.equal(summary.deposit_paid,1);
 const rates=createPriceVersion('new-prices',{...INITIAL_PRICES.rates,base:{...INITIAL_PRICES.rates.base,bassHalf:99999}});
 await f.repositories.insertPriceVersion(rates,NOW+1000,'admin-fixture');assert.deepEqual(f.db.prepare('SELECT * FROM quotes').all(),quotes);
 f.db.exec("UPDATE outbox SET state='failed',exception_code='provider-unavailable' WHERE template='customer-payment-confirmed'");
 const version=f.db.prepare('SELECT version FROM inquiries').get()!.version as number;
 assert.equal(await saveWorkspaceEdit(f.port,'REQUEST-A','admin-fixture',{action:'archive',operation:crypto.randomUUID(),version,value:''},NOW+3000),'saved');
 await receiveStripeEvent(f.port,raw,NOW+4000);assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'confirmed');
 assert.equal(f.db.prepare('SELECT archived FROM inquiries').get()!.archived,1);assert.equal((await balanceSummary(f.port,'REQUEST-A'))!.deposit_paid,1);
 assert.equal(f.db.prepare("SELECT state FROM outbox WHERE template='customer-payment-confirmed'").get()!.state,'failed');
 await assert.rejects(async()=>f.port.prepare('UPDATE payments SET amount_cents=7200').run(),/immutable/);
 await assert.rejects(async()=>f.port.prepare('UPDATE quotes SET total_cents=99999').run(),/immutable/);
 await s.flow.run('REQUEST-A');assert.ok(!f.db.prepare('SELECT exception_code FROM checkout_lifecycles').get()!.exception_code);
});

test('success return, forged event, wrong amount/currency/identity cannot confirm; complete unpaid is visible pending until same payment becomes paid',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const session=[...s.provider.sessions.values()][0]!;
 assert.equal((await customerRoute(new Request('https://preview.example/private/payment/REQUEST-A?success=1'),{ASSETS:{fetch:async()=>new Response()},CUSTOMER_ACCESS_SECRET:APPROVAL_SECRET},f.port,NOW))!.status,404);
 const raw=completion(session,'evt_forged',NOW);assert.equal((await stripeWebhookRoute(new Request('https://preview.example/api/stripe/webhook',{method:'POST',body:raw,headers:{'Stripe-Signature':'t=1,v1=00'}}),{...STRIPE_ENV,DB:{} as D1Database},NOW))!.status,400);
 for(const [n,patch]of [{amount_total:7499},{amount_total:7800},{currency:'cad'},{id:'cs_test_foreign'},{payment_method_types:['us_bank_account']},{metadata:{...session.metadata as object,booking:'foreign'}}].entries())
  assert.equal(await receiveStripeEvent(f.port,completion(session,`evt_wrong_${n}`,NOW,patch),NOW),'failed');
 const pending=completion(session,'evt_pending',NOW,{payment_status:'unpaid',payment_intent:'pi_pending'});
 assert.equal(await receiveStripeEvent(f.port,pending,NOW),'failed');assert.equal(f.db.prepare('SELECT state FROM payments').get()!.state,'pending');
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'awaiting-deposit');
 assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'active');
 assert.equal((await balanceSummary(f.port,'REQUEST-A'))!.deposit_paid,0);
 assert.equal(await receiveStripeEvent(f.port,completion(session,'evt_pending_paid',NOW+1000,{payment_intent:'pi_pending'}),NOW+1000),'processed');
 assert.equal(f.db.prepare('SELECT state FROM payments').get()!.state,'succeeded');
 assert.equal(f.db.prepare("SELECT state FROM provider_events WHERE id='stripe-evt_pending'").get()!.state,'processed');
 assert.equal(await receiveStripeEvent(f.port,pending,NOW+2000),'processed');
 assert.equal(await receiveStripeEvent(f.port,completion(session,'evt_stale_unpaid',NOW,{payment_status:'unpaid',payment_intent:null}),NOW+2000),'processed');
 assert.equal(f.db.prepare("SELECT count(*) n FROM provider_events WHERE exception_code='payment-pending'").get()!.n,0);
});

test('dated occurrence, original current hold and both deadlines govern confirmation; rejected late money remains a receipt requiring review',async t=>{
 for(const scenario of ['delayed-valid','postdeadline','native-expired','released','cancelled','replaced','future','same-second']) {
  const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);let occurred=NOW+1000,received=occurred;
  if(scenario==='delayed-valid'){occurred=NOW+HOUR;received=NOW+72*HOUR+1000;}
  if(scenario==='postdeadline'){occurred=NOW+72*HOUR;received=occurred;}
  if(scenario==='native-expired'){occurred=NOW+25*HOUR;received=occurred;}
  if(scenario==='released')f.db.exec("UPDATE calendar_allocations SET state='released' WHERE kind='hold'");
  if(scenario==='cancelled')f.db.exec("UPDATE inquiries SET business_state='cancelled'");
  if(scenario==='replaced')f.db.exec(`INSERT INTO approvals SELECT 'replacement',inquiry_id,quote_id,2,approved_by,'replacement',start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at FROM approvals`);
  if(scenario==='future'){occurred=NOW+1000;received=NOW;}
  if(scenario==='same-second'){ // Original creation millisecond precision exceeds Stripe's second precision.
   f.db.exec('DROP TRIGGER approvals_immutable; DROP TRIGGER checkout_identity_immutable');
   f.db.exec('UPDATE approvals SET created_at=created_at+123; UPDATE checkout_attempts SET created_at=created_at+123,verified_at=verified_at+123');occurred=NOW;received=NOW+500;
  }
  const result=await paid(f.port,s,`evt_${scenario.replaceAll('-','_')}`,occurred,received);
  const valid=['delayed-valid','same-second'].includes(scenario);assert.equal(result.state,valid?'processed':'failed',scenario);
  assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()!.n,1,scenario);
  assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,valid?1:0,scenario);
  if(!valid)assert.equal(f.db.prepare('SELECT exception_code FROM provider_events').get()!.exception_code,'late-or-conflicting-payment',scenario);
 }
});

test('atomic outbox failure rolls back event, financial receipt, allocation and confirmation; retry collision cannot mutate committed state',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const raw=completion([...s.provider.sessions.values()][0]!,'evt_atomic',NOW);
 f.db.exec("CREATE TRIGGER fail_confirmation_mail BEFORE INSERT ON outbox WHEN NEW.template='customer-payment-confirmed' BEGIN SELECT RAISE(ABORT,'fixture outbox failure'); END");
 await assert.rejects(()=>receiveStripeEvent(f.port,raw,NOW),/outbox failure/);
 for(const table of ['provider_events','stripe_event_details','payments','deposit_confirmations'])assert.equal(f.db.prepare(`SELECT count(*) n FROM ${table}`).get()!.n,0);
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'awaiting-deposit');
 assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'active');
 f.db.exec('DROP TRIGGER fail_confirmation_mail');assert.equal(await receiveStripeEvent(f.port,raw,NOW),'processed');
 const before=f.db.prepare('SELECT * FROM inquiries').get();
 await assert.rejects(()=>receiveStripeEvent(f.port,raw+' ',NOW+1000));assert.deepEqual(f.db.prepare('SELECT * FROM inquiries').get(),before);
 // Same event or another event for the same payment may never replay business effects after later cancellation/new approval.
 f.db.exec("UPDATE inquiries SET business_state='cancelled'; UPDATE calendar_allocations SET state='released' WHERE kind='reservation'");
 await receiveStripeEvent(f.port,raw,NOW+1000);assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'cancelled');
 f.db.exec(`INSERT INTO approvals SELECT 'replacement',inquiry_id,quote_id,2,approved_by,'replacement',start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at FROM approvals;
  UPDATE inquiries SET business_state='awaiting-deposit'`);
 const count=f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-payment-confirmed'").get()!.n;
 await receiveStripeEvent(f.port,raw,NOW+2000);await f.port.batch(depositStatements(f.port,'stripe-evt_atomic',NOW+2000));
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'awaiting-deposit');
 assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE state='active'").get()!.n,0);
 assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-payment-confirmed'").get()!.n,count);
});

test('earlier-generation payment confirms original once; durable newer-attempt cleanup retries outage without touching reservation, additional paid money is exception',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const first=[...s.provider.sessions.values()][0]!;
 await s.move(NOW+25*HOUR);await s.flow.run('REQUEST-A');assert.equal(s.provider.sessions.size,2);
 assert.equal(await receiveStripeEvent(f.port,completion(first,'evt_earlier',NOW+HOUR),s.clock()),'processed');
 s.provider.outage();await s.flow.run('REQUEST-A');
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'confirmed');
 assert.equal(f.db.prepare("SELECT count(*) n FROM calendar_allocations WHERE kind='reservation' AND state='active'").get()!.n,1);
 assert.ok(f.db.prepare('SELECT next_check_at FROM checkout_lifecycles').get()!.next_check_at);
 s.provider.outage(false);await s.move(s.clock()+60000);await s.flow.recover();
 assert.equal([...s.provider.sessions.values()].at(-1)!.status,'expired');assert.equal(s.provider.sessions.size,2);
 assert.equal(f.db.prepare('SELECT next_check_at FROM checkout_lifecycles').get()!.next_check_at,null);
 const second=[...s.provider.sessions.values()].at(-1)!;
 assert.equal(await receiveStripeEvent(f.port,completion(second,'evt_extra',NOW+25*HOUR,{payment_intent:'pi_extra'}),s.clock()),'failed');
 assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()!.n,2);assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,1);
 assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-payment-confirmed'").get()!.n,1);
});

test('confirmed cleanup bounds uncertain historical backlog to three attempts and keeps visible due work until all are terminal',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const first=[...s.provider.sessions.values()][0]!;
 for(let generation=1;generation<=4;generation++) {
  const previous=[...s.provider.sessions.values()].at(-1)!;previous.status='expired';previous.url=null;
  await s.move(NOW+generation*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'payable');
 }
 assert.equal(s.provider.sessions.size,5);
 // Adversarial repair fixture: old terminal observations are now uncertain.
 // This does not bypass production confirmation or provider identity checks.
 f.db.exec("UPDATE checkout_attempts SET state='unknown' WHERE generation>1");
 for(const value of [...s.provider.sessions.values()].slice(1)){value.status='open';value.url='https://checkout.stripe.com/c/pay/synthetic';}
 assert.equal(await receiveStripeEvent(f.port,completion(first,'evt_backlog_cleanup',NOW+1000),s.clock()),'processed');
 const before=s.provider.calls.length;await s.flow.run('REQUEST-A');
 assert.ok(s.provider.calls.length-before<=9);
 assert.equal(f.db.prepare("SELECT count(*) n FROM checkout_attempts WHERE generation>1 AND state='expired'").get()!.n,3);
 assert.equal(f.db.prepare('SELECT exception_code FROM checkout_lifecycles').get()!.exception_code,'confirmed-checkout-cleanup-required');
 assert.ok(f.db.prepare('SELECT next_check_at FROM checkout_lifecycles').get()!.next_check_at);
 assert.equal(f.db.prepare("SELECT kind FROM calendar_allocations WHERE state='active'").get()!.kind,'reservation');
 await s.move(s.clock()+60000);await s.flow.recover();
 assert.equal(f.db.prepare("SELECT count(*) n FROM checkout_attempts WHERE generation>1 AND state='expired'").get()!.n,4);
 assert.ok(!f.db.prepare('SELECT exception_code FROM checkout_lifecycles').get()!.exception_code);
 assert.equal(f.db.prepare('SELECT next_check_at FROM checkout_lifecycles').get()!.next_check_at,null);
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'confirmed');
});

test('direct partial balances are actor/time/method audited offline only; atomic balance cap, exact decimals, retry and archive independence',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port,{selection});await paid(f.port,s);const calls=s.provider.calls.length;
 const edit={approval:`${s.input.operation}-approval`,operation:crypto.randomUUID(),amount:10000,method:'cash',collected:NOW};
 assert.equal(await recordBalance(f.port,'REQUEST-A','admin-fixture',edit,NOW),'saved');
 assert.equal(await recordBalance(f.port,'REQUEST-A','admin-fixture',edit,NOW+1000),'saved');
 assert.equal(await recordBalance(f.port,'REQUEST-A','owner-fixture',edit,NOW+1000),'conflict');
 assert.equal(await recordBalance(f.port,'REQUEST-A','owner-fixture',{...edit,operation:crypto.randomUUID(),amount:12501},NOW),'stale');
 const rest={...edit,operation:crypto.randomUUID(),amount:12500,method:'bank-transfer'};
 assert.equal(await recordBalance(f.port,'REQUEST-A','owner-fixture',rest,NOW),'saved');
 const summary=(await balanceSummary(f.port,'REQUEST-A'))!;assert.equal(summary.collected,22500);
 assert.equal(s.provider.calls.length,calls);assert.deepEqual(f.db.prepare("SELECT provider,provider_payment_id,provider_event_id,checkout_id FROM payments WHERE kind='balance'").all().map(r=>({...r})),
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

test('recovery drains a durable dated backlog one receipt per pass with exactly14 D1 queries and an indexed queue',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);
 for(const id of ['evt_backlog_a','evt_backlog_b','evt_backlog_c'])await paid(f.port,s,id);
 f.db.exec("UPDATE provider_events SET state='received',exception_code=NULL");
 // Count every production statement prepared and actually submitted to batch;
 // fixture setup/assertion queries are deliberately outside the measured port.
 let queries=0;let batches:number[]=[];
 const counted:AtomicDatabase={prepare:sql=>{queries++;return f.port.prepare(sql);},batch:async statements=>{batches.push(statements.length);return f.port.batch(statements);}};
 for(const remaining of [2,1,0]) {
  queries=0;batches=[];await recoverDeposits(counted,NOW+1000);
  assert.equal(queries,14);assert.deepEqual(batches,[13]);
  assert.equal(f.db.prepare("SELECT count(*) n FROM provider_events WHERE state='received'").get()!.n,remaining);
  assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,1);
 }
 queries=0;batches=[];await recoverDeposits(counted,NOW+1000);assert.equal(queries,1);assert.deepEqual(batches,[]);
 const plan=f.db.prepare("EXPLAIN QUERY PLAN SELECT e.id FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id WHERE e.state='received' AND e.event_type='checkout.session.completed' AND d.checkout_id IS NOT NULL ORDER BY e.received_at,e.id LIMIT 1").all();
 assert.match(JSON.stringify(plan),/deposit_inbox_due/);assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE/);
});
