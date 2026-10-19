import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { emptyDatabase, schemaOf, backupBucket } from './backup-fixture.ts';
import { snapshotData, dailyBackup, backupStatus, recoveryPaused, MAX_TABLE_ROWS } from '../src/backups.ts';
import { restoreSnapshot, journalSignature, reconcileRestore } from '../src/recovery.ts';
import type { RecoveryJournal } from '../src/recovery.ts';
import { photoBudgets, PHOTO_NOW as NOW } from './testimonial-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { completion } from './deposit-fixture.ts';
import { digest } from '../src/stripe.ts';
import { DAY, HOUR } from '../src/storage/capacity.ts';

test('daily private snapshots: one atomic bounded copy, idempotency, stale alert, seven-day expiry and unknown outcome reservation retention',async t=>{
 const f=fixture();t.after(f.close);f.db.exec(photoBudgets());const b=backupBucket();
 await dailyBackup(f.port,b.bucket,NOW);let status=await backupStatus(f.port,NOW);assert.equal(status.latest?.state,'complete');assert.equal(b.puts(),1);assert.equal(status.stale,false);
 await dailyBackup(f.port,b.bucket,NOW+1);assert.equal(b.puts(),1);assert.equal((await backupStatus(f.port,NOW+26*HOUR+1)).stale,true);
 assert.equal(await digest([...b.objects.values()][0]!),status.success!.checksum);
 // Fresh test budget observations preserve historical consumption and reservations.
 for(let day=1;day<=7;day++){const now=NOW+day*DAY;f.db.prepare("UPDATE usage_budgets SET window_start_at=?-CASE WHEN id='intake-mail-month' THEN 1 ELSE 0 END,window_end_at=?,measured_at=?,fresh_until_at=?").run(now-1,now+DAY,now,now+300000);await dailyBackup(f.port,b.bucket,now);if(day===7)await dailyBackup(f.port,b.bucket,now+1);}
 assert.equal(b.objects.size,7);assert.equal(b.deletes(),1);assert.equal(f.db.prepare("SELECT count(*) n FROM backup_manifests WHERE state='complete'").get()!.n,7);
 const g=fixture();t.after(g.close);g.db.exec(photoBudgets());const failure=backupBucket();failure.unknown();await dailyBackup(g.port,failure.bucket,NOW);
 status=await backupStatus(g.port,NOW);assert.equal(status.latest?.state,'failed');assert.ok(Number(g.db.prepare("SELECT sum(units) n FROM budget_reservations WHERE operation_key LIKE 'backup:%' AND state='reserved'").get()!.n)>0);await dailyBackup(g.port,failure.bucket,NOW);assert.equal(failure.puts(),1);
});

