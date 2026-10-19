import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { seedChange,CHANGE_NOW as NOW } from './change-fixture.ts';
import { CUSTOMER_SECRET } from './customer-fixture.ts';
import { customerCookieName,customerRoute } from '../src/customer-http.ts';
import { customerCsrf,exchangeCustomerLink } from '../src/customer-access.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
const env={...staffEnv,CUSTOMER_ACCESS_SECRET:CUSTOMER_SECRET};const origin='https://preview.invalid';
const post=(path:string,cookie:string,fields:Record<string,string>,from=origin)=>new Request(origin+path,{method:'POST',headers:{Cookie:cookie,Origin:from,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
const hidden=(html:string)=>Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1]!,m[2]!]));

test('native full-record form and both staff roles accept scoped requests; CSRF/origin/guide authority and payment-only isolation',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);const s=await seedChange(f.port);const cookie=`${customerCookieName('full-record')}=${s.session.token}`;const path=`/private/full/${s.id}`;
 const csrf=await customerCsrf(CUSTOMER_SECRET,s.session.token);const fields={...s.fields(),csrf};
 const read=(await customerRoute(new Request(origin+path,{headers:{Cookie:cookie}}),env,f.port,NOW))!;const html=await read.text();assert.match(html,/Submit request for review/);assert.match(html,/may have no verified deposit/);assert.doesNotMatch(html,/Tyson cancels —/);
 let count=0;const counted:AtomicDatabase={prepare:sql=>{count++;return f.port.prepare(sql);},batch:q=>f.port.batch(q)};
 assert.equal((await customerRoute(post(path+'/changes',cookie,fields),env,counted,NOW))!.status,303);assert.ok(count<=50,`customer submitted ${count} queries`);
 const session2=await exchangeCustomerLink(f.port,s.link.split('#')[1]!,s.id,'full-record',NOW+1000);
 assert.equal((await customerRoute(post(path+'/changes',`${customerCookieName('full-record')}=${session2.token}`,{...fields,csrf:await customerCsrf(CUSTOMER_SECRET,session2.token)}),env,f.port,NOW+1000))!.status,303);assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,1);
 const pending=await customerRoute(new Request(origin+path,{headers:{Cookie:cookie}}),env,f.port,NOW);assert.match(await pending!.text(),/Customer cancellation — Pending review/);
 for(const bad of [post(path+'/changes',cookie,{...fields,csrf:'bad'}),post(path+'/changes',cookie,fields,'https://other.invalid'),post(path+'/changes','',fields),post(`/private/payment/${s.id}/changes`,cookie,fields)])assert.equal((await customerRoute(bad,env,f.port,NOW))!.status,404);
 assert.equal((await customerRoute(new Request(origin+path+'/changes',{headers:{Cookie:cookie}}),env,f.port,NOW))!.status,404);
 assert.equal((await customerRoute(post(path+'/changes',cookie,{...s.fields({kind:'guide-cancel'}),csrf}),env,f.port,NOW))!.status,404);
 const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);const tyson=await f.login();const route=`/guide/requests/${s.id}/changes`;
 const page=await workspaceRoute(new Request(origin+route,{headers:{Cookie:cooper.cookie}}),env,f.deps);assert.doesNotMatch(await page!.text(),/Tyson cancels —/);
 const staffFields={...s.fields({received:'2026-10-19T07:00:00-05:00'}),csrf:cooper.csrf};count=0;
 assert.equal((await workspaceRoute(post(route,cooper.cookie,staffFields),env,{...f.deps,db:counted}))!.status,303);assert.ok(count<=50,`staff submitted ${count} queries`);
 assert.equal((await workspaceRoute(post(route,cooper.cookie,{...staffFields,kind:'guide-cancel',operation:crypto.randomUUID()}),env,f.deps))!.status,403);
 assert.equal((await workspaceRoute(post(route,tyson.cookie,{...staffFields,csrf:tyson.csrf,kind:'guide-cancel',operation:crypto.randomUUID()}),env,f.deps))!.status,303);
 assert.equal((await workspaceRoute(post(route,cooper.cookie,{...staffFields,csrf:'bad'}),env,f.deps))!.status,403);
 assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,3);assert.equal(f.db.prepare('SELECT business_state FROM inquiries WHERE id=?').get(s.id)!.business_state,'confirmed');
 assert.equal(f.db.prepare('SELECT count(*) n FROM refunds').get()!.n,0);assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template<>'customer-phone-confirmed'").get()!.n,0);assert.ok(hidden(html).operation);
});

test('customer and staff write plus recovery-read failures preserve escaped draft and exact operation retry',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);const s=await seedChange(f.port);const login=await f.login();const fields=s.fields({reason:'<script>private reason</script>',received:'2026-10-19T07:00:00-05:00',csrf:login.csrf});let failed=false;
 const bad:AtomicDatabase={prepare:sql=>{if(failed&&sql.includes('FROM change_requests'))throw new Error('Synthetic recovery read failed');return f.port.prepare(sql);},batch:async()=>{failed=true;throw new Error('Synthetic write failed');}};
 const staff=await workspaceRoute(post(`/guide/requests/${s.id}/changes`,login.cookie,fields),env,{...f.deps,db:bad});assert.equal(staff!.status,503);const staffHtml=await staff!.text();assert.match(staffHtml,/&lt;script&gt;private reason&lt;\/script&gt;/);assert.ok(staffHtml.includes(fields.operation!));assert.match(staffHtml,/Retry same request/);
 failed=false;const customerFields:Record<string,string>={...fields,csrf:await customerCsrf(CUSTOMER_SECRET,s.session.token)};delete customerFields.received;
 const customer=await customerRoute(post(`/private/full/${s.id}/changes`,`${customerCookieName('full-record')}=${s.session.token}`,customerFields),env,bad,NOW);assert.equal(customer!.status,503);const body=await customer!.text();assert.match(body,/&lt;script&gt;private reason&lt;\/script&gt;/);assert.ok(body.includes(fields.operation!));assert.match(body,/Retry same request/);
 assert.equal(f.db.prepare('SELECT count(*) n FROM change_requests').get()!.n,0);
});
