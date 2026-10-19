import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { paid } from './deposit-fixture.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { secureResponse } from '../src/http.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
const post=(cookie:string,fields:Record<string,string>,origin='https://preview.invalid')=>new Request('https://preview.invalid/guide/requests/REQUEST-A/balance',{
 method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
test('both enabled admins record direct collections through native CSRF forms; stranger, cross-origin, forged CSRF and state changes cannot charge/confirm',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);const s=await setupCheckout(f.port,{selection:{kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:2}});
 const tyson=await f.login();const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
 const fields={csrf:cooper.csrf,approval:`${s.input.operation}-approval`,operation:crypto.randomUUID(),amount:'100.00',method:'cash',collected:'2026-10-19T07:00',offset:''};
 assert.equal((await workspaceRoute(post(cooper.cookie,fields),staffEnv,f.deps))!.status,409);
 assert.equal((await workspaceRoute(post('',fields),staffEnv,f.deps))!.status,401);
 assert.equal((await workspaceRoute(post(cooper.cookie,{...fields,csrf:'forged'}),staffEnv,f.deps))!.status,403);
 assert.equal((await workspaceRoute(post(cooper.cookie,fields,'https://foreign.invalid'),staffEnv,f.deps))!.status,403);
 await paid(f.port,s);const calls=s.provider.calls.length;
 assert.equal((await workspaceRoute(post(cooper.cookie,fields),staffEnv,f.deps))!.status,303);
 assert.equal((await workspaceRoute(post(cooper.cookie,fields),staffEnv,f.deps))!.status,303);
 assert.equal((await workspaceRoute(post(tyson.cookie,{...fields,csrf:tyson.csrf,operation:crypto.randomUUID(),amount:'125.00',method:'check'}),staffEnv,f.deps))!.status,303);
 const req=new Request('https://preview.invalid/guide/requests/REQUEST-A',{headers:{Cookie:cooper.cookie}});
 const res=secureResponse((await workspaceRoute(req,staffEnv,f.deps))!,req);const html=await res.text();assert.equal(res.headers.get('Referrer-Policy'),'no-referrer');
 assert.match(html,/Reservation confirmed/);assert.match(html,/\$225\.00/);assert.match(html,/\$0\.00/);assert.match(html,/recorded by cooper/);assert.match(html,/recorded by tyson/);assert.match(html,/Offline payment/);
 assert.doesNotMatch(html,/Record offline collection<\/button>/);assert.equal(s.provider.calls.length,calls);
 assert.equal(f.db.prepare("SELECT count(*) n FROM payments WHERE provider='manual' AND provider_payment_id IS NULL AND provider_event_id IS NULL").get()!.n,2);
});
test('failed write plus failed recovery read still preserves escaped direct collection draft and operation without presenting stale authority',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);const s=await setupCheckout(f.port);await paid(f.port,s);const login=await f.login();
 const bad:AtomicDatabase={prepare:sql=>{if(sql.startsWith('SELECT a.id approval_id'))throw new Error('fixture read failure');return f.port.prepare(sql);},batch:async()=>{throw new Error('fixture write failure');}};
 const operation=crypto.randomUUID();const fields={csrf:login.csrf,approval:`${s.input.operation}-approval`,operation,amount:'123.45',method:'cash',collected:'2026-10-19T07:00',offset:''};
 const response=(await workspaceRoute(post(login.cookie,fields),staffEnv,{...f.deps,db:bad}))!;assert.equal(response.status,503);const html=await response.text();
 for(const value of ['123.45','cash','2026-10-19T07:00',operation,'Copy your draft','Current payment data could not be read'])assert.ok(html.includes(value),value);
 assert.doesNotMatch(html,/Workspace access unavailable|Record offline collection<\/button>/);
 assert.equal(f.db.prepare("SELECT count(*) n FROM payments WHERE kind='balance'").get()!.n,0);
});
