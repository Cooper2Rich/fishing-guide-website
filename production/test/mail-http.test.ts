import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { APPROVAL_NOW as NOW,seedApproval } from './approval-fixture.ts';
import { workspaceRoute } from '../src/workspace-http.ts';

test('mail status is private server-rendered content; native circuit review requires origin/CSRF and refreshes its version',async t=>{
 const f=await staffFixture(NOW);t.after(f.close);await seedApproval(f.port,[]);const login=await f.login();const url='https://preview.invalid/guide/status';
 assert.equal((await workspaceRoute(new Request(url),staffEnv,f.deps))!.status,401);
 const response=(await workspaceRoute(new Request(url+'?tab=limits',{headers:{Cookie:login.cookie}}),staffEnv,f.deps))!;const html=await response.text();
 assert.match(html,/Email delivery is disabled/);assert.match(html,/Pending means queued/);assert.match(html,/never create a replacement send key/);
 const mailForm=[...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].find(m=>m[1]!.includes('resume-mail'))![1]!;
 const fields=Object.fromEntries([...mailForm.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m=>[m[1]!,m[2]!]));fields.action='resume-mail';
 const post=(origin:string,csrf=fields.csrf!)=>new Request(url,{method:'POST',headers:{Cookie:login.cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...fields,csrf})});
 assert.equal((await workspaceRoute(post('https://foreign.invalid'),staffEnv,f.deps))!.status,403);
 assert.equal((await workspaceRoute(post('https://preview.invalid','invalid'),staffEnv,f.deps))!.status,403);
 assert.equal((await workspaceRoute(post('https://preview.invalid'),staffEnv,f.deps))!.status,303);
 assert.equal(f.db.prepare('SELECT version FROM mail_circuit').get()!.version,2);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM audit_entries WHERE action='mail.circuit-reviewed'").get()!.n,1);
});
