import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { unstable_splitSqlQuery as split } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { deleteReviewedRecord, deletionJob, reviewDeletion } from '../src/record-privacy.ts';
import { reviewedExport } from '../src/record-export.ts';
import { seedWorkspace } from './workspace-fixture.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import type { StaffActor } from '../src/staff-auth.ts';

test('actual isolated D1: selected CSV, large bounded deletion, current-auth continuation CAS and final FK integrity', async t => {
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const platform=await localD1(t);
 const db=platform.env.DB;const port=atomicDatabaseForD1(db);const now=Date.UTC(2026,9,19,12);

 await db.prepare("INSERT INTO administrators(id,google_subject,role,created_at) VALUES('owner-fixture','synthetic-owner','tyson',?)").bind(now).run();
 const actor:StaffActor={id:'owner-fixture',role:'tyson',authenticatedAt:now,csrf:'c'.repeat(64),tokenHash:'a'.repeat(64)};
 await db.prepare('INSERT INTO sessions(token_hash,csrf_hash,administrator_id,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(actor.tokenHash,'b'.repeat(64),actor.id,now,now,now,now+3600000).run();
 await db.batch(split(localBudgetSql(now,0)).map(sql=>db.prepare(sql)));await seedWorkspace(port,now);
 const csv=await reviewedExport(port,actor,['TRIP-SAMPLE'],null,now);assert.equal(csv.records,1);assert.equal(csv.rows,5);assert.match(csv.csv,/sample-quote/);
 for(let offset=0;offset<1100;offset+=40)await db.batch(Array.from({length:Math.min(40,1100-offset)},(_,n)=>db.prepare("INSERT INTO audit_entries(id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at) VALUES(?,'system','REC-SAMPLE','synthetic',?,'{}',?)").bind('d1-'+(n+offset),'d1-'+(n+offset),now)));
 const edit={operation:crypto.randomUUID(),version:1};await reviewDeletion(port,'REC-SAMPLE',actor,edit,now);assert.equal(await deleteReviewedRecord(port,'REC-SAMPLE',actor,edit,now),false);
 await assert.rejects(()=>reviewedExport(port,actor,['REC-SAMPLE'],null,now));
 const before=await deletionJob(port,'REC-SAMPLE');assert.ok(before);
 await db.prepare('UPDATE sessions SET revoked_at=? WHERE token_hash=?').bind(now,actor.tokenHash).run();await assert.rejects(()=>deleteReviewedRecord(port,'REC-SAMPLE',actor,edit,now));assert.deepEqual(await deletionJob(port,'REC-SAMPLE'),before);
 await db.prepare('UPDATE sessions SET revoked_at=NULL WHERE token_hash=?').bind(actor.tokenHash).run();
 const concurrent=await Promise.allSettled([deleteReviewedRecord(port,'REC-SAMPLE',actor,edit,now),deleteReviewedRecord(port,'REC-SAMPLE',actor,edit,now)]);assert.ok(concurrent.some(r=>r.status==='fulfilled'));
 let done=false;let passes=0;while(!done&&passes++<40)done=await deleteReviewedRecord(port,'REC-SAMPLE',actor,edit,now);assert.equal(done,true);
 assert.equal(await deleteReviewedRecord(port,'REC-SAMPLE',actor,edit,now),true);assert.equal(await db.prepare("SELECT id FROM inquiries WHERE id='REC-SAMPLE'").first(),null);
 assert.equal((await db.prepare("SELECT source_recommendation_id pointer FROM inquiries WHERE id='TRIP-SAMPLE'").first<{pointer:string|null}>())?.pointer,null);
 assert.equal((await db.prepare("SELECT count(*) n FROM audit_entries WHERE action='record.deleted'").first<{n:number}>())?.n,1);assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
