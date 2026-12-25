import type { AtomicDatabase, SqlValue } from './storage/repositories.ts';
import type { BackupRow } from './storage/records.ts';
import { Capacity, DAY, HOUR } from './storage/capacity.ts';
import { mediaDeadline } from './media-deadline.ts';
import { hashToken as digest } from './staff-auth.ts';

export const BACKUP_VERSION = 20;
export const MAX_BACKUP_BYTES = 262144;
export const MAX_TABLE_ROWS = 200;
// A small, explicit bounded export. Oversize is an exception, never truncation.
// Metadata tables would recursively embed older exports and are not business data.
const excluded = new Set(['backup_manifests','backup_asset_references','backup_alerts','recovery_control','workspace_follow_up','sqlite_sequence','d1_migrations','_cf_KV','fixture_migrations']);
export type Snapshot = { version:20; id:string; createdAt:number; tables:Record<string,Record<string,SqlValue>[]> };
const identifier = (s:string) => { if(!/^[a-z][a-z_]*$/.test(s))throw new Error('Unsupported schema.');return '"'+s+'"'; };
export async function recoveryPaused(db:AtomicDatabase):Promise<boolean> {
 const row=await db.prepare('SELECT state FROM recovery_control WHERE singleton=1').first<{state:string}>();
 return row?.state!=='ready';
}
export async function snapshotData(db:AtomicDatabase,id:string,now:number):Promise<{snapshot:Snapshot;text:string;records:number;statements:number}> {
 const schema=(await db.prepare("SELECT m.name table_name,p.name column_name FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' ORDER BY m.name,p.cid LIMIT 3001").all<{table_name:string;column_name:string}>()).results;
 if(schema.length>3000)throw new Error('Schema exceeds backup envelope.');
 const definitions=new Map<string,string[]>();for(const row of schema)if(!excluded.has(row.table_name)){const columns=definitions.get(row.table_name)??[];columns.push(row.column_name);definitions.set(row.table_name,columns);}
 const tables=[...definitions.keys()];if(tables.length>100)throw new Error('Schema exceeds backup envelope.');
 // Four bounded table aggregates per statement; all statements are in ONE
 // atomic D1 batch. This keeps the complete scheduled export below 50 queries.
 const selects=tables.map(name=>{
  const fields=definitions.get(name)!.map(c=>`'${c}',${identifier(c)}`).join(',');
  return `SELECT '${name}' table_name,n,CASE WHEN length(CAST(body AS BLOB))<=${MAX_BACKUP_BYTES} THEN body ELSE NULL END body FROM (SELECT count(*) n,json_group_array(json_object(${fields})) body FROM (SELECT * FROM ${identifier(name)} LIMIT ${MAX_TABLE_ROWS+1}))`;
 });
 const queries=[];for(let i=0;i<selects.length;i+=4)queries.push(db.prepare(selects.slice(i,i+4).join(' UNION ALL ')));
 const results=await db.batch(queries) as {results:{table_name:string;n:number;body:string|null}[]}[];
 const packedRows=results.flatMap(r=>r.results);
 const snapshot:Snapshot={version:BACKUP_VERSION,id,createdAt:now,tables:{}};let records=0;
 for(const packed of packedRows){if(packed.n>MAX_TABLE_ROWS||packed.body===null)throw new Error('Table exceeds backup envelope.');
  const rows=JSON.parse(packed.body) as Record<string,SqlValue>[];
  snapshot.tables[packed.table_name]=rows;records+=rows.length;
 }
 const text=JSON.stringify(snapshot);
 if(new TextEncoder().encode(text).length>MAX_BACKUP_BYTES)throw new Error('Export exceeds backup envelope.');
 return {snapshot,text,records,statements:queries.length+1};
}
export async function backupStatus(db:AtomicDatabase,now:number) {
 const success=await db.prepare("SELECT * FROM backup_manifests WHERE state='complete' ORDER BY created_at DESC LIMIT 1").first<BackupRow>();
 const latest=await db.prepare('SELECT * FROM backup_manifests ORDER BY created_at DESC LIMIT 1').first<BackupRow>();
 const stale=!success||now-success.created_at>26*HOUR;
 return {success,latest,stale};
}
export async function recordBackupAlert(db:AtomicDatabase,now:number) {
 const status=await backupStatus(db,now);const state=status.latest?.state==='failed'?'failed':status.stale?'stale':'healthy';
 await db.prepare('INSERT INTO backup_alerts(singleton,state,updated_at) VALUES(1,?,?) ON CONFLICT(singleton) DO UPDATE SET state=excluded.state,updated_at=excluded.updated_at,retry_after_at=0 WHERE state<>excluded.state').bind(state,now).run();
}
// Storage reservation includes seven complete envelopes plus one in-flight copy.
// Existing media admission preserves this headroom. Unknown R2 outcomes retain
// reservations; an operator must reconcile rather than spending another PUT.
export const BACKUP_COSTS=[{budgetId:'media-r2-storage',units:MAX_BACKUP_BYTES},{budgetId:'media-r2-writes',units:1},
 {budgetId:'intake-requests',units:2},{budgetId:'intake-reads',units:100000},{budgetId:'intake-writes',units:2000},
 {budgetId:'intake-storage',units:100000},{budgetId:'intake-cpu',units:100}];
