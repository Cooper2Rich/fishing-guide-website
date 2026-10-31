import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync,readdirSync,writeFileSync } from 'node:fs';
import { fileURLToPath,URL } from 'node:url';
import worker from '../src/index.ts';
import { getPlatformProxy,unstable_splitSqlQuery as split } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { dailyBackup,backupStatus,recoveryPaused,snapshotData } from '../src/backups.ts';
import { restoreSnapshot,reconcileRestore,journalSignature } from '../src/recovery.ts';
import type { RecoveryJournal } from '../src/recovery.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import { reviewDeletion,deleteReviewedRecord } from '../src/record-privacy.ts';
import type { DeletionMarker } from '../src/record-privacy.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { digest } from '../src/stripe.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { completion } from './deposit-fixture.ts';
import { fixture } from './sqlite-fixture.ts';
import { schemaOf } from './backup-fixture.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';

test('actual isolated D1 and R2: private snapshot, new database restore, later authoritative fixture payment twice and measured envelope',async t=>{
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const options={configPath:fileURLToPath(new URL('../wrangler.jsonc',import.meta.url)),environment:'preview',persist:false as const,remoteBindings:false,envFiles:[]};
 const source=await getPlatformProxy<{DB:D1Database;MEDIA:R2Bucket}>(options);t.after(source.dispose);
 const target=await getPlatformProxy<{DB:D1Database}>(options);t.after(target.dispose);
 const directory=new URL('../migrations/',import.meta.url);for(const name of readdirSync(directory).filter(n=>n.endsWith('.sql')).sort())await source.env.DB.batch(split(readFileSync(new URL(name,directory),'utf8')).map(sql=>source.env.DB.prepare(sql)));
 let backupQueries=0;const rawDb=atomicDatabaseForD1(source.env.DB);
 const photoBytes=new Uint8Array([1,2,3,4]);const photoChecksum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',photoBytes)),n=>n.toString(16).padStart(2,'0')).join('');
 const db={prepare:(sql:string)=>{backupQueries++;return rawDb.prepare(sql);},batch:rawDb.batch};const restoreDb=atomicDatabaseForD1(target.env.DB);const checkout=await setupCheckout(db);
 // Account-wide synthetic local envelopes; no claim of a provider measurement.
 for(const [id,resource,limit,headroom] of [['media-r2-storage','r2-storage',6000000000,3000000000],['media-r2-writes','r2-class-a',100,2],['media-r2-reads','r2-class-b',10000000,10]] as const)
  await db.prepare("INSERT INTO usage_budgets(id,resource,window_start_at,window_end_at,measured_at,fresh_until_at,used,reserved,limit_units,backup_headroom,state,version) VALUES(?,?,?,?,?,?,0,0,?,?,'fresh',1)").bind(id,resource,NOW-1,NOW+86400000,NOW,NOW+300000,limit,headroom).run();
 await db.prepare("INSERT INTO assets(id,object_key,environment,mime_type,bytes,width,height,checksum,source,license_credit,visibility,created_by,created_at) VALUES('synthetic-photo','private/synthetic.png','preview','image/png',4,1,1,?,'synthetic','synthetic','private','owner-fixture',?)").bind(photoChecksum,NOW).run();
 await source.env.MEDIA.put('private/synthetic.png',photoBytes);
 await snapshotData(db,'preflight',NOW);
 backupQueries=0;const started=performance.now();const cpu=process.cpuUsage();await dailyBackup(db,source.env.MEDIA,NOW);const backupCpu=process.cpuUsage(cpu);const backupMs=performance.now()-started;const queryCount=backupQueries;assert.ok(queryCount+1<=47,`Scheduled backup uses ${queryCount+1} queries including outer recovery gate`);
 const status=await backupStatus(db,NOW);assert.equal(status.success?.state,'complete',JSON.stringify(status));assert.equal((await db.prepare('SELECT count(*) n FROM backup_asset_references').first<{n:number}>())!.n,1);
 const object=await source.env.MEDIA.get(status.success!.object_key);assert.ok(object);const text=await object.text();assert.equal(await digest(text),status.success!.checksum);
 const schemaFixture=fixture();t.after(schemaFixture.close);const restoreStart=performance.now();const restoreCpuStart=process.cpuUsage();
 await restoreSnapshot(restoreDb,text,status.success!.checksum!,schemaOf(schemaFixture.db),NOW);
 const restoreCpu=process.cpuUsage(restoreCpuStart);assert.equal(await recoveryPaused(restoreDb),true);
 const raw=completion([...checkout.provider.sessions.values()][0]!,'evt_actual_isolated_later',NOW+1000);const ownerKey='synthetic-off-provider-owner-key-'.repeat(3);
 const journal:RecoveryJournal={version:1,snapshotChecksum:status.success!.checksum!,through:NOW+2000,markers:[],stripeEvents:[{raw,receivedAt:NOW+1000}]};const signature=await journalSignature(journal,ownerKey);
 await reconcileRestore(restoreDb,journal,signature,ownerKey,journal.snapshotChecksum,NOW+2000);await reconcileRestore(restoreDb,journal,signature,ownerKey,journal.snapshotChecksum,NOW+2000);
 assert.equal((await restoreDb.prepare('SELECT count(*) n FROM payments').first<{n:number}>())!.n,1);assert.equal((await restoreDb.prepare('SELECT count(*) n FROM deposit_confirmations').first<{n:number}>())!.n,1);
 // Genuine later source payment + completed trip + reviewed deletion. Restore
 // must reconcile the old active snapshot through both authoritative witnesses.
 await receiveStripeEvent(db,raw,NOW+1000);
 const later=Number((await db.prepare('SELECT end_at FROM approvals').first<{end_at:number}>())!.end_at)+1;
 await source.env.DB.batch(split(localBudgetSql(later,0)).map(sql=>source.env.DB.prepare(sql)));
 await db.prepare("UPDATE inquiries SET business_state='completed',version=version+1,updated_at=? WHERE id='REQUEST-A'").bind(later-1).run();
 const version=(await db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").first<{version:number}>())!.version;
 const actor={id:'owner-fixture',role:'tyson' as const,tokenHash:'a'.repeat(64),csrf:'b'.repeat(64),authenticatedAt:later};
 await db.prepare('INSERT INTO sessions(token_hash,csrf_hash,administrator_id,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(actor.tokenHash,'c'.repeat(64),actor.id,later,later,later,later+3600000).run();
 const edit={operation:crypto.randomUUID(),version};await reviewDeletion(db,'REQUEST-A',actor,edit,later);let deleted=false;for(let i=0;i<30&&!deleted;i++)deleted=await deleteReviewedRecord(db,'REQUEST-A',actor,edit,later);assert.equal(deleted,true);
 const marker=(await db.prepare('SELECT * FROM deletion_markers').first<DeletionMarker>())!;
 const deletionJournal:RecoveryJournal={...journal,through:later,markers:[marker]};const deletionSignature=await journalSignature(deletionJournal,ownerKey);
 await reconcileRestore(restoreDb,deletionJournal,deletionSignature,ownerKey,journal.snapshotChecksum,later);await reconcileRestore(restoreDb,deletionJournal,deletionSignature,ownerKey,journal.snapshotChecksum,later);
 assert.equal(await restoreDb.prepare("SELECT id FROM inquiries WHERE id='REQUEST-A'").first(),null);assert.equal((await restoreDb.prepare('SELECT count(*) n FROM deletion_markers').first<{n:number}>())!.n,1);
 assert.equal((await restoreDb.prepare('SELECT object_key FROM assets').first<{object_key:string}>())!.object_key,'private/synthetic.png');const recoveredPhoto=await source.env.MEDIA.get('private/synthetic.png');assert.ok(recoveredPhoto);assert.deepEqual(new Uint8Array(await recoveredPhoto.arrayBuffer()),photoBytes);assert.equal((await restoreDb.prepare('SELECT checksum FROM assets').first<{checksum:string}>())!.checksum,photoChecksum);
 assert.deepEqual((await restoreDb.prepare('PRAGMA foreign_key_check').all()).results,[]);
 const isolatedEnv={APP_ENV:'preview',PROVIDER_MODE:'disabled',DB:target.env.DB,ASSETS:{fetch:async()=>new Response('static')}};
 for(const path of ['/guide','/guide/requests','/private/full/opaque','/request-received','/recommendation-received'])assert.equal((await worker.fetch(new Request('https://preview.invalid'+path),isolatedEnv)).status,503,path);
 for(const path of ['/book-a-trip/half-day','/api/stripe/webhook','/api/resend/webhook'])assert.equal((await worker.fetch(new Request('https://preview.invalid'+path,{method:'POST'}),isolatedEnv)).status,503,path);
 assert.equal((await worker.fetch(new Request('https://preview.invalid/'),isolatedEnv)).status,200);
 const report={scope:'isolated local workerd D1/R2; synthetic provider authority; host-process CPU includes emulator/IPC, not provider Worker billed CPU',bytes:status.success!.bytes,records:status.success!.record_count,backupMs,backupCpuMicros:backupCpu,restoreMs:performance.now()-restoreStart,restoreCpuMicros:restoreCpu,backupD1StatementsIncludingOuterGate:queryCount+1,r2SnapshotPuts:1,r2SnapshotGets:1,manifest:status.success,providerCalls:0};
 writeFileSync(new URL('../../.codex/ralph/logs/us024/measured-isolated-report.json',import.meta.url),JSON.stringify(report,null,2));
});
