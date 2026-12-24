import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { merchFields,merchPolicy,MERCH_ID,MERCH_NOW as NOW,merchBudgets } from './merchandise-fixture.ts';
import { features,feature,saveFeature,refreshFeature } from '../src/merchandise.ts';
import { providerUrl,squarePolicy } from '../src/square.ts';
import { merchandiseRoute } from '../src/merchandise-http.ts';
import { staffFixture,staffEnv,staffRequest } from './staff-fixture.ts';
async function setup(){const f=fixture();f.db.exec(merchBudgets());for(const[id,role]of[['tyson','tyson'],['cooper','cooper']])f.db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES(?,?,?,?)').run(id!,`synthetic-${id}`,role!,NOW);await saveFeature(f.port,'tyson',MERCH_ID,merchFields(),merchPolicy,NOW);return f;}
test('URL verification rejects credentials, suffixes, queries, nested redirectors and scheme tricks',()=>{
  assert.equal(providerUrl(merchPolicy.origin+'/product/shirt/22',merchPolicy.origin),merchPolicy.origin+'/product/shirt/22');
  for(const raw of ['http://offline-square.example/product/a','https://offline-square.example.attacker.example/product/a','https://user@offline-square.example/product/a',merchPolicy.origin+'/product/a?token=secret',merchPolicy.origin+'/product/a#x',merchPolicy.origin+'/redirect/https://attacker.example',merchPolicy.origin+'/product/%2e%2e/a',merchPolicy.origin+'/product/../a',merchPolicy.origin+':443/product/a',merchPolicy.origin+'/product/https://attacker.example','//offline-square.example/product/a','javascript:alert(1)',merchPolicy.origin+'/product/a\\b'])assert.throws(()=>providerUrl(raw,merchPolicy.origin),raw);
  assert.equal(squarePolicy(staffEnv).origin,'');assert.equal(squarePolicy(staffEnv).fulfillmentProof,false);
});
test('stale CAS, immutable approval history, enabled actor and rollback preserve original configuration',async t=>{
  const f=await setup();t.after(f.close);assert.equal(await saveFeature(f.port,'cooper',MERCH_ID,merchFields(0),merchPolicy,NOW+1),'stale');assert.equal((await features(f.port))[0]?.version,1);
  assert.throws(()=>f.db.exec('DELETE FROM merch_revisions'),/Immutable/);f.db.exec("UPDATE administrators SET enabled=0 WHERE id='cooper'");await assert.rejects(()=>saveFeature(f.port,'cooper',MERCH_ID,merchFields(1),merchPolicy,NOW+2));
  f.db.exec("CREATE TRIGGER merch_test_failure BEFORE INSERT ON audit_entries WHEN NEW.action='merch.feature' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");await assert.rejects(()=>saveFeature(f.port,'tyson',MERCH_ID,merchFields(1),merchPolicy,NOW+3));assert.equal((await features(f.port))[0]?.version,1);
});
test('protected HTTP rejects anonymous, CSRF, foreign Origin, Cooper readiness and revoked actor',async t=>{
  const f=await staffFixture(NOW);t.after(f.close);f.db.exec(merchBudgets());const deps=f.deps;
  assert.equal((await merchandiseRoute(staffRequest('/guide/featured'),staffEnv,deps,merchPolicy))?.status,401);
  const login=await f.login();const admin=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);const path='/guide/featured/'+MERCH_ID;const request=(cookie:string,csrf:string,origin='https://preview.invalid',extra={})=>new Request('https://preview.invalid'+path,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...merchFields(),csrf,...extra})});
  assert.equal((await merchandiseRoute(request(login.cookie,'wrong'),staffEnv,deps,merchPolicy))?.status,403);assert.equal((await merchandiseRoute(request(login.cookie,login.csrf,'https://attacker.invalid'),staffEnv,deps,merchPolicy))?.status,403);
  assert.equal((await merchandiseRoute(request(admin.cookie,admin.csrf,undefined,{ready:'1'}),staffEnv,deps,merchPolicy))?.status,403);
  assert.equal((await merchandiseRoute(request(login.cookie,login.csrf),staffEnv,deps,merchPolicy))?.status,200);assert.equal((await features(f.port)).length,1);
  f.db.exec("UPDATE administrators SET enabled=0 WHERE id='owner-fixture'");assert.equal((await merchandiseRoute(request(login.cookie,login.csrf),staffEnv,deps,merchPolicy))?.status,503);
});
test('racing the same operation with different details or actors cannot claim another receipt',async t=>{
  const f=await setup();t.after(f.close);const edit=merchFields(1);
  const raced=await Promise.allSettled([saveFeature(f.port,'tyson',MERCH_ID,edit,merchPolicy,NOW+1),saveFeature(f.port,'cooper',MERCH_ID,{...edit,alt:'Different actor and details'},merchPolicy,NOW+1)]);
  assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);assert.equal(raced.filter(r=>r.status==='rejected').length,1);assert.equal((await feature(f.port,MERCH_ID))?.version,2);
  assert.equal(await refreshFeature(f.port,'tyson',MERCH_ID,2,crypto.randomUUID()),'unavailable');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM merch_refreshes').get()?.n,0);
});
test('only active features consume 24 slots; removed history is keyset paged and directly accessible',async t=>{
  const f=await setup();t.after(f.close);const original=(await feature(f.port,MERCH_ID))!;
  const insert=f.db.prepare('INSERT INTO merch_features(id,version,item_id,image_id,listing_url,image_url,alt,proof,featured,ready,actor_id,operation,updated_at) VALUES(?,1,?,?,?,?,?,?,?,0,?,?,?)');
  for(let i=0;i<30;i++)insert.run(crypto.randomUUID(),original.item_id,original.image_id,original.listing_url,original.image_url,original.alt,original.proof,0,'tyson',crypto.randomUUID(),NOW-i);
  const first=await features(f.port,true);assert.equal(first.length,25);const last=first.at(-1)!;const second=await features(f.port,true,last.updated_at,last.id);assert.equal(second.length,5);assert.equal(new Set([...first,...second].map(r=>r.id)).size,30);assert.ok(await feature(f.port,second[4]!.id));
  const plan=f.db.prepare('EXPLAIN QUERY PLAN SELECT id FROM merch_features WHERE featured=0 AND (updated_at<? OR updated_at=? AND id<?) ORDER BY updated_at DESC,id DESC LIMIT 25').all(NOW,NOW,MERCH_ID);assert.match(JSON.stringify(plan),/merch_feature_active/);assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE/);
  assert.equal(await saveFeature(f.port,'cooper',crypto.randomUUID(),merchFields(),merchPolicy,NOW+1),'saved');
  for(let i=2;i<24;i++)insert.run(crypto.randomUUID(),original.item_id,original.image_id,original.listing_url,original.image_url,original.alt,original.proof,1,'tyson',crypto.randomUUID(),NOW+i);
  assert.equal((await features(f.port)).length,24);await assert.rejects(()=>saveFeature(f.port,'cooper',crypto.randomUUID(),merchFields(),merchPolicy,NOW+50));
  assert.equal(await saveFeature(f.port,'cooper',MERCH_ID,{action:'remove',operation:crypto.randomUUID(),version:'1'},merchPolicy,NOW+51),'saved');assert.equal(await saveFeature(f.port,'cooper',crypto.randomUUID(),merchFields(),merchPolicy,NOW+52),'saved');assert.equal((await features(f.port)).length,24);
});
