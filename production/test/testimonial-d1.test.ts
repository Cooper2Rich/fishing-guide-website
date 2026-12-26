import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { URL } from 'node:url';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { inspectPhoto } from '../src/testimonial-images.ts';
import { mediaAsset,recoverPhoto,saveTestimonial,stagePhoto,testimonialEdit,uploadReceipt } from '../src/testimonials.ts';
import { PHOTO_NOW as NOW,STORY_ID,photoBudgets,pngPhoto,storyFields } from './testimonial-fixture.ts';

test('actual isolated local D1/R2: fresh and sequential repeat migrations, native checksums/private objects, concurrent upload/CAS/recovery and budget tally',async t=>{
  const platform=await localD1(t, false);
  const db=platform.env.DB;const bucket=platform.env.MEDIA;const port=atomicDatabaseForD1(db);const directory=new URL('../migrations/',import.meta.url);const names=readdirSync(directory).filter(n=>n.endsWith('.sql')).sort();
  await db.prepare('CREATE TABLE fixture_migrations(name TEXT PRIMARY KEY NOT NULL)').run();let applied=0;
  const migrate=async()=>{for(const name of names){if(await db.prepare('SELECT name FROM fixture_migrations WHERE name=?').bind(name).first())continue;await db.batch([db.prepare(readFileSync(new URL(name,directory),'utf8')),db.prepare('INSERT INTO fixture_migrations VALUES(?)').bind(name)]);applied++;}};
  await migrate();assert.equal(applied,names.length);await migrate();assert.equal(applied,names.length);
  await db.prepare("INSERT INTO administrators(id,google_subject,role,enabled,created_at) VALUES('owner','synthetic-tyson','tyson',1,?)").bind(NOW).run();
  await db.batch([db.prepare(photoBudgets())]);const photo=await inspectPhoto(pngPhoto());const fields=storyFields();
  const uploads=await Promise.allSettled([stagePhoto(port,bucket,'owner',STORY_ID,'preview',fields.operation,photo,NOW),stagePhoto(port,bucket,'owner',STORY_ID,'preview',fields.operation,photo,NOW)]);
  assert.ok(uploads.some(r=>r.status==='fulfilled'));const upload=(await uploadReceipt(port,fields.operation))!;assert.equal(upload.state,'stored');
  const object=await bucket.get(upload.object_key);assert.ok(object);assert.equal(object.size,photo.bytes.length);assert.equal(Buffer.from(object.checksums.sha256!).toString('hex'),photo.checksum);assert.deepEqual(Buffer.from(await object.arrayBuffer()),Buffer.from(photo.bytes));
  const results=await Promise.all([saveTestimonial(port,'owner',STORY_ID,'preview',testimonialEdit(fields,'preview'),upload.asset_id,NOW+1),saveTestimonial(port,'owner',STORY_ID,'preview',testimonialEdit({...fields,operation:crypto.randomUUID()},'preview'),upload.asset_id,NOW+1)]);assert.equal(results.filter(x=>x==='saved').length,1);
  assert.equal(await mediaAsset(port,STORY_ID,upload.asset_id,'preview',false),null);
  const unknown=crypto.randomUUID();await assert.rejects(stagePhoto(port,{get:bucket.get.bind(bucket),put:async(...args:Parameters<R2Bucket['put']>)=>{await bucket.put(...args);throw new Error('Lost put acknowledgment');}},'owner',STORY_ID,'preview',unknown,photo,NOW+2));
  assert.equal((await uploadReceipt(port,unknown))?.state,'reserved');assert.equal(await recoverPhoto(port,bucket,'owner','preview',unknown,crypto.randomUUID(),NOW+3),'stored');
  assert.equal((await db.prepare('SELECT stored_bytes FROM media_usage').first<{stored_bytes:number}>())!.stored_bytes,photo.bytes.length*2);assert.equal((await db.prepare('SELECT reserved_bytes FROM media_usage').first<{reserved_bytes:number}>())!.reserved_bytes,0);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  console.log(JSON.stringify({evidence:'US021 actual local D1/R2',freshMigrations:applied,repeatAdditional:0,checksums:'native SHA256 verified',retainedObjects:2,foreignKeyErrors:0}));
});
