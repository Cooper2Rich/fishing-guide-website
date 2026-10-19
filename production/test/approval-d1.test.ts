import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync,readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { Approvals } from '../src/approval.ts';
import { APPROVAL_NOW as NOW,APPROVAL_SECRET,approvalInput,seedApproval,syntheticApprovalStripe } from './approval-fixture.ts';

test('actual isolated D1 approval races, rollback and attempt index/uniqueness',async t=>{
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const platform=await getPlatformProxy<{DB:D1Database}>({configPath:fileURLToPath(new URL('../wrangler.jsonc',import.meta.url)),environment:'preview',persist:false,remoteBindings:false,envFiles:[]});
 t.after(platform.dispose);const db=platform.env.DB;const port=atomicDatabaseForD1(db);const directory=new URL('../migrations/',import.meta.url);
 for(const name of readdirSync(directory).filter(n=>n.endsWith('.sql')).sort()) await db.batch(splitSqlQuery(readFileSync(new URL(name,directory),'utf8')).map(sql=>db.prepare(sql)));
 await seedApproval(port);const s=syntheticApprovalStripe();const flow=new Approvals(port,s.stripe,APPROVAL_SECRET,()=>NOW);const input=approvalInput();
 const results=await Promise.allSettled([flow.approve('REQUEST-A','owner-fixture',input),flow.approve('REQUEST-B','owner-fixture',approvalInput()),flow.approve('REQUEST-A','owner-fixture',input)]);
 assert.ok(results.some(v=>v.status==='rejected'));assert.equal((await db.prepare('SELECT count(*) n FROM approvals').first<{n:number}>())!.n,1);
 assert.equal((await db.prepare('SELECT count(*) n FROM outbox').first<{n:number}>())!.n,1);assert.equal(s.sessions.size,1);
 const winner=(await db.prepare('SELECT inquiry_id FROM approvals').first<{inquiry_id:string}>())!.inquiry_id;const loser=winner==='REQUEST-A'?'REQUEST-B':'REQUEST-A';
 const rollback=approvalInput({start:NOW+6*86400000,end:NOW+6*86400000+3600000});
 await db.prepare("CREATE TRIGGER fixture_approval_failure BEFORE INSERT ON outbox WHEN NEW.inquiry_id<> '"+winner+"' BEGIN SELECT RAISE(ABORT,'fixture late failure'); END").run();
 assert.equal(await flow.approve(loser,'owner-fixture',rollback),'rolled-back');
 assert.equal((await db.prepare('SELECT business_state FROM inquiries WHERE id=?').bind(loser).first<{business_state:string}>())!.business_state,'requested');
 assert.equal((await db.prepare("SELECT count(*) n FROM private_access WHERE inquiry_id=?").bind(loser).first<{n:number}>())!.n,0);
 const plan=(await db.prepare("EXPLAIN QUERY PLAN SELECT id FROM approval_preparations WHERE json_extract(draft_json,'$.attempt')=?").bind('missing').all()).results;
 assert.match(JSON.stringify(plan),/preparation_attempt/);
 const prep=(await flow.get(rollback.operation))!;
 await assert.rejects(()=>db.prepare("INSERT INTO approval_preparations(id,inquiry_id,actor_id,fingerprint,draft_json,state,created_at,lock_until_at) VALUES('duplicate-attempt',?,?,?,?, 'rolled-back',?,?)")
   .bind(loser,prep.actor_id,prep.fingerprint,prep.draft_json,NOW,NOW+300000).run(),/UNIQUE/);
 assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
