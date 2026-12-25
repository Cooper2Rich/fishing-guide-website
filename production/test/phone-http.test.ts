import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { seedApproval,APPROVAL_NOW as NOW } from './approval-fixture.ts';
import { phoneFields } from './phone-fixture.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
const origin='https://preview.invalid';
const post=(path:string,cookie:string,fields:Record<string,string>,from=origin)=>new Request(origin+path,{method:'POST',headers:{Cookie:cookie,Origin:from,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
function hidden(html:string){return Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1]!,m[2]!]));}
test('native forms enforce Cooper draft/403 direct confirmation, Tyson exact final review, overlap and CSRF',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);await seedApproval(f.port,[]);const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);const tyson=await f.login();
 const fields={...phoneFields(),csrf:cooper.csrf};const draft=(await workspaceRoute(post('/guide/phone',cooper.cookie,fields),staffEnv,f.deps))!;assert.equal(draft.status,303);const path=draft.headers.get('Location')!;
 for(const [cookie,csrf,from,status]of [['',cooper.csrf,origin,401],[cooper.cookie,'forged',origin,403],[cooper.cookie,cooper.csrf,'https://other.invalid',403]] as const)assert.equal((await workspaceRoute(post('/guide/phone',cookie,{...fields,csrf},from),staffEnv,f.deps))!.status,status);
 const detail=await workspaceRoute(new Request(origin+path,{headers:{Cookie:cooper.cookie}}),staffEnv,f.deps);assert.doesNotMatch(await detail!.text(),/Review phone confirmation<\/a>/);
 assert.equal((await workspaceRoute(new Request(origin+path+'/phone-confirm',{headers:{Cookie:cooper.cookie}}),staffEnv,f.deps))!.status,403);
 const editor=await workspaceRoute(new Request(origin+path+'/phone-confirm',{headers:{Cookie:tyson.cookie}}),staffEnv,f.deps);const form=hidden(await editor!.text());
 const input={...form,action:'review',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:'3',start:'2026-10-23T08:00',end:'2026-10-23T10:15',startOffset:'',endOffset:'',meeting:'Call at ramp',gear:'Guide provides gear',personalGear:'no'};
 const reviewed=await workspaceRoute(post(path+'/phone-confirm',tyson.cookie,input),staffEnv,f.deps);const html=await reviewed!.text();assert.match(html,/\$375\.00 due directly/);assert.match(html,/No verified deposit credit/);assert.doesNotMatch(html,/\$75 deposit .* balance/);
 assert.equal((await workspaceRoute(post(path+'/phone-confirm',cooper.cookie,{...input,csrf:cooper.csrf,action:'confirm',reviewHash:hidden(html).reviewHash!}),staffEnv,f.deps))!.status,403);
 const confirm={...input,...hidden(html),action:'confirm'};
 const forged=await workspaceRoute(post(path+'/phone-confirm',tyson.cookie,{...confirm,meeting:'Tampered'}),staffEnv,f.deps);assert.equal(forged!.status,409);
 let queryCount=0;const counted:AtomicDatabase={prepare:sql=>{queryCount++;return f.port.prepare(sql);},batch:queries=>f.port.batch(queries)};
 assert.equal((await workspaceRoute(post(path+'/phone-confirm',tyson.cookie,confirm),staffEnv,{...f.deps,db:counted}))!.status,200);
 assert.ok(queryCount<=50,`phone confirmation route submitted ${queryCount} D1 statements`);
 assert.equal((await workspaceRoute(post(path+'/phone-confirm',tyson.cookie,confirm),staffEnv,f.deps))!.status,200);
 const next=(await workspaceRoute(post('/guide/phone',cooper.cookie,{...fields,operation:crypto.randomUUID()}),staffEnv,f.deps))!.headers.get('Location')!;
 const nextEditor=await workspaceRoute(new Request(origin+next+'/phone-confirm',{headers:{Cookie:tyson.cookie}}),staffEnv,f.deps);
 const nextInput={...input,...hidden(await nextEditor!.text()),action:'review'};const nextReview=await workspaceRoute(post(next+'/phone-confirm',tyson.cookie,nextInput),staffEnv,f.deps);
 const rejected=await workspaceRoute(post(next+'/phone-confirm',tyson.cookie,{...nextInput,...hidden(await nextReview!.text()),action:'confirm'}),staffEnv,f.deps);assert.equal(rejected!.status,409);assert.match(await rejected!.text(),/overlaps/);
 const trip=await workspaceRoute(new Request(origin+path+'?tab=payment',{headers:{Cookie:cooper.cookie}}),staffEnv,f.deps);const saved=await trip!.text();assert.match(saved,/phone arrangement/);assert.match(saved,/\$375\.00/);assert.doesNotMatch(saved,/verified \$75 deposit credited/);
 assert.equal(f.db.prepare('SELECT count(*) n FROM approvals').get()!.n,1);assert.equal(f.db.prepare("SELECT count(*) n FROM outbox WHERE template='customer-phone-confirmed'").get()!.n,1);
});
test('phone draft save and recovery read failures preserve contact, service and retry operation',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);await seedApproval(f.port,[]);const login=await f.login();const fields:Record<string,string>={...phoneFields(),csrf:login.csrf,name:'<script>draft</script>'};let failed=false;
 const bad:AtomicDatabase={prepare:sql=>{if(failed && sql.includes('FROM current_prices'))throw new Error('fixture read');return f.port.prepare(sql);},batch:async()=>{failed=true;throw new Error('fixture write');}};
 const res=await workspaceRoute(post('/guide/phone',login.cookie,fields),staffEnv,{...f.deps,db:bad});assert.equal(res!.status,503);const html=await res!.text();assert.match(html,/&lt;script&gt;draft&lt;\/script&gt;/);assert.ok(html.includes(fields.operation!));assert.match(html,/cedar-creek/);assert.equal(f.db.prepare('SELECT count(*) n FROM inquiries').get()!.n,0);
});
