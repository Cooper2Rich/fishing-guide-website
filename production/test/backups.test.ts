import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { fixture } from './sqlite-fixture.ts';
import { emptyDatabase, schemaOf, backupBucket } from './backup-fixture.ts';
import { snapshotData, dailyBackup, expireBackups, backupStatus, recoveryPaused, MAX_TABLE_ROWS } from '../src/backups.ts';
import { restoreSnapshot, journalSignature, reconcileRestore } from '../src/recovery.ts';
import type { RecoveryJournal } from '../src/recovery.ts';
import { photoBudgets, PHOTO_NOW as NOW } from './testimonial-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { paid } from './deposit-fixture.ts';
import { hashToken as digest } from '../src/staff-auth.ts';
import { DAY, HOUR } from '../src/storage/capacity.ts';
import { staffFixture } from './staff-fixture.ts';
import { memoryMedia, pngPhoto } from './testimonial-fixture.ts';
import { inspectPhoto } from '../src/testimonial-images.ts';
import { photoSlots, sitePhotoId } from '../src/site-photos.ts';
import { savePhotoContent, stagePhoto } from '../src/testimonials.ts';

test('page and brand replacements retain historical uploads, credits and revisions through private backup, isolated restore and snapshot expiry',async t=>{
 const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const media=memoryMedia();const assets:string[]=[];
 for(const slot of [photoSlots.find(s=>s.path==='/')!,photoSlots.find(s=>s.key==='site-brand')!]){
  const id=await sitePhotoId(slot.key,'preview');let latest='';
  for(let version=0;version<2;version++){
   const operation=crypto.randomUUID();latest=await stagePhoto(f.port,media.bucket,'owner-fixture',id,'preview',operation,await inspectPhoto(pngPhoto()),NOW,10000,'site-photos');assets.push(latest);
   assert.equal(await savePhotoContent(f.port,'owner-fixture',id,'preview',{operation,version,title:`site-photo:${slot.key}`,body:'',alt:`Replacement ${version}`,credit:`Owner permission ${version}`,visibility:'published',permission:1,demo:0},latest,NOW,'page'),'saved');
  }
  assert.equal(await savePhotoContent(f.port,'owner-fixture',id,'preview',{operation:crypto.randomUUID(),version:2,title:`site-photo:${slot.key}`,body:'',alt:slot.alt,credit:'',visibility:'unpublished',permission:0,demo:0},latest,NOW,'page'),'saved');
 }
 // An admitted, stored but unpublished upload also belongs in recovery, even
 // though no current content or revision points to it yet.
 const staged=await stagePhoto(f.port,media.bucket,'owner-fixture',await sitePhotoId('site-brand','preview'),'preview',crypto.randomUUID(),await inspectPhoto(pngPhoto()),NOW,10000,'site-photos');assets.push(staged);
 const backup=backupBucket();await dailyBackup(f.port,backup.bucket,NOW);const status=await backupStatus(f.port,NOW);assert.equal(status.success?.state,'complete');
 assert.deepEqual(f.db.prepare('SELECT asset_id FROM backup_asset_references ORDER BY asset_id').all().map(r=>r.asset_id),[...assets].sort());
 const text=backup.objects.get(status.success!.object_key)!;const target=emptyDatabase();t.after(target.close);
 await restoreSnapshot(target.port,text,status.success!.checksum!,schemaOf(f.db),NOW);
 for(const table of ['assets','content','testimonial_uploads','testimonial_revisions','media_usage']){
  assert.deepEqual(target.db.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all(),f.db.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all(),table);
 }
 assert.equal(target.db.prepare('SELECT count(*) n FROM testimonial_revisions').get()!.n,6);
 assert.equal(target.db.prepare("SELECT count(*) n FROM content WHERE kind='page' AND visibility='unpublished'").get()!.n,2);
 const historical=target.db.prepare("SELECT snapshot_json FROM testimonial_revisions WHERE version=1").all();assert.equal(historical.length,2);
 for(const row of historical)assert.equal(JSON.parse(String(row.snapshot_json)).credit,'Owner permission 0');
 for(const row of target.db.prepare('SELECT object_key,checksum,bytes FROM assets').all()){
  const bytes=media.objects.get(String(row.object_key));assert.ok(bytes);assert.equal(bytes.length,row.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),row.checksum);
 }
 assert.equal(await recoveryPaused(target.port),true);assert.deepEqual(target.db.prepare('PRAGMA foreign_key_check').all(),[]);
 const later=NOW+7*DAY;f.db.prepare("UPDATE usage_budgets SET window_start_at=?-CASE WHEN id='intake-mail-month' THEN 1 ELSE 0 END,window_end_at=?,measured_at=?,fresh_until_at=?").run(later-1,later+DAY,later,later+300000);
 await assert.rejects(()=>expireBackups(f.port,{async delete(){throw new Error('Synthetic retention outage');}},later));
 assert.equal(f.db.prepare('SELECT count(*) n FROM backup_asset_references').get()!.n,5);
 await expireBackups(f.port,backup.bucket,later);
 assert.equal(f.db.prepare('SELECT count(*) n FROM backup_asset_references').get()!.n,0);
 assert.equal(f.db.prepare('SELECT count(*) n FROM assets').get()!.n,5);assert.equal(media.objects.size,5);assert.equal(media.puts(),5);
 assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions').get()!.n,6);
});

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

test('representative isolated restore: checksum/schema gates, session/link invalidation, owner journal verification and retained payment history',async t=>{
 const f=fixture();t.after(f.close);const checkout=await setupCheckout(f.port);const now=checkout.clock();await paid(f.port,checkout);
 const input=await snapshotData(f.port,'synthetic-roundtrip',now);const checksum=await digest(input.text);const schema=schemaOf(f.db);
 const target=emptyDatabase();t.after(target.close);
 await assert.rejects(()=>restoreSnapshot(target.port,input.text+' ',checksum,schema,now));
 await assert.rejects(()=>restoreSnapshot(target.port,JSON.stringify({...input.snapshot,version:999}),checksum,schema,now));
 await restoreSnapshot(target.port,input.text,checksum,schema,now);assert.equal(await recoveryPaused(target.port),true);
 assert.equal(target.db.prepare('SELECT count(*) n FROM private_access').get()!.n,0);assert.equal(target.db.prepare('SELECT count(*) n FROM sessions').get()!.n,0);
 assert.equal(target.db.prepare("SELECT role FROM administrators WHERE id='owner-fixture'").get()!.role,'tyson');
 const ownerKey='synthetic-owner-recovery-key-'.repeat(4);
 const journal:RecoveryJournal={version:1,snapshotChecksum:checksum,through:now+2000,markers:[],stripeEvents:[]};
 const rejected = { ...journal, stripeEvents: [{ raw: '{}', receivedAt: now + 1000 }] };
 await assert.rejects(() => journalSignature(rejected, ownerKey).then(signature => reconcileRestore(target.port, rejected, signature, ownerKey, checksum, now + 2000)), /historical isolated recovery tool/);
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
 const {reviewDeletion,deleteReviewedRecord}=await import('../src/record-privacy.ts');const {localBudgetSql}=await import('../scripts/local-intake-budget.ts');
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
