import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath,URL} from 'node:url';
import {getPlatformProxy,unstable_splitSqlQuery as split} from 'wrangler';
import {atomicDatabaseForD1} from '../src/storage/repositories.ts';
import {reviewCapacity} from '../src/service-status.ts';
import {scheduledBudget,scheduledPlan} from '../src/scheduled-budget.ts';
import {Capacity,DAY} from '../src/storage/capacity.ts';
import {requireAdmin} from '../src/staff-auth.ts';
import {STAFF_NOW as NOW,staffFixture,staffEnv,staffRequest} from './staff-fixture.ts';
import {photoBudgets} from './testimonial-fixture.ts';

test('actual isolated D1 migration, authenticated circuit CAS, atomic admission and scheduler transaction ceiling',async t=>{
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const p=await getPlatformProxy<{DB:D1Database}>({configPath:fileURLToPath(new URL('../wrangler.jsonc',import.meta.url)),environment:'preview',persist:false,remoteBindings:false,envFiles:[]});t.after(p.dispose);
 const dir=new URL('../migrations/',import.meta.url);for(const name of readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())await p.env.DB.batch(split(readFileSync(new URL(name,dir),'utf8')).map(sql=>p.env.DB.prepare(sql)));
 const db=atomicDatabaseForD1(p.env.DB);const f=await staffFixture();t.after(f.close);const session=await f.login();const actor=await requireAdmin(staffRequest('/guide',session.cookie),staffEnv,'',f.deps);
 for(const table of ['administrators','sessions'])for(const row of f.db.prepare(`SELECT * FROM ${table}`).all()){const keys=Object.keys(row);await db.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).bind(...Object.values(row) as (string|number|null)[]).run();}
 for(const sql of split(photoBudgets()))await db.prepare(sql).run();
 const fields={action:'pause-capacity',budget:'media-r2-writes',version:'1',circuitVersion:'0',operation:crypto.randomUUID()};await reviewCapacity(db,actor,fields,NOW);
 const planned=scheduledBudget(db);assert.ok(await scheduledPlan(planned.db,NOW));assert.equal(planned.used(),1);
 const c=new Capacity(db);await assert.rejects(()=>db.batch(c.reserveStatements('denied','new-work',[{budgetId:'media-r2-writes',units:1}],NOW,NOW+DAY)));
 await db.batch(c.reserveStatements('safe-recovery','existing-work',[{budgetId:'media-r2-writes',units:1}],NOW,NOW+DAY));
 await assert.rejects(()=>reviewCapacity(db,actor,{...fields,action:'resume-capacity',operation:crypto.randomUUID()},NOW));
 await reviewCapacity(db,actor,{...fields,action:'resume-capacity',version:'2',circuitVersion:'1',operation:crypto.randomUUID()},NOW);
 assert.equal((await db.prepare('SELECT reserved FROM usage_budgets WHERE id=?').bind('media-r2-writes').first<{reserved:number}>())?.reserved,1);
 const limited=scheduledBudget(db,1);await assert.rejects(()=>limited.db.batch([limited.db.prepare('SELECT 1'),limited.db.prepare('SELECT 1')]));assert.equal(limited.used(),0);
 assert.equal((await db.prepare('SELECT count(*) n FROM audit_entries WHERE action=?').bind('capacity.circuit-reviewed').first<{n:number}>())?.n,2);
});
