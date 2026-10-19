import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync,readdirSync } from 'node:fs';
import { fileURLToPath,URL } from 'node:url';
import { getPlatformProxy,unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { moneySetup } from './change-money-fixture.ts';
import { resolveChange,blocksFinancialDeletion } from '../src/change-money.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';

test('actual isolated D1 serializes simultaneous refund/transfer claims and rolls back all financial/calendar effects on late failure',async t=>{
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const p=await getPlatformProxy<{DB:D1Database}>({configPath:fileURLToPath(new URL('../wrangler.jsonc',import.meta.url)),environment:'preview',persist:false,remoteBindings:false,envFiles:[]});t.after(p.dispose);
 const db=p.env.DB;const port=atomicDatabaseForD1(db);const dir=new URL('../migrations/',import.meta.url);
 for(const name of readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())await db.batch(splitSqlQuery(readFileSync(new URL(name,dir),'utf8')).map(sql=>db.prepare(sql)));
 const s=await moneySetup(port);const guide=await s.request('guide-cancel');const transfer=await s.edit(guide.id,'transfer');
 await db.prepare("CREATE TRIGGER late_resolution BEFORE INSERT ON change_operations BEGIN SELECT RAISE(ABORT,'late resolution failure'); END").run();
 await assert.rejects(()=>resolveChange(port,'REQUEST-A',s.actor,transfer,NOW),/late resolution/);
 assert.equal((await db.prepare('SELECT count(*) n FROM credits').first<{n:number}>())!.n,0);assert.equal((await db.prepare("SELECT count(*) n FROM calendar_allocations WHERE inquiry_id='REQUEST-A' AND state='active'").first<{n:number}>())!.n,1);
 await db.prepare('DROP TRIGGER late_resolution').run();
 const refund=await s.edit(guide.id,'refund');const results=await Promise.allSettled([resolveChange(port,'REQUEST-A',s.actor,refund,NOW),resolveChange(port,'REQUEST-A',s.actor,transfer,NOW)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await db.prepare('SELECT count(*) n FROM credits').first<{n:number}>())!.n,1);assert.equal((await db.prepare('SELECT count(*) n FROM change_operations').first<{n:number}>())!.n,1);
 assert.equal(await blocksFinancialDeletion(port,'REQUEST-A'),true);assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
