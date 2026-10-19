import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { Approvals } from '../src/approval.ts';
import { APPROVAL_NOW as NOW, APPROVAL_SECRET, approvalInput } from './approval-fixture.ts';
import { reconstructCustomerLink, exchangeCustomerLink, customerSession, customerCsrf } from '../src/customer-access.ts';
import { customerRoute, customerCookie } from '../src/customer-http.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import { STRIPE_VERSION, Stripe } from '../src/stripe.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { INITIAL_PRICES, createPriceVersion } from '../src/domain/quotes.ts';
const HOUR=3_600_000;
test('72h canonical link reaches day2/day3; final preparation expires old before create and reuses last30min without quote/deadline/mail reset',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);
 const quotes=f.db.prepare('SELECT * FROM quotes').all();
 await s.move(NOW+25*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'payable');assert.equal(s.provider.sessions.size,2);
 assert.equal(await reconstructCustomerLink(f.port,APPROVAL_SECRET,(f.db.prepare("SELECT l.id FROM customer_link_issuances l JOIN private_access p ON p.token_hash=l.token_hash WHERE p.scope='payment-only'").get()!.id as string),s.clock()),s.link);
 await s.move(NOW+48*HOUR+15*60000);s.provider.loseExpiry();
 const calls=s.provider.calls.length;assert.equal((await s.flow.run('REQUEST-A')).state,'payable');assert.equal(s.provider.sessions.size,3);
 const final=f.db.prepare('SELECT * FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get()!;
 assert.equal(final.native_expires_at,NOW+72*HOUR);assert.equal(final.generation,3);
 assert.ok(s.provider.calls.slice(calls).findIndex(c=>c.path.endsWith('/expire'))<s.provider.calls.slice(calls).findIndex(c=>c.path==='/v1/checkout/sessions'));
 assert.equal(f.db.prepare("SELECT state FROM stripe_operations WHERE kind='checkout-expire'").get()!.state,'succeeded');
 await s.move(NOW+72*HOUR-29*60000);assert.equal((await s.flow.run('REQUEST-A')).state,'payable');assert.equal(s.provider.sessions.size,3);
 assert.deepEqual(f.db.prepare('SELECT * FROM approvals').get(),s.original);assert.deepEqual(f.db.prepare('SELECT * FROM quotes').all(),quotes);
 assert.equal(f.db.prepare('SELECT count(*) n FROM outbox').get()!.n,1);assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'active');
 await s.move(NOW+72*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'expired');assert.equal(s.provider.sessions.size,3);
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'expired-unpaid');
 assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'released');
 assert.equal(f.db.prepare("SELECT revoked_at FROM private_access WHERE scope='payment-only'").get()!.revoked_at,s.clock());
 assert.equal((await s.flow.run('REQUEST-A')).state,'expired');
});
test('concurrent visits serialize before provider dispatch; lost create replays exact key/body even after native expiry',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+25*HOUR);s.provider.lose();
 const outcomes=await Promise.all(Array.from({length:6},()=>s.flow.run('REQUEST-A')));
 assert.ok(outcomes.some(o=>o.state==='busy'));assert.equal(s.provider.sessions.size,2);
 const creates=s.provider.calls.filter(c=>c.path==='/v1/checkout/sessions');assert.equal(creates.length,2);
 await s.move(NOW+25*HOUR+60000);assert.equal((await s.flow.run('REQUEST-A')).state,'payable');
 assert.deepEqual(s.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').at(-1),creates.at(-1));
 assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()!.n,2);
});
test('complete unpaid, paid or unknown current provider state never creates replacement or releases elapsed capacity',async t=>{
 for(const mode of ['complete','paid','unknown']) {
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+48*HOUR+15*60000);
 const first=[...s.provider.sessions.values()][0]!;
 if(mode==='unknown') s.provider.outage();else {first.status='complete';if(mode==='paid'){first.payment_status='paid';first.payment_intent='pi_fixture';}}
 assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');assert.equal(s.provider.sessions.size,1);
 await s.move(NOW+72*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');
 assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'active');
 assert.ok(f.db.prepare('SELECT exception_code FROM checkout_lifecycles').get()!.exception_code);
 }
});
test('payment wins an expiry race; expiry error never licenses replacement',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+25*HOUR);await s.flow.run('REQUEST-A');
 await s.move(NOW+48*HOUR+15*60000);s.provider.expiring(async()=>{const session=[...s.provider.sessions.values()].at(-1)!;session.status='complete';session.payment_status='paid';session.payment_intent='pi_race';});
 assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');assert.equal(s.provider.sessions.size,2);
 assert.equal(f.db.prepare('SELECT state FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get()!.state,'paid');
 assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'active');
});
test('early expiry inbox affects attempt only; late/duplicate/conflicting verified facts stay visible without resurrecting expired state',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const first=[...s.provider.sessions.values()][0]!;
 first.status='expired';first.url=null;
 const event=(id:string,type:string,occurred:number)=>JSON.stringify({id,object:'event',livemode:false,api_version:STRIPE_VERSION,type,created:Math.floor(occurred/1000),data:{object:{...first}}});
 const early=event('evt_early','checkout.session.expired',NOW+HOUR);await receiveStripeEvent(f.port,early,NOW+HOUR);
 await s.move(NOW+HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'payable');assert.equal(s.provider.sessions.size,2);
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'awaiting-deposit');
 await s.move(NOW+72*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'expired');
 first.status='complete';first.payment_status='paid';first.payment_intent='pi_late';
 const late=event('evt_late','checkout.session.completed',NOW+72*HOUR-1000);
 assert.equal(await receiveStripeEvent(f.port,late,s.clock()),'failed');assert.equal(await receiveStripeEvent(f.port,late,s.clock()),'failed');
 assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');
 assert.equal(f.db.prepare('SELECT exception_code FROM checkout_lifecycles').get()!.exception_code,'late-or-conflicting-payment');
 assert.equal(f.db.prepare("SELECT count(*) n FROM provider_events WHERE provider_event_id='evt_late'").get()!.n,1);
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'expired-unpaid');assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'released');
 assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()!.n,1);
 assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,0);
});
test('one-minute recovery proactively prepares final; missing last30min never creates too-short native attempt',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+48*HOUR+15*60000);await s.flow.recover();
 assert.equal(s.provider.sessions.size,2);assert.equal(f.db.prepare('SELECT native_expires_at FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get()!.native_expires_at,NOW+72*HOUR);
 const g=fixture();t.after(g.close);const missing=await setupCheckout(g.port);await missing.move(NOW+72*HOUR-29*60000);
 assert.equal((await missing.flow.run('REQUEST-A')).state,'unavailable');assert.equal(missing.provider.sessions.size,1);
 assert.equal(g.db.prepare('SELECT exception_code FROM checkout_lifecycles').get()!.exception_code,'final-attempt-unavailable');
});
test('customer GET/HEAD are read-only; only same-origin scoped session+CSRF POST can hand off to Stripe; disabled fallback',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const session=await exchangeCustomerLink(f.port,s.link.split('#')[1]!,'REQUEST-A','payment-only',NOW);
 const env={CUSTOMER_ACCESS_SECRET:APPROVAL_SECRET,ASSETS:{fetch:async()=>new Response()}};
 const path='https://preview.example/private/payment/REQUEST-A';const cookie=customerCookie('payment-only',session.token,3600);
 const call=(method:string,suffix='',fields:Record<string,string>={},origin='https://preview.example')=>customerRoute(new Request(path+suffix,{method,headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},...(method==='POST'?{body:new URLSearchParams(fields)}:{})}),env,f.port,NOW,s.provider.stripe,()=>NOW);
 const calls=s.provider.calls.length;
 for(const method of ['GET','HEAD']) assert.equal((await call(method))!.status,200);
 assert.equal(s.provider.calls.length,calls);assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_lifecycles').get()!.n,1);
 assert.equal((await call('POST','/pay',{csrf:'forged'}))!.status,404);
 const csrf=await customerCsrf(APPROVAL_SECRET,session.token);
 assert.equal((await call('POST','/pay',{csrf},'https://foreign.example'))!.status,404);
 const response=(await call('POST','/pay',{csrf}))!;assert.equal(response.status,303);assert.match(response.headers.get('Location')!,/^https:\/\/checkout.stripe.com\//);
 assert.ok(await customerSession(f.port,session.token,'REQUEST-A','payment-only',NOW));
 const disabled=await customerRoute(new Request(path,{headers:{Cookie:cookie}}),env,f.port,NOW,new Stripe(null),()=>NOW);
 assert.match(await disabled!.text(),/Online payment is not available/);
});
test('cancellation during provider creation expires the orphan and never returns its URL',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+25*HOUR);
 s.provider.created(async()=>{await f.port.prepare("UPDATE inquiries SET business_state='cancelled',version=version+1 WHERE id='REQUEST-A'").run();});
 assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');
 assert.equal([...s.provider.sessions.values()].at(-1)!.status,'expired');
 assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'cancelled');
 assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-approved-deposit'").get()!.n,1);
});
test('a reclaimed lifecycle lease fences stale completion and recovers the SAME reserved generation and key',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+25*HOUR);let once=true;
 s.provider.created(async()=>{if(!once)return;once=false;await s.move(s.clock()+91_000);assert.equal((await s.flow.run('REQUEST-A')).state,'payable');});
 assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');
 const creates=s.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').slice(1);assert.equal(creates.length,2);assert.deepEqual(creates[0],creates[1]);
 assert.equal(s.provider.sessions.size,2);assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()!.n,2);
 assert.equal(f.db.prepare('SELECT state FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get()!.state,'open');
});
test('lost final create recovers cached key after original deadline; >=24h unknown never dispatches a new key or frees capacity',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+48*HOUR+15*60000);s.provider.lose();
 assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');const original=s.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').at(-1);
 await s.move(NOW+72*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'expired');
 assert.deepEqual(s.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').at(-1),original);
 const g=fixture();t.after(g.close);const old=await setupCheckout(g.port);await old.move(NOW+25*HOUR);old.provider.lose();await old.flow.run('REQUEST-A');
 const calls=old.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').length;
 await old.move(NOW+49*HOUR);assert.equal((await old.flow.run('REQUEST-A')).state,'unavailable');
 assert.equal(old.provider.calls.filter(c=>c.path==='/v1/checkout/sessions').length,calls);
 assert.equal(g.db.prepare("SELECT state FROM calendar_allocations WHERE kind='hold'").get()!.state,'active');
 assert.equal(g.db.prepare("SELECT state FROM stripe_operations WHERE kind='checkout-create' ORDER BY created_at DESC LIMIT 1").get()!.state,'reconcile');
});
test('new authorized preparation uses inquiry-wide generation; old event wakes latest only and cannot starve minute queue',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);
 await s.move(NOW+72*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'expired');
 // Model the later authorizing flow returning an expired request for a NEW
 // Tyson review. US-015 itself supplies no reset/reapproval UI or endpoint.
 await f.port.prepare("UPDATE inquiries SET business_state='requested',version=version+1 WHERE id='REQUEST-A'").run();
 const version=f.db.prepare('SELECT version FROM inquiries').get()!.version as number;
 const input=approvalInput({version,deadline:s.clock()+HOUR,start:s.clock()+4*HOUR,end:s.clock()+5*HOUR});
 assert.equal(await new Approvals(f.port,s.provider.stripe,APPROVAL_SECRET,s.clock).approve('REQUEST-A','owner-fixture',input),'approved');
 assert.equal(f.db.prepare('SELECT generation FROM checkout_attempts ORDER BY generation DESC LIMIT 1').get()!.generation,2);
 const first=[...s.provider.sessions.values()][0]!;first.status='complete';first.payment_status='paid';first.payment_intent='pi_old_approval';
 await receiveStripeEvent(f.port,JSON.stringify({id:'evt_old_approval',object:'event',livemode:false,api_version:STRIPE_VERSION,type:'checkout.session.completed',created:Math.floor(s.clock()/1000),data:{object:first}}),s.clock());
 const queued=f.db.prepare('SELECT approval_id,next_check_at FROM checkout_lifecycles ORDER BY updated_at,approval_id').all();
 assert.equal(queued.filter(q=>q.next_check_at!==null).length,1);
 await s.flow.recover();
 assert.equal(f.db.prepare('SELECT exception_code FROM checkout_lifecycles WHERE approval_id=?').get(`${input.operation}-approval`)!.exception_code,'payment-review-required');
 assert.equal(f.db.prepare('SELECT next_check_at FROM checkout_lifecycles WHERE approval_id=?').get(`${s.input.operation}-approval`)!.next_check_at,null);
 assert.match(JSON.stringify(f.db.prepare('EXPLAIN QUERY PLAN SELECT inquiry_id FROM checkout_lifecycles WHERE next_check_at<=? ORDER BY next_check_at,approval_id LIMIT 3').all(s.clock())),/checkout_lifecycle_due/);
});
test('old in-flight reconciliation retires its due row when a newer approval wins, even if an old event wakes concurrently',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);let once=true;
 s.provider.retrieved(async()=>{
   if(!once)return;once=false;
   // A synthetic later authorization transaction wins while the old provider
   // read is outstanding. Immutable old financial records remain intact.
   await f.port.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at)
     SELECT 'new-approval',inquiry_id,quote_id,2,approved_by,'new-approval',start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at FROM approvals`).run();
   const session=[...s.provider.sessions.values()][0]!;session.status='expired';session.url=null;
   await receiveStripeEvent(f.port,JSON.stringify({id:'evt_wake_during_old',object:'event',livemode:false,api_version:STRIPE_VERSION,type:'checkout.session.expired',created:Math.floor(NOW/1000),data:{object:session}}),NOW);
 });
 assert.equal((await s.flow.run('REQUEST-A')).state,'unavailable');
 const old=f.db.prepare('SELECT next_check_at,lease_token FROM checkout_lifecycles WHERE approval_id=?').get(`${s.input.operation}-approval`)!;
 assert.equal(old.next_check_at,null);assert.equal(old.lease_token,null);
 assert.equal(f.db.prepare('SELECT next_check_at FROM checkout_lifecycles WHERE approval_id=?').get('new-approval')!.next_check_at,NOW);
 assert.equal(s.provider.sessions.size,1);
});
test('healthy minute job uses due times rather than polling; changed public prices never rewrite the approved snapshot; recovery alerts dedupe to Tyson',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.flow.recover();
 const calls=s.provider.calls.length;const due=f.db.prepare('SELECT next_check_at FROM checkout_lifecycles').get()!.next_check_at;
 assert.equal(due,NOW+24*HOUR);await s.move(NOW+60000);await s.flow.recover();assert.equal(s.provider.calls.length,calls);
 const before=f.db.prepare("SELECT snapshot_json,total_cents FROM quotes WHERE stage='approval'").get();
 const next=createPriceVersion('later-price',{...INITIAL_PRICES.rates,base:{...INITIAL_PRICES.rates.base,bassHalf:99000}});
 await f.repositories.insertPriceVersion(next,s.clock(),'owner-fixture');await f.port.prepare('UPDATE current_prices SET price_version_id=?').bind(next.id).run();
 await s.move(NOW+25*HOUR);assert.equal((await s.flow.run('REQUEST-A')).state,'payable');
 assert.deepEqual(f.db.prepare("SELECT snapshot_json,total_cents FROM quotes WHERE stage='approval'").get(),before);
 s.provider.outage();await s.flow.run('REQUEST-A');await s.flow.run('REQUEST-A');
 const alerts=f.db.prepare("SELECT recipient_key FROM outbox WHERE template='staff-checkout-recovery'").all();
 assert.equal(alerts.length,1);assert.equal(alerts[0]!.recipient_key,'tyson');
 assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-approved-deposit'").get()!.n,1);
});
