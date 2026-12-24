import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { moneySetup } from './change-money-fixture.ts';
import { resolveChange,blocksFinancialDeletion } from '../src/change-money.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';

test('actual isolated D1 serializes simultaneous refund/transfer claims and rolls back all financial/calendar effects on late failure',async t=>{
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const p=await localD1(t);
 const db=p.env.DB;const port=atomicDatabaseForD1(db);
 const s=await moneySetup(port);const guide=await s.request('guide-cancel');const transfer=await s.edit(guide.id,'transfer');
 await db.prepare("CREATE TRIGGER late_resolution BEFORE INSERT ON change_operations BEGIN SELECT RAISE(ABORT,'late resolution failure'); END").run();
 await assert.rejects(()=>resolveChange(port,'REQUEST-A',s.actor,transfer,NOW),/late resolution/);
 assert.equal((await db.prepare('SELECT count(*) n FROM credits').first<{n:number}>())!.n,0);assert.equal((await db.prepare("SELECT count(*) n FROM calendar_allocations WHERE inquiry_id='REQUEST-A' AND state='active'").first<{n:number}>())!.n,1);
 await db.prepare('DROP TRIGGER late_resolution').run();
 const refund=await s.edit(guide.id,'refund');const results=await Promise.allSettled([resolveChange(port,'REQUEST-A',s.actor,refund,NOW),resolveChange(port,'REQUEST-A',s.actor,transfer,NOW)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await db.prepare('SELECT count(*) n FROM credits').first<{n:number}>())!.n,1);assert.equal((await db.prepare('SELECT count(*) n FROM change_operations').first<{n:number}>())!.n,1);
 assert.equal(await blocksFinancialDeletion(port,'REQUEST-A'),true);assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
