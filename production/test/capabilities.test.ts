import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import type { RuntimeEnv } from '../src/env.ts';
import { Stripe, stripeConfig } from '../src/stripe.ts';
import { Resend, resendConfig } from '../src/resend.ts';
import { squareReader, squarePolicy } from '../src/square.ts';
import { MailDelivery } from '../src/mail-delivery.ts';
import { bookingRoute } from '../src/booking-http.ts';
import { bookingFixture, NOW } from './booking-fixture.ts';
import { staffFixture, staffEnv, staffRequest } from './staff-fixture.ts';
import { signIn, requireAdmin, LOGIN_COOKIE } from '../src/staff-auth.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { merchFields, merchPolicy, MERCH_ID, squarePayload } from './merchandise-fixture.ts';
import { saveFeature, refreshFeature, features, visibleFeature } from '../src/merchandise.ts';
import { merchPage } from '../src/merchandise-view.ts';
import { staffRoute } from '../src/staff-http.ts';

const base: RuntimeEnv = { APP_ENV:'preview', PROVIDER_MODE:'disabled',
  STRIPE_SANDBOX_ENABLED:'false', RESEND_SANDBOX_ENABLED:'false', SQUARE_CATALOG_ENABLED:'false',
  STRIPE_SECRET_KEY:'sk_test_'+'a'.repeat(24), STRIPE_WEBHOOK_SECRET:'whsec_'+'b'.repeat(24), STRIPE_RETURN_ORIGIN:'https://preview.invalid',
  RESEND_API_KEY:'re_'+'a'.repeat(24), RESEND_WEBHOOK_SECRET:'whsec_'+'b'.repeat(24), RESEND_FROM:'test@example.invalid',
  TYSON_ALERT_EMAIL:'owner@example.invalid', RESEND_TEST_RECIPIENT:'delivered@resend.dev', MAIL_ORIGIN:'https://preview.invalid',
  SQUARE_ACCESS_TOKEN:'synthetic', SQUARE_STORE_ORIGIN:'https://store.example.invalid', SQUARE_ONLINE_CHANNEL:'synthetic',
  ASSETS:{fetch:async()=>new Response(null,{status:404})} };

test('each sandbox switch enables only its own adapter; live never enables provider adapters',()=>{
  for(const flag of ['STRIPE_SANDBOX_ENABLED','RESEND_SANDBOX_ENABLED','SQUARE_CATALOG_ENABLED'] as const){
    const env={...base,[flag]:'true'};
    assert.equal(Boolean(stripeConfig(env)),flag==='STRIPE_SANDBOX_ENABLED');
    assert.equal(Boolean(resendConfig(env)),flag==='RESEND_SANDBOX_ENABLED');
    assert.equal(squarePolicy(env).enabled,flag==='SQUARE_CATALOG_ENABLED');
    const live={...env,APP_ENV:'live'};
    assert.equal(stripeConfig(live),null);assert.equal(resendConfig(live),null);assert.equal(squarePolicy(live).enabled,false);
  }
});

