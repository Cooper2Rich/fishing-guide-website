import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { paid } from './deposit-fixture.ts';
import { submitChange } from '../src/changes.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';

const base='https://preview.invalid/guide/requests/REQUEST-A/changes/resolve';
function post(url:string,cookie:string,fields:Record<string,string>,origin='https://preview.invalid'){return new Request(url,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});}
test('native separate review preserves exact Chicago interval; only recent enabled admin may request refund; CSRF/origin and final review fencing',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);const s=await setupCheckout(f.port);await paid(f.port,s);const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);const owner=await f.login();
 const inquiry=f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!;const approval=`${s.input.operation}-approval`;
 const receipt=await submitChange(f.port,'REQUEST-A',{kind:'staff',id:'owner-fixture'},{operation:crypto.randomUUID(),approval,version:String(inquiry.version),kind:'guide-cancel',received:'2026-10-19T07:00:00-05:00',reason:'Synthetic cancellation'},NOW);
 const fields={csrf:cooper.csrf,operation:crypto.randomUUID(),request:receipt.id,approval,version:String(inquiry.version),action:'refund'};
 const review=(await workspaceRoute(post(base+'/review',cooper.cookie,fields),staffEnv,f.deps))!;assert.equal(review.status,200);assert.match(await review.text(),/Final resolution review/);assert.equal(f.db.prepare('SELECT count(*) n FROM refunds').get()!.n,0);
 assert.equal((await workspaceRoute(post(base,cooper.cookie,fields),staffEnv,f.deps))!.status,409);
 assert.equal((await workspaceRoute(post(base,cooper.cookie,{...fields,confirmed:'yes'},'https://other.invalid'),staffEnv,f.deps))!.status,403);
 assert.equal((await workspaceRoute(post(base,cooper.cookie,{...fields,csrf:'forged',confirmed:'yes'}),staffEnv,f.deps))!.status,403);
 assert.equal((await workspaceRoute(post(base,cooper.cookie,{...fields,confirmed:'yes'}),staffEnv,{...f.deps,now:NOW+600000}))!.status,428);
 const move={...fields,csrf:owner.csrf,action:'transfer',start:'2026-10-27T07:00',end:'2026-10-27T08:00',offset:''};
 const html=await (await workspaceRoute(post(base+'/review',owner.cookie,move),staffEnv,f.deps))!.text();assert.match(html,/Oct 27, 2026, 7:00:00 AM CDT/);assert.match(html,/Oct 27, 2026, 8:00:00 AM CDT/);assert.match(html,/reissue a customer full-record link/);
 assert.equal((await workspaceRoute(post(base,cooper.cookie,{...move,csrf:cooper.csrf,confirmed:'yes'}),staffEnv,f.deps))!.status,403);
 assert.equal((await workspaceRoute(post(base,cooper.cookie,{...fields,confirmed:'yes'}),staffEnv,f.deps))!.status,303);
 const progress=await (await workspaceRoute(new Request(base.replace('/resolve',''),{headers:{Cookie:cooper.cookie}}),staffEnv,f.deps))!.text();assert.match(progress,/Pending verification/);assert.doesNotMatch(progress,/Full \$75 refund — Verified succeeded/);
 assert.equal(f.db.prepare('SELECT count(*) n FROM refunds').get()!.n,1);
});
