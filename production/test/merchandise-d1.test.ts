import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { unstable_splitSqlQuery as split } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { feature,features,saveFeature } from '../src/merchandise.ts';
import { merchFields,merchPolicy,MERCH_ID,MERCH_NOW as NOW,merchBudgets } from './merchandise-fixture.ts';
test('actual isolated D1: migrations derived from directory, feature CAS, rollback, provider cache and immutable removal receipt',async t=>{
  process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
  const platform=await localD1(t);const db=platform.env.DB;const port=atomicDatabaseForD1(db);

  for(const[id,role]of[['tyson','tyson'],['cooper','cooper']])await db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES(?,?,?,?)').bind(id!,`synthetic-${id}`,role!,NOW).run();await db.batch(split(merchBudgets()).map(s=>db.prepare(s)));
  assert.equal(await saveFeature(port,'tyson',MERCH_ID,merchFields(),merchPolicy,NOW),'saved');
  const edits=[merchFields(1),{...merchFields(1),alt:'Competing actual photo description'}];const results=await Promise.all(edits.map((edit,i)=>saveFeature(port,i?'cooper':'tyson',MERCH_ID,edit,merchPolicy,NOW+1)));assert.deepEqual([...results].sort(),['saved','stale']);assert.equal((await feature(port,MERCH_ID))?.version,2);
  const removal={action:'remove',operation:crypto.randomUUID(),version:'2'};assert.equal(await saveFeature(port,'cooper',MERCH_ID,removal,merchPolicy,NOW+4),'saved');assert.equal((await features(port)).length,0);assert.equal((await features(port,true)).length,1);assert.equal(await saveFeature(port,'cooper',MERCH_ID,removal,merchPolicy,NOW+5),'saved');assert.equal((await feature(port,MERCH_ID))?.version,3);
  await assert.rejects(()=>db.prepare('UPDATE merch_revisions SET created_at=0').run());assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
