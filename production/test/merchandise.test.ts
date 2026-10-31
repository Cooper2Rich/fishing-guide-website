import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { merchFields,merchPolicy,MERCH_ID,MERCH_NOW as NOW,merchBudgets,squarePayload } from './merchandise-fixture.ts';
import { features,feature,saveFeature,refreshFeature,visibleFeature,FRESH,EXPIRE } from '../src/merchandise.ts';
import { providerUrl,squareDisplay,squarePolicy,squareReader,SQUARE_IMAGE_ORIGIN,SQUARE_VERSION } from '../src/square.ts';
import { merchPage,variantPrice } from '../src/merchandise-view.ts';
import { merchandiseRoute } from '../src/merchandise-http.ts';
import { secureResponse } from '../src/http.ts';
import { staffFixture,staffEnv,staffRequest } from './staff-fixture.ts';
import type { SquareReader } from '../src/square.ts';
const reader:SquareReader={enabled:true,retrieve:async()=>squarePayload()};
async function setup(){const f=fixture();f.db.exec(merchBudgets());for(const[id,role]of[['tyson','tyson'],['cooper','cooper']])f.db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES(?,?,?,?)').run(id!,`synthetic-${id}`,role!,NOW);await saveFeature(f.port,'tyson',MERCH_ID,merchFields(),merchPolicy,NOW);return f;}
const refresh=(f:Awaited<ReturnType<typeof setup>>,at=NOW,version=1,operation=crypto.randomUUID(),port=reader)=>refreshFeature(f.port,'cooper',MERCH_ID,version,operation,merchPolicy,port,at);
test('exact approved public URI, channel, image and bounded USD variants only',()=>{
  const fields=merchFields();const approval={item_id:fields.item,image_id:fields.image,listing_url:fields.listing,image_url:fields.photo};const payload=squarePayload();const d=squareDisplay(payload,approval,merchPolicy);assert.equal(variantPrice(d),'$25.00–$30.00 by variant');
  for(const mutate of [(p:typeof payload)=>{p.object.item_data.channels=[];},(p:typeof payload)=>{p.object.is_deleted=true;},(p:typeof payload)=>{p.object.item_data.ecom_uri='';},(p:typeof payload)=>{p.object.item_data.image_ids=[];},(p:typeof payload)=>{p.related_objects[0]!.image_data.url=fields.photo+'-changed';},(p:typeof payload)=>{p.object.item_data.variations=Array(251).fill(p.object.item_data.variations[0]);}]){const changed=structuredClone(payload);mutate(changed);assert.throws(()=>squareDisplay(changed,approval,merchPolicy));}
  for(const flag of [{visibility:'PRIVATE'},{ecom_visibility:'HIDDEN'},{is_archived:true}])assert.throws(()=>squareDisplay({...payload,object:{...payload.object,item_data:{...payload.object.item_data,...flag}}},approval,merchPolicy));
  const unknown=structuredClone(payload);unknown.object.item_data.variations[0]!.item_variation_data.price_money.currency='CAD';assert.match(variantPrice(squareDisplay(unknown,approval,merchPolicy)),/confirm each variant/);
  for(const amount of [-1,1.1,Number.MAX_SAFE_INTEGER+1]){const p=structuredClone(payload);p.object.item_data.variations[0]!.item_variation_data.price_money.amount=amount;assert.equal(squareDisplay(p,approval,merchPolicy).variants[0]?.cents,null);}
});
test('URL verification rejects credentials, suffixes, queries, nested redirectors and scheme tricks',()=>{
  assert.equal(providerUrl(merchPolicy.origin+'/product/shirt/22',merchPolicy.origin),merchPolicy.origin+'/product/shirt/22');
  for(const raw of ['http://offline-square.example/product/a','https://offline-square.example.attacker.example/product/a','https://user@offline-square.example/product/a',merchPolicy.origin+'/product/a?token=secret',merchPolicy.origin+'/product/a#x',merchPolicy.origin+'/redirect/https://attacker.example',merchPolicy.origin+'/product/%2e%2e/a',merchPolicy.origin+'/product/../a',merchPolicy.origin+':443/product/a',merchPolicy.origin+'/product/https://attacker.example','//offline-square.example/product/a','javascript:alert(1)',merchPolicy.origin+'/product/a\\b'])assert.throws(()=>providerUrl(raw,merchPolicy.origin),raw);
  assert.equal(squarePolicy(staffEnv).enabled,false);assert.equal(squarePolicy(staffEnv).fulfillmentProof,false);
});
test('cache strict 15/30 minute boundaries; failure never extends last successful refresh',async t=>{
  const f=await setup();t.after(f.close);assert.equal(await refresh(f),'refreshed');const row=(await features(f.port))[0]!;
  assert.ok(visibleFeature(row,merchPolicy,NOW+FRESH-1));assert.equal(visibleFeature(row,merchPolicy,NOW+FRESH),null);
  const failed={enabled:true,retrieve:async()=>{throw new Error('offline');}};f.db.exec(`UPDATE usage_budgets SET measured_at=${NOW+FRESH},fresh_until_at=${NOW+FRESH+300000}`);assert.equal(await refresh(f,NOW+FRESH,1,crypto.randomUUID(),failed),'failed');
  const stale=(await features(f.port))[0]!;assert.equal(visibleFeature(stale,merchPolicy,NOW+FRESH)?.stale,true);assert.equal(visibleFeature(stale,merchPolicy,NOW+EXPIRE-1)?.buy,false);assert.equal(visibleFeature(stale,merchPolicy,NOW+EXPIRE),null);
  // GET renders never move timestamps, nor does another failed refresh.
  f.db.exec(`UPDATE usage_budgets SET measured_at=${NOW+EXPIRE-1},fresh_until_at=${NOW+EXPIRE-1+300000}`);
  await refresh(f,NOW+EXPIRE-1,1,crypto.randomUUID(),failed);const last=(await features(f.port))[0]!;assert.equal(last.success_at,NOW);assert.equal(visibleFeature(last,merchPolicy,NOW+EXPIRE),null);
  const page=merchPage([last],merchPolicy,NOW+EXPIRE);assert.doesNotMatch(page,/Offline example shirt|offline-actual-photo|Choose options in Square/);assert.match(page,/MERCH COMING SOON/);
});
test('unknown capacity and disabled provider never dispatch or claim refreshed',async t=>{
  const f=await setup();t.after(f.close);let calls=0;const port={enabled:true,retrieve:async()=>{calls++;return squarePayload();}};
  assert.equal(await refresh(f,NOW,1,crypto.randomUUID(),{...port,enabled:false}),'unavailable');assert.equal(calls,0);
  f.db.exec("UPDATE usage_budgets SET state='unknown'");await assert.rejects(()=>refresh(f,NOW,1,crypto.randomUUID(),port));assert.equal(calls,0);assert.equal(f.db.prepare('SELECT count(*) n FROM merch_refreshes').get()!.n,0);
});
test('removal wins in-flight refresh and accepted replay cannot re-feature',async t=>{
  const f=await setup();t.after(f.close);let release!:(value:unknown)=>void;let started!:()=>void;const began=new Promise<void>(r=>{started=r;});const operation=crypto.randomUUID();let calls=0;
  const pending=refresh(f,NOW,1,operation,{enabled:true,retrieve:()=>{calls++;started();return new Promise(r=>{release=r;});}});await began;
  const removal={action:'remove',version:'1',operation:crypto.randomUUID()};assert.equal(await saveFeature(f.port,'cooper',MERCH_ID,removal,merchPolicy,NOW+1),'saved');release(squarePayload());assert.equal(await pending,'obsolete');assert.equal(await refresh(f,NOW+2,1,operation),'obsolete');assert.equal(calls,1);assert.equal((await feature(f.port,MERCH_ID))?.featured,0);assert.equal((await feature(f.port,MERCH_ID))?.display_json,null);
  assert.equal(await saveFeature(f.port,'cooper',MERCH_ID,removal,merchPolicy,NOW+3),'saved');assert.equal((await feature(f.port,MERCH_ID))?.version,2);
});
test('changed approval wins in-flight refresh; duplicate concurrent operation dispatches once',async t=>{
  const f=await setup();t.after(f.close);let release!:(value:unknown)=>void;let began!:()=>void;const started=new Promise<void>(r=>{began=r;});const operation=crypto.randomUUID();let calls=0;const port={enabled:true,retrieve:()=>{calls++;began();return new Promise(r=>{release=r;});}};
  const pending=refresh(f,NOW,1,operation,port);await started;assert.equal(await refresh(f,NOW,1,operation,port),'running');
  assert.equal(await saveFeature(f.port,'cooper',MERCH_ID,{...merchFields(1),image:'NEW_IMAGE'},merchPolicy,NOW+1),'saved');release(squarePayload());assert.equal(await pending,'obsolete');assert.equal(calls,1);assert.equal((await features(f.port))[0]?.image_id,'NEW_IMAGE');
});
test('invalid publication/image immediately revokes stale display; provider outage alone may retain it',async t=>{
  const f=await setup();t.after(f.close);await refresh(f);const invalid=squarePayload();invalid.object.item_data.channels=[];await refresh(f,NOW+60000,1,crypto.randomUUID(),{enabled:true,retrieve:async()=>invalid});const row=(await features(f.port))[0]!;assert.equal(row.display_json,null);assert.equal(row.success_at,null);assert.equal(visibleFeature(row,merchPolicy,NOW+60000),null);
});
test('readiness needs Tyson and exact fresh reviewed display; price changes close sales',async t=>{
  const f=await setup();t.after(f.close);await assert.rejects(()=>saveFeature(f.port,'tyson',MERCH_ID,{...merchFields(1),ready:'1'},merchPolicy,NOW));await refresh(f);
  await assert.rejects(()=>saveFeature(f.port,'cooper',MERCH_ID,{...merchFields(1),ready:'1'},merchPolicy,NOW+1));assert.equal((await features(f.port))[0]?.ready,0);
  assert.equal(await saveFeature(f.port,'tyson',MERCH_ID,{...merchFields(1),ready:'1'},merchPolicy,NOW+2),'saved');await refresh(f,NOW+60000,2);
  const row=(await features(f.port))[0]!;assert.equal(visibleFeature(row,merchPolicy,NOW+60000)?.buy,false);assert.equal(visibleFeature(row,{...merchPolicy,fulfillmentProof:true},NOW+60000)?.buy,true);
  const changed=squarePayload();changed.object.item_data.variations[0]!.item_variation_data.price_money.amount=2800;await refresh(f,NOW+120000,2,crypto.randomUUID(),{enabled:true,retrieve:async()=>changed});assert.equal(visibleFeature((await features(f.port))[0]!,{...merchPolicy,fulfillmentProof:true},NOW+120000)?.buy,false);
});
test('stale CAS, immutable approval history, enabled actor and rollback preserve original configuration',async t=>{
  const f=await setup();t.after(f.close);assert.equal(await saveFeature(f.port,'cooper',MERCH_ID,merchFields(0),merchPolicy,NOW+1),'stale');assert.equal((await features(f.port))[0]?.version,1);
  assert.throws(()=>f.db.exec('DELETE FROM merch_revisions'),/Immutable/);f.db.exec("UPDATE administrators SET enabled=0 WHERE id='cooper'");await assert.rejects(()=>saveFeature(f.port,'cooper',MERCH_ID,merchFields(1),merchPolicy,NOW+2));
  f.db.exec("CREATE TRIGGER merch_test_failure BEFORE INSERT ON audit_entries WHEN NEW.action='merch.feature' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");await assert.rejects(()=>saveFeature(f.port,'tyson',MERCH_ID,merchFields(1),merchPolicy,NOW+3));assert.equal((await features(f.port))[0]?.version,1);
});
test('public markup escapes provider content; pending and stale have no buy link; isolated CSP leaves private media unchanged',async t=>{
  const f=await setup();t.after(f.close);const p=squarePayload();p.object.item_data.name='<script>bad</script>';await refresh(f,NOW,1,crypto.randomUUID(),{enabled:true,retrieve:async()=>p});const rows=await features(f.port);const page=merchPage(rows,merchPolicy,NOW);assert.match(page,/&lt;script&gt;/);assert.doesNotMatch(page,/<script>bad/);assert.doesNotMatch(page,/Choose options in Square/);assert.match(page,/Configuration pending/);assert.doesNotMatch(page,/ITEM_FIXTURE|IMAGE_FIXTURE|synthetic approval/);
  const merch=secureResponse(new Response(page,{headers:{'Content-Type':'text/html'}}),staffRequest('/merch'));assert.match(merch.headers.get('Content-Security-Policy')!,new RegExp(SQUARE_IMAGE_ORIGIN));const media=secureResponse(new Response(''),staffRequest('/media/testimonials/x/photo/y'));assert.doesNotMatch(media.headers.get('Content-Security-Policy')!,/amazonaws/);
});
test('protected HTTP rejects anonymous, CSRF, foreign Origin, Cooper readiness and revoked actor',async t=>{
  const f=await staffFixture(NOW);t.after(f.close);f.db.exec(merchBudgets());const deps=f.deps;const ports={policy:merchPolicy,reader};
  assert.equal((await merchandiseRoute(staffRequest('/guide/featured'),staffEnv,deps,ports))?.status,401);
  const login=await f.login();const admin=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);const path='/guide/featured/'+MERCH_ID;const request=(cookie:string,csrf:string,origin='https://preview.invalid',extra={})=>new Request('https://preview.invalid'+path,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...merchFields(),csrf,...extra})});
  assert.equal((await merchandiseRoute(request(login.cookie,'wrong'),staffEnv,deps,ports))?.status,403);assert.equal((await merchandiseRoute(request(login.cookie,login.csrf,'https://attacker.invalid'),staffEnv,deps,ports))?.status,403);
  assert.equal((await merchandiseRoute(request(admin.cookie,admin.csrf,undefined,{ready:'1'}),staffEnv,deps,ports))?.status,403);
  assert.equal((await merchandiseRoute(request(login.cookie,login.csrf),staffEnv,deps,ports))?.status,200);assert.equal((await features(f.port)).length,1);
  f.db.exec("UPDATE administrators SET enabled=0 WHERE id='owner-fixture'");assert.equal((await merchandiseRoute(request(login.cookie,login.csrf),staffEnv,deps,ports))?.status,503);
});
test('fixed ITEMS_READ request, streaming size bound, finite header/body deadline and disabled transport',async()=>{
  let calls=0;const env={...staffEnv,SQUARE_STORE_ORIGIN:merchPolicy.origin,SQUARE_ONLINE_CHANNEL:merchPolicy.channel,SQUARE_CATALOG_ENABLED:'true',SQUARE_ACCESS_TOKEN:'synthetic-only'};
  const adapter=squareReader(env,async(input,options)=>{calls++;assert.equal(String(input),'https://connect.squareup.com/v2/catalog/object/ITEM_FIXTURE?include_related_objects=true');assert.equal(options?.redirect,'manual');assert.equal(new Headers(options?.headers).get('Square-Version'),SQUARE_VERSION);return Response.json(squarePayload());});await adapter.retrieve('ITEM_FIXTURE');assert.equal(calls,1);
  await assert.rejects(()=>squareReader(staffEnv,async()=>{throw new Error('must not dispatch');}).retrieve('ITEM_FIXTURE'));
  await assert.rejects(()=>squareReader(env,async()=>new Response('x'.repeat(262145),{headers:{'Content-Type':'application/json'}})).retrieve('ITEM_FIXTURE'));
  await assert.rejects(()=>squareReader(env,()=>new Promise(()=>{}),10).retrieve('ITEM_FIXTURE'),/timed out/);
  let cancelled=false;await assert.rejects(()=>squareReader(env,async()=>new Response(new ReadableStream({start(){},cancel(){cancelled=true;}}),{headers:{'Content-Type':'application/json'}}),10).retrieve('ITEM_FIXTURE'));assert.equal(cancelled,true);
});
test('racing the same operation with different details or actors cannot claim another receipt',async t=>{
  const f=await setup();t.after(f.close);const edit=merchFields(1);
  const raced=await Promise.allSettled([saveFeature(f.port,'tyson',MERCH_ID,edit,merchPolicy,NOW+1),saveFeature(f.port,'cooper',MERCH_ID,{...edit,alt:'Different actor and details'},merchPolicy,NOW+1)]);
  assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);assert.equal(raced.filter(r=>r.status==='rejected').length,1);assert.equal((await feature(f.port,MERCH_ID))?.version,2);
  const operation=crypto.randomUUID();let calls=0;const port={enabled:true,retrieve:async()=>{calls++;return squarePayload();}};
  const refreshes=await Promise.allSettled([refreshFeature(f.port,'tyson',MERCH_ID,2,operation,merchPolicy,port,NOW+2),refreshFeature(f.port,'cooper',MERCH_ID,2,operation,merchPolicy,port,NOW+2)]);
  assert.equal(refreshes.filter(r=>r.status==='fulfilled').length,1);assert.equal(refreshes.filter(r=>r.status==='rejected').length,1);assert.equal(calls,1);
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
