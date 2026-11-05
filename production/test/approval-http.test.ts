import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffFixture,staffEnv,staffRequest } from './staff-fixture.ts';
import { APPROVAL_SECRET,seedApproval,syntheticApprovalStripe } from './approval-fixture.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import worker from '../src/index.ts';
const path='/guide/requests/REQUEST-A/approve';
test('protected native approval endpoint denies Cooper/direct CSRF and preserves invalid/stale draft for explicit revised review',async t=>{
 const f=await staffFixture();t.after(f.close);await seedApproval(f.port);const s=syntheticApprovalStripe();const env={...staffEnv,CUSTOMER_ACCESS_SECRET:APPROVAL_SECRET};
 const owner=await f.login();const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
 assert.equal((await workspaceRoute(staffRequest(path,cooper.cookie),env,f.deps,s.stripe))!.status,403);
 assert.equal((await workspaceRoute(staffRequest(path),env,f.deps,s.stripe))!.status,401);
 const fields={csrf:owner.csrf,action:'review',operation:crypto.randomUUID(),version:'1',kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:'3',
   start:'2026-10-25T07:15',end:'2026-10-25T11:40',deadline:'2026-10-25T07:15',meeting:'Ramp <script>alert(1)</script>',gear:'Guide gear, customer rods reviewed',personalGear:'yes',priceVersion:'initial-2026-10-18',readinessVersion:'unconfigured'};
 const post=async(values:Record<string,string>,cookie=owner.cookie)=>workspaceRoute(new Request(`https://preview.invalid${path}`,{method:'POST',headers:{Cookie:cookie,Origin:'https://preview.invalid','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(values)}),env,f.deps,s.stripe);
 assert.equal((await post({...fields,csrf:'wrong'}))!.status,403);assert.equal((await post({...fields,csrf:cooper.csrf},cooper.cookie))!.status,403);
 const invalid=(await post(fields))!;assert.equal(invalid.status,409);const body=await invalid.text();
 assert.match(body,/value="2026-10-25T07:15"/);assert.match(body,/Ramp &lt;script&gt;/);assert.match(body,/Guide gear, customer rods reviewed/);assert.match(body,/role="alert"/);assert.match(body,/Cedar Creek/);
 fields.deadline='2026-10-19T08:00';fields.priceVersion='stale';const stale=await (await post(fields))!.text();assert.match(stale,/Rates or service readiness changed/);assert.match(stale,/Ramp &lt;script&gt;/);
 fields.priceVersion='initial-2026-10-18';const review=(await post(fields))!;assert.equal(review.status,200);const html=await review.text();
 assert.match(html,/Exact deposit deadline/);assert.match(html,/2026-10-19T13:00:00.000Z/);assert.match(html,/Edit details/);assert.match(html,/\$375.00/);
 assert.equal(s.calls.length,0);const hash=/name="reviewHash" value="([a-f0-9]+)"/.exec(html)![1]!;
 const approved=(await post({...fields,action:'confirm',reviewHash:hash}))!;assert.match(await approved.text(),/Approved — deposit due/);
 assert.equal((await post({...fields,action:'confirm',reviewHash:hash}))!.status,200);
 assert.equal(f.db.prepare('SELECT count(*) n FROM approvals').get()!.n,1);assert.equal(f.db.prepare('SELECT count(*) n FROM outbox').get()!.n,1);
 assert.equal(s.calls.filter(c=>c.path==='/v1/checkout/sessions').length,1);
});
test('scheduled provisional recovery foundation is inert when provider configuration is disabled',async()=>{
 await assert.doesNotReject(()=>worker.scheduled({} as ScheduledController,{...staffEnv,ASSETS:staffEnv.ASSETS}));
 // No credentials/database/network are required and no synthetic provider path
 // is reachable from runtime flags. Enabled recovery behavior uses the same
 // bounded Approvals.recover service exercised against exact SQL in core tests.
});
