import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import type { RuntimeEnv } from '../src/env.ts';
import { bookingRoute } from '../src/booking-http.ts';
import { bookingFixture, NOW } from './booking-fixture.ts';
import { staffFixture, staffEnv, staffRequest } from './staff-fixture.ts';
import { signIn, requireAdmin, LOGIN_COOKIE } from '../src/staff-auth.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { staffRoute } from '../src/staff-http.ts';

const base: RuntimeEnv = { APP_ENV:'preview', PROVIDER_MODE:'disabled',
  ASSETS:{fetch:async()=>new Response(null,{status:404})} };

test('disabled HTTP webhooks and payment requests have zero outbound calls',async t=>{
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
  }
  assert.equal(calls,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM provider_events').get()?.n,0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM checkout_attempts').get()?.n,0);
});

test('unpaid native form persists with email disabled; scheduled work leaves its queued alert untouched',async t=>{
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
