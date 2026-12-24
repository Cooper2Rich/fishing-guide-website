import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { seedChange,CHANGE_NOW as NOW } from './change-fixture.ts';
import { submitChange } from '../src/changes.ts';

test('actual isolated D1 concurrent receipt deduplication/collision, late audit rollback and protected reservation',async t=>{
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const p=await localD1(t);
 const db=p.env.DB;const port=atomicDatabaseForD1(db);
 const s=await seedChange(port);const fields=s.fields({received:'2026-10-19T07:00:00-05:00'});const actor={kind:'staff' as const,id:'admin-fixture'};
 const results=await Promise.all([submitChange(port,s.id,actor,fields,NOW),submitChange(port,s.id,actor,fields,NOW+1000)]);assert.equal(results[0]!.id,results[1]!.id);assert.equal(results[0]!.received_at,results[1]!.received_at);
 const op=crypto.randomUUID();const collision=await Promise.allSettled(['A','B'].map(reason=>submitChange(port,s.id,actor,{...fields,operation:op,reason},NOW)));assert.equal(collision.filter(r=>r.status==='fulfilled').length,1);
 await db.prepare("CREATE TRIGGER late_change BEFORE INSERT ON audit_entries WHEN NEW.action='change.received' BEGIN SELECT RAISE(ABORT,'late audit failure'); END").run();
 await assert.rejects(()=>submitChange(port,s.id,actor,s.fields({received:fields.received!}),NOW),/late audit/);
 assert.equal((await db.prepare('SELECT count(*) n FROM change_requests').first<{n:number}>())!.n,2);assert.equal((await db.prepare("SELECT count(*) n FROM audit_entries WHERE action='change.received'").first<{n:number}>())!.n,2);
 assert.equal((await db.prepare("SELECT state FROM calendar_allocations WHERE inquiry_id=?").bind(s.id).first<{state:string}>())!.state,'active');assert.equal((await db.prepare('SELECT count(*) n FROM payments').first<{n:number}>())!.n,0);assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
