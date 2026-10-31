import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { fileURLToPath, URL } from 'node:url';
import { staffFixture } from './staff-fixture.ts';
import { enrollmentRoute } from '../src/admin-enrollment.ts';
import type { EnrollmentEnv } from '../src/admin-enrollment.ts';
import preview from '../src/admin-preview.ts';

test('real D1 enrollment verifies signed Gmail identity, denies unapproved accounts/replay/origin/expiry, and never creates administrator access', async t => {
  const crypto = await staffFixture(Date.now()); t.after(crypto.close);
  const platform = await getPlatformProxy<{DB: D1Database}>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), environment: 'preview', persist: false });
  t.after(platform.dispose); const db = platform.env.DB;
  const directory = new URL('../migrations/',import.meta.url);
  for (const name of readdirSync(directory).filter(n=>n.endsWith('.sql')).sort()) await db.batch(splitSqlQuery(readFileSync(new URL(name,directory),'utf8')).map(sql=>db.prepare(sql)));
  const env: EnrollmentEnv = { DB:db, ASSETS:{fetch:async()=>new Response('',{status:404})}, GOOGLE_CLIENT_ID:'offline-fixture.apps.googleusercontent.com',SETUP_TYSON_EMAIL:'owner-fixture@gmail.com',SETUP_COOPER_EMAIL:'admin-fixture@gmail.com',SETUP_EXPIRES_AT:String(Date.now()+3600000) };
  async function challenge() {
    const response=await enrollmentRoute(new Request('https://tysonrichoutdoors.com/guide/setup'),env,crypto.deps.verify);
    assert.equal(response.status,200); const text=await response.text();
    return { cookie:response.headers.get('Set-Cookie')!.split(';')[0]!, nonce:/data-nonce="([a-f0-9]+)"/.exec(text)![1]!,csrf:/data-csrf="([a-f0-9]+)"/.exec(text)![1]! };
  }
  const c=await challenge();
  const post=(credential:string,origin='https://tysonrichoutdoors.com',csrf=c.csrf)=>new Request('https://tysonrichoutdoors.com/guide/auth/google',{method:'POST',headers:{Cookie:c.cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({credential,nonce:c.nonce,csrf})});
  for(const claims of [{email:'outsider@gmail.com',email_verified:true},{email:env.SETUP_TYSON_EMAIL,email_verified:false},{email:'owner-fixture@elsewhere.invalid',email_verified:true}]) {
    const token=await crypto.issue(c.nonce,claims);
    assert.equal((await enrollmentRoute(post(token),env,crypto.deps.verify)).status,403);
  }
  const valid=await crypto.issue(c.nonce,{email:env.SETUP_TYSON_EMAIL,email_verified:true});
  assert.equal((await enrollmentRoute(post(valid,'https://attacker.invalid'),env,crypto.deps.verify)).status,403);
  assert.equal((await enrollmentRoute(post(valid,'https://tysonrichoutdoors.com','f'.repeat(64)),env,crypto.deps.verify)).status,403);
  assert.equal((await enrollmentRoute(post(valid.slice(0,-5)+'wrong'),env,crypto.deps.verify)).status,401);
  assert.equal((await enrollmentRoute(post(valid),env,crypto.deps.verify)).status,303);
  assert.equal((await enrollmentRoute(post(valid),env,crypto.deps.verify)).status,403);
  const next=await enrollmentRoute(new Request('https://tysonrichoutdoors.com/guide/setup',{headers:{Cookie:c.cookie}}),env,crypto.deps.verify);
  assert.match(await next.text(),/data-login-hint="admin-fixture@gmail.com"/);
  const anonymous=await enrollmentRoute(new Request('https://tysonrichoutdoors.com/guide/setup'),env,crypto.deps.verify);
  const anonymousText=await anonymous.text(); assert.doesNotMatch(anonymousText,/owner-fixture@gmail.com|admin-fixture@gmail.com/);
  assert.equal((await db.prepare('SELECT count(*) n FROM administrator_identity_proofs').first<{n:number}>())!.n,1);
  assert.equal((await db.prepare('SELECT count(*) n FROM administrators').first<{n:number}>())!.n,0);
  assert.equal((await db.prepare('SELECT count(*) n FROM sessions').first<{n:number}>())!.n,0);
  const proof=await db.prepare('SELECT * FROM administrator_identity_proofs').first(); assert.ok(!JSON.stringify(proof).includes(valid));
  const conflicting=await challenge(); const conflictingToken=await crypto.issue(conflicting.nonce,{sub:'different-owner',email:env.SETUP_TYSON_EMAIL,email_verified:true});
  const conflictRequest=new Request('https://tysonrichoutdoors.com/guide/auth/google',{method:'POST',headers:{Cookie:conflicting.cookie,Origin:'https://tysonrichoutdoors.com','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({credential:conflictingToken,nonce:conflicting.nonce,csrf:conflicting.csrf})});
  assert.equal((await enrollmentRoute(conflictRequest,env,crypto.deps.verify)).status,409);
  assert.equal((await enrollmentRoute(new Request('https://tysonrichoutdoors.com/guide/setup'),{...env,SETUP_EXPIRES_AT:'1'},crypto.deps.verify)).status,503);
  assert.equal((await enrollmentRoute(new Request('https://other.invalid/guide/setup'),env,crypto.deps.verify)).status,400);
});

test('administrator preview does not expose public booking, customer payment, or webhook routes',async()=>{
  const env={APP_ENV:'preview',PROVIDER_MODE:'disabled',ASSETS:{fetch:async()=>new Response('',{status:404})}};
  for(const path of ['/','/book-a-trip/half-day','/api/stripe/webhook','/deposit','/api/webhooks/resend']) {
    const response=await preview.fetch(new Request('https://tysonrichoutdoors.com'+path,{method:'POST'}),env);
    assert.equal(response.status,200); assert.match(await response.text(),/website is being prepared/);
    assert.equal(response.headers.get('X-Robots-Tag'),'noindex, nofollow');
  }
});