test('representative isolated restore: checksum/schema gates, session/link invalidation, owner journal verification and later payment duplicate protection',async t=>{
 const f=fixture();t.after(f.close);const checkout=await setupCheckout(f.port);const now=checkout.clock();
 const input=await snapshotData(f.port,'synthetic-roundtrip',now);const checksum=await digest(input.text);const schema=schemaOf(f.db);
 const target=emptyDatabase();t.after(target.close);
 await assert.rejects(()=>restoreSnapshot(target.port,input.text+' ',checksum,schema,now));
 await assert.rejects(()=>restoreSnapshot(target.port,JSON.stringify({...input.snapshot,version:999}),checksum,schema,now));
 await restoreSnapshot(target.port,input.text,checksum,schema,now);assert.equal(await recoveryPaused(target.port),true);
 assert.equal(target.db.prepare('SELECT count(*) n FROM private_access').get()!.n,0);assert.equal(target.db.prepare('SELECT count(*) n FROM sessions').get()!.n,0);
 assert.equal(target.db.prepare("SELECT role FROM administrators WHERE id='owner-fixture'").get()!.role,'tyson');
 const raw=completion([...checkout.provider.sessions.values()][0]!,'evt_restore_later',now+1000);const ownerKey='synthetic-owner-recovery-key-'.repeat(4);
 const journal:RecoveryJournal={version:1,snapshotChecksum:checksum,through:now+2000,markers:[],stripeEvents:[{raw,receivedAt:now+1000}]};
 const signature=await journalSignature(journal,ownerKey);await assert.rejects(()=>reconcileRestore(target.port,journal,'0'.repeat(64),ownerKey,checksum,now+2000));
 await reconcileRestore(target.port,journal,signature,ownerKey,checksum,now+2000);await reconcileRestore(target.port,journal,signature,ownerKey,checksum,now+2000);
 assert.equal(target.db.prepare('SELECT count(*) n FROM payments').get()!.n,1);assert.equal(target.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n,1);
 assert.equal(target.db.prepare('SELECT business_state FROM inquiries').get()!.business_state,'confirmed');assert.equal(await recoveryPaused(target.port),true);assert.deepEqual(target.db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('oversized backup fails visibly without truncating or deleting live history',async t=>{
 const f=fixture();t.after(f.close);f.db.exec(photoBudgets());
 for(let n=0;n<=MAX_TABLE_ROWS;n++)f.db.prepare("INSERT INTO audit_entries(id,actor_kind,action,operation_key,detail_json,created_at) VALUES(?,'system','synthetic',?,'{}',?)").run('synthetic-'+n,'synthetic-'+n,NOW);
 const b=backupBucket();await dailyBackup(f.port,b.bucket,NOW);assert.equal((await backupStatus(f.port,NOW)).latest?.state,'failed');assert.equal(b.puts(),0);assert.equal(f.db.prepare('SELECT count(*) n FROM audit_entries').get()!.n,MAX_TABLE_ROWS+1);
});

test('old active trip restored, trusted later completed-state deletion marker reconciles eligibility then removes personal history',async t=>{
 const {staffFixture,staffEnv}=await import('./staff-fixture.ts');const {seedWorkspace}=await import('./workspace-fixture.ts');
 const {requireAdmin}=await import('../src/staff-auth.ts');const {staffRequest}=await import('./staff-fixture.ts');
 const {reviewDeletion,deleteReviewedRecord}=await import('../src/record-privacy.ts');const {localBudgetSql}=await import('../scripts/local-intake-budget.mjs');
 const live=await staffFixture();t.after(live.close);await seedWorkspace(live.port,NOW);live.db.exec(photoBudgets());const session=await live.login();
 const actor=await requireAdmin(staffRequest('/guide',session.cookie),staffEnv,'',live.deps);
 const input=await snapshotData(live.port,'active-trip-before-deletion',NOW);const checksum=await digest(input.text);const schema=schemaOf(live.db);
 const later=NOW+90000002;live.db.exec(localBudgetSql(later,0));live.db.prepare("UPDATE inquiries SET business_state='completed',version=2,updated_at=? WHERE id='TRIP-SAMPLE'").run(later-1);
 live.db.prepare('UPDATE sessions SET authenticated_at=?,last_seen_at=?,expires_at=?,created_at=? WHERE token_hash=?').run(later,later,later+3600000,later,actor.tokenHash);
 const edit={operation:crypto.randomUUID(),version:2};await reviewDeletion(live.port,'TRIP-SAMPLE',actor,edit,later);let done=false;for(let n=0;n<30&&!done;n++)done=await deleteReviewedRecord(live.port,'TRIP-SAMPLE',actor,edit,later);assert.equal(done,true);
 const marker=await live.port.prepare('SELECT * FROM deletion_markers').first<import('../src/record-privacy.ts').DeletionMarker>();assert.ok(marker);
 const target=emptyDatabase();t.after(target.close);await restoreSnapshot(target.port,input.text,checksum,schema,later);
 assert.equal(target.db.prepare("SELECT business_state FROM inquiries WHERE id='TRIP-SAMPLE'").get()!.business_state,'confirmed');
 const key='owner-independent-synthetic-deletion-key-'.repeat(3);const journal:RecoveryJournal={version:1,snapshotChecksum:checksum,through:later,markers:[marker],stripeEvents:[]};
 await reconcileRestore(target.port,journal,await journalSignature(journal,key),key,checksum,later);await reconcileRestore(target.port,journal,await journalSignature(journal,key),key,checksum,later);
 assert.equal(target.db.prepare("SELECT id FROM inquiries WHERE id='TRIP-SAMPLE'").get(),undefined);assert.equal(target.db.prepare('SELECT count(*) n FROM deletion_markers').get()!.n,1);assert.equal(target.db.prepare("SELECT role FROM administrators WHERE id='admin-fixture'").get()!.role,'cooper');assert.equal(await recoveryPaused(target.port),true);assert.deepEqual(target.db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('authoritative SQL admission protects eight bounded copies and two recovery Class A operations',async t=>{
 const f=fixture();t.after(f.close);f.db.exec(photoBudgets());
 f.db.exec("UPDATE usage_budgets SET used=5999999990,backup_headroom=1 WHERE id='media-r2-storage';UPDATE usage_budgets SET used=98 WHERE id='media-r2-writes'");
 const {reserveCapacity}=await import('../src/storage/capacity.ts');
 await assert.rejects(()=>reserveCapacity(f.port,'overspend-storage','new-work',[{budgetId:'media-r2-storage',units:1}],NOW,NOW+DAY));
 await assert.rejects(()=>reserveCapacity(f.port,'overspend-operations','new-work',[{budgetId:'media-r2-writes',units:1}],NOW,NOW+DAY));
 await reserveCapacity(f.port,'reserved-backup-op','backup',[{budgetId:'media-r2-writes',units:1}],NOW,NOW+DAY);
});

test('failed retention backs off durably so intervening minute ticks can recover existing money/mail',async t=>{
 const f=fixture();t.after(f.close);f.db.exec(photoBudgets());const b=backupBucket();await dailyBackup(f.port,b.bucket,NOW);
 const now=NOW+7*DAY;f.db.prepare('UPDATE usage_budgets SET window_start_at=?-CASE WHEN id=\'intake-mail-month\' THEN 1 ELSE 0 END,window_end_at=?,measured_at=?,fresh_until_at=?').run(now-1,now+DAY,now,now+300000);
 let deletes=0;const failing={...b.bucket,async delete(){deletes++;throw new Error('Synthetic storage outage');}} as Pick<R2Bucket,'put'|'delete'>;
 assert.equal(await dailyBackup(f.port,failing,now),true);assert.equal(deletes,1);const reservations=f.db.prepare('SELECT count(*) n FROM budget_reservations').get()!.n;
 assert.equal(await dailyBackup(f.port,failing,now+60000),false);assert.equal(deletes,1);assert.equal(f.db.prepare('SELECT count(*) n FROM budget_reservations').get()!.n,reservations);assert.equal(f.db.prepare('SELECT state FROM backup_alerts').get()!.state,'failed');
 assert.equal(await dailyBackup(f.port,failing,now+300000),true);assert.equal(deletes,2);
});