test('disabled HTTP webhooks/payment and adapters have zero outbound calls',async t=>{
  const f=bookingFixture();t.after(f.close);
  let calls=0;const original=globalThis.fetch;
  globalThis.fetch=async()=>{calls++;throw new Error('Outbound forbidden');};
  t.after(()=>{globalThis.fetch=original;});
  for(const APP_ENV of ['preview','live']){
    const env={...base,APP_ENV,DB:f.port as unknown as D1Database};
    for(const path of ['/api/stripe/webhook','/api/webhooks/resend','/private/payment/synthetic/pay']){
      const response=await worker.fetch(new Request('https://preview.invalid'+path,{method:'POST',body:'{}'}),env);
      assert.equal(response.status,503,path);
    }
    for(const path of ['/','/book-a-trip','/merch']){
      const response=await worker.fetch(new Request('https://preview.invalid'+path),env);
      assert.equal(response.status,200,path);
      const html=await response.text();assert.doesNotMatch(html,/https:\/\/checkout\.stripe\.com|Choose options in Square/);
    }
    await assert.rejects(()=>new Stripe(stripeConfig(env)).request('/checkout/sessions'));
    assert.equal((await new Resend(resendConfig(env)).send('{}','synthetic')).kind,'transient');
    await assert.rejects(()=>squareReader(env).retrieve('synthetic'));
  }
  assert.equal(calls,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM provider_events').get()?.n,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()?.n,0);
});

test('unpaid native form persists with email disabled; delivery and scheduled mail leave queue untouched',async t=>{
  const f=bookingFixture();t.after(f.close);
  const env={...base,INTAKE_SECRET:'c'.repeat(64)};
  let calls=0;const original=globalThis.fetch;globalThis.fetch=async()=>{calls++;throw new Error('Outbound forbidden');};
  t.after(()=>{globalThis.fetch=original;});
  const get=await bookingRoute(new Request('https://preview.invalid/book-a-trip/half-day'),env,f.port,NOW);assert.ok(get);
  const html=await get.text();assert.match(html,/Tyson checks requests daily/);
  const fields=Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1]!,m[2]!]));
  const post=await bookingRoute(new Request('https://preview.invalid/book-a-trip/half-day',{method:'POST',headers:{
    Origin:'https://preview.invalid',Cookie:get.headers.get('Set-Cookie')!.split(';')[0]!,
    'Content-Type':'application/x-www-form-urlencoded','CF-Connecting-IP':'192.0.2.1'},body:new URLSearchParams({...fields,
    kind:'fishing',species:'bass',lake:'discussion',duration:'half-day',partySize:'2',equipment:'provided',date:'2026-11-01',
    name:'Synthetic request',email:'synthetic@example.invalid',phone:'9035550123',action:'submit'})}),env,f.port,NOW);
  assert.equal(post?.status,303);assert.equal(f.count('inquiries'),1);assert.equal(f.count('quotes'),1);
  assert.equal(f.count('calendar_allocations'),0);
  assert.equal(f.db.prepare('SELECT business_state FROM inquiries').get()?.business_state,'requested');
  const before=f.db.prepare('SELECT * FROM outbox').all();assert.equal(before.length,1);
  await new MailDelivery(f.port,new Resend(null),'',()=>NOW).run();
  f.db.exec("UPDATE recovery_control SET state='ready' WHERE singleton=1");
  for(let phase=0;phase<6;phase++){
    f.db.prepare('UPDATE scheduled_phase SET phase=? WHERE singleton=1').run((phase+5)%6);
    await worker.scheduled({} as ScheduledController,{...env,DB:f.port as unknown as D1Database});
    assert.equal(f.db.prepare('SELECT phase FROM scheduled_phase').get()?.phase,phase);
  }
  assert.deepEqual(f.db.prepare('SELECT * FROM outbox').all(),before);assert.equal(calls,0);
});

test('administrator sign-in works in live environment independently of disabled providers',async t=>{
  const f=await staffFixture();t.after(f.close);const signed=await f.login();
  const env={...base,...staffEnv,APP_ENV:'live'};
  assert.equal((await staffRoute(staffRequest('/guide/login'),env,f.deps))?.status,200);
  const {loginChallenge}=await import('../src/staff-auth.ts');
  const challenge=await loginChallenge(staffRequest('/guide/login'),f.port,f.deps.now);
  const credential=await f.issue(challenge.nonce);
  const result=await signIn(staffRequest('/guide/auth/google',`${LOGIN_COOKIE}=${challenge.cookie}`,'POST'),env,{...challenge,credential},f.deps);
  assert.ok(result.token);assert.equal((await requireAdmin(staffRequest('/guide',signed.cookie),env,'',f.deps)).role,'tyson');
  for(const action of ['approve','checkout','changes/resolve/progress']){
    const request=new Request(`https://preview.invalid/guide/requests/synthetic/${action}`,{method:'POST',headers:{
      Cookie:signed.cookie,Origin:'https://preview.invalid','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrf:signed.csrf})});
    assert.equal((await workspaceRoute(request,env,f.deps))?.status,503);
  }
  assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()?.n,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM approval_preparations').get()?.n,0);
});

test('disabled commerce hides fresh previously approved purchasable cache even with fulfillment proof',async t=>{
  const f=bookingFixture();t.after(f.close);
  f.db.prepare("INSERT INTO administrators(id,google_subject,role,created_at) VALUES('tyson','synthetic','tyson',?)").run(NOW);
  await saveFeature(f.port,'tyson',MERCH_ID,merchFields(),merchPolicy,NOW);
  await refreshFeature(f.port,'tyson',MERCH_ID,1,crypto.randomUUID(),merchPolicy,{enabled:true,retrieve:async()=>squarePayload()},NOW);
  f.db.exec('UPDATE merch_features SET ready=1,ready_display_json=(SELECT display_json FROM merch_display_cache WHERE feature_id=merch_features.id)');
  const rows=await features(f.port);const policy={...merchPolicy,fulfillmentProof:true};
  assert.equal(visibleFeature(rows[0]!,policy,NOW)?.buy,true);
  assert.equal(visibleFeature(rows[0]!,{...policy,enabled:false},NOW),null);
  const html=merchPage(rows,{...policy,enabled:false},NOW);
  assert.match(html,/MERCH COMING SOON/);assert.doesNotMatch(html,/Choose options in Square|Visit the verified Square/);
});