export async function dailyBackup(db:AtomicDatabase,bucket:Pick<R2Bucket,'put'|'delete'>,now:number) {
 if(await recoveryPaused(db))return false;
 const retry=await db.prepare('SELECT retry_after_at FROM backup_alerts WHERE singleton=1').first<{retry_after_at:number}>();
 if(retry&&retry.retry_after_at>now)return false;
 try{if(await expireBackups(db,bucket,now)){await db.prepare('UPDATE backup_alerts SET retry_after_at=0 WHERE singleton=1').run();return true;}}catch{
  await db.prepare("INSERT INTO backup_alerts(singleton,state,updated_at,retry_after_at) VALUES(1,'failed',?,?) ON CONFLICT(singleton) DO UPDATE SET state='failed',updated_at=excluded.updated_at,retry_after_at=excluded.retry_after_at").bind(now,now+5*60_000).run();
  return true;
 }
 const id=`daily-${Math.floor(now/DAY)}`;const prior=await db.prepare('SELECT id FROM backup_manifests WHERE id=?').bind(id).first();
 if(prior){await recordBackupAlert(db,now);return false;}
 const capacity=new Capacity(db);const key=`backup:${id}`;const objectKey=`private-recovery/v20/${id}.json`;
 try{
  await db.batch([...capacity.reserveStatements(key,'backup',BACKUP_COSTS,now,now+DAY),
   db.prepare(`INSERT INTO backup_manifests(id,schema_version,object_key,state,operation_key,created_at,retain_until_at)
   VALUES(?,20,?,'pending',?,?,?)`).bind(id,objectKey,key,now,now+7*DAY)]);
 }catch{
  // A concurrent worker may own the pending journal; never relabel its outcome.
  if(!await db.prepare('SELECT id FROM backup_manifests WHERE id=?').bind(id).first())await db.prepare(`INSERT INTO backup_manifests(id,schema_version,object_key,state,operation_key,exception_code,created_at,retain_until_at)
   VALUES(?,20,?,'failed',?,'capacity-unavailable',?,?) ON CONFLICT DO NOTHING`).bind(id,objectKey,key,now,now+7*DAY).run();
  await recordBackupAlert(db,now);return true;
 }
 try{
  const {text,records}=await snapshotData(db,id,now);const checksum=await digest(text);const bytes=new TextEncoder().encode(text).length;
  // Register all references before touching R2; never collect a referenced photo,
  // including a pending/unknown PUT. The current application does not delete photos.
  await db.prepare('INSERT INTO backup_asset_references(backup_id,asset_id) SELECT ?,id FROM assets').bind(id).run();
  const stored=await mediaDeadline(bucket.put(objectKey,text,{httpMetadata:{contentType:'application/json'},customMetadata:{checksum,version:'20'}}));
  if(!stored)throw new Error('PUT unavailable.');
  await db.batch([db.prepare("UPDATE backup_manifests SET state='complete',bytes=?,checksum=?,record_count=?,completed_at=? WHERE id=? AND state='pending'").bind(bytes,checksum,records,now,id),
   ...BACKUP_COSTS.map(c=>capacity.finishStatement(key,c.budgetId,'settled'))]);
 }catch{
  await db.prepare("UPDATE backup_manifests SET state='failed',exception_code='export-failed-or-object-unknown' WHERE id=? AND state='pending'").bind(id).run();
 }
 await recordBackupAlert(db,now);return true;
}
export async function expireBackups(db:AtomicDatabase,bucket:Pick<R2Bucket,'delete'>,now:number) {
 const rows=(await db.prepare("SELECT * FROM backup_manifests WHERE state<>'expired' AND retain_until_at<=? ORDER BY retain_until_at LIMIT 1").bind(now).all<BackupRow>()).results;
 for(const row of rows){
  // DELETE is idempotent but still metered. Failure keeps references and manifest.
  const key=`expire:${row.id}:${crypto.randomUUID()}`;const capacity=new Capacity(db);
  await db.batch(capacity.reserveStatements(key,'backup',[{budgetId:'media-r2-writes',units:1}],now,now+DAY));
  await mediaDeadline(bucket.delete(row.object_key));
  await db.batch([db.prepare("UPDATE backup_manifests SET state='expired' WHERE id=?").bind(row.id),db.prepare('DELETE FROM backup_asset_references WHERE backup_id=?').bind(row.id),capacity.finishStatement(key,'media-r2-writes','settled')]);
 }
 return rows.length>0;
}
