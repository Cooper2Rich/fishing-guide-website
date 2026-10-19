import type { AtomicDatabase, SqlValue } from './storage/repositories.ts';
import { BACKUP_VERSION, MAX_BACKUP_BYTES, MAX_TABLE_ROWS } from './backups.ts';
import type { Snapshot } from './backups.ts';
import type { DeletionMarker } from './record-privacy.ts';
import { replayDeletion } from './record-privacy.ts';
import { receiveStripeEvent } from './stripe-webhook.ts';
import { digest } from './stripe.ts';

export type SchemaEntry={name:string;type:'table'|'index'|'trigger'|'view';sql:string};
export type RecoveryJournal={version:1;snapshotChecksum:string;through:number;markers:DeletionMarker[];stripeEvents:{raw:string;receivedAt:number}[]};
/** A separate owner-held key, NOT included in a snapshot or browser configuration.
 * The journal must be exported from a trusted later authority, not reconstructed
 * by an administrator from browser fields. Provider lookup remains mandatory for
 * events missing from the surviving journal; absence cannot prove reconciliation. */
export async function journalSignature(journal:RecoveryJournal,ownerKey:string) {
 if(ownerKey.length<64)throw new Error('Independent owner recovery key required.');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(ownerKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify(journal)))),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function verifyJournal(journal:RecoveryJournal,signature:string,key:string) {
 if(!/^[a-f0-9]{64}$/.test(signature)||journal.version!==1||!Number.isSafeInteger(journal.through)||journal.markers.length>200||journal.stripeEvents.length>200||JSON.stringify(journal).length>1_000_000)throw new Error('Invalid recovery journal.');
 const expected=await journalSignature(journal,key);let mismatch=0;for(let i=0;i<64;i++)mismatch|=expected.charCodeAt(i)^signature.charCodeAt(i);if(mismatch)throw new Error('Untrusted recovery journal.');
}
const ident=(name:string)=>{if(!/^[a-z][a-z_]*$/.test(name))throw new Error('Invalid recovery schema.');return '"'+name+'"';};
/** Infra-only import into an EMPTY isolated database. Schema comes from the
 * reviewed repository migrations, never from an untrusted snapshot. Triggers and
 * views are installed after rows so immutable-history/admission triggers cannot
 * reinterpret historical operations. No HTTP route imports or resumes a restore. */
export async function restoreSnapshot(db:AtomicDatabase,text:string,checksum:string,schema:SchemaEntry[],now:number) {
 if(new TextEncoder().encode(text).length>MAX_BACKUP_BYTES||await digest(text)!==checksum)throw new Error('Snapshot checksum/size mismatch.');
 const snapshot=JSON.parse(text) as Snapshot;
 if(snapshot.version!==BACKUP_VERSION||!snapshot.id||!Number.isSafeInteger(snapshot.createdAt)||snapshot.createdAt>now||typeof snapshot.tables!=='object')throw new Error('Unsupported snapshot.');
 if(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' LIMIT 1").first())throw new Error('Restore requires a new isolated database.');
 const tables=schema.filter(s=>s.type==='table');const names=new Set(tables.map(s=>s.name));
 if(!names.has('recovery_control')||!names.has('inquiries')||Object.keys(snapshot.tables).some(n=>!names.has(n)))throw new Error('Snapshot/schema mismatch.');
 const excluded=['backup_manifests','backup_asset_references','backup_alerts','recovery_control'];
 for(const name of names)if(!excluded.includes(name)&&!Object.hasOwn(snapshot.tables,name))throw new Error('Incomplete snapshot schema.');
 await db.batch(tables.map(s=>db.prepare(s.sql)));
 // Pause durably before any personal rows are copied. A partial import remains
 // quarantined; failed databases are discarded rather than reused as live data.
 await db.prepare("INSERT INTO recovery_control VALUES(1,'isolated',?,?,?,?)").bind(snapshot.id,checksum,snapshot.createdAt,now).run();
 const queries=[db.prepare('PRAGMA defer_foreign_keys=ON')];
 for(const [name,rows] of Object.entries(snapshot.tables)){
  if(excluded.includes(name)||!Array.isArray(rows)||rows.length>MAX_TABLE_ROWS)throw new Error('Unsupported snapshot table.');
  for(const row of rows){const keys=Object.keys(row);if(!keys.length)throw new Error('Empty record.');
   queries.push(db.prepare(`INSERT INTO ${ident(name)}(${keys.map(ident).join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).bind(...keys.map(k=>row[k] as SqlValue)));
  }
 }
 queries.push(db.prepare('DELETE FROM sessions'),db.prepare('DELETE FROM staff_login_challenges'),db.prepare('DELETE FROM customer_sessions'),
  db.prepare('DELETE FROM customer_link_issuances'),db.prepare('DELETE FROM private_access'),
  db.prepare("UPDATE usage_budgets SET state='unknown'"),
  db.prepare("UPDATE outbox SET state='suppressed',exception_code='isolated-restore-review',lease_until_at=NULL WHERE state IN ('pending','sending','failed')"));
 await db.batch(queries);
 await db.batch(schema.filter(s=>s.type!=='table').map(s=>db.prepare(s.sql)));
 const foreign=(await db.prepare('PRAGMA foreign_key_check').all()).results;if(foreign.length)throw new Error('Restored foreign key failure.');
 return snapshot;
}
export async function reconcileRestore(db:AtomicDatabase,journal:RecoveryJournal,signature:string,ownerKey:string,checksum:string,now:number) {
 await verifyJournal(journal,signature,ownerKey);
 if(journal.snapshotChecksum!==checksum||journal.through>now)throw new Error('Journal does not match recovery.');
 const control=await db.prepare('SELECT state,snapshot_checksum,snapshot_created_at FROM recovery_control WHERE singleton=1').first<{state:string;snapshot_checksum:string;snapshot_created_at:number}>();
 if(!control||control.state==='ready'||control.snapshot_checksum!==checksum||journal.through<control.snapshot_created_at)throw new Error('Recovery is not isolated.');
 await db.prepare("UPDATE recovery_control SET state='reconciling',updated_at=? WHERE singleton=1").bind(now).run();
 // Replay later authoritative financial events with the normal unique event,
 // payment, confirmation and outbox keys. Repeating this function is harmless.
 const unresolved:string[]=[];
 for(const event of journal.stripeEvents){if(!Number.isSafeInteger(event.receivedAt)||event.receivedAt>journal.through||event.receivedAt<control.snapshot_created_at)throw new Error('Event beyond verified watermark.');const state=await receiveStripeEvent(db,event.raw,event.receivedAt);if(state!=='processed')unresolved.push('provider-event-'+state);}
 for(const marker of journal.markers){if(marker.created_at>journal.through||marker.created_at<control.snapshot_created_at)throw new Error('Deletion beyond trusted watermark.');let done=false;let passes=0;
  while(!done&&passes++<100)done=await replayDeletion(db,marker,{isolatedAndPaused:true,verifyCommitted:async m=>journal.markers.some(row=>JSON.stringify(row)===JSON.stringify(m)),reconcile:async()=>{
   const state=JSON.parse(marker.recovery_state_json) as {businessState?:string;version?:number;updatedAt?:number;allocations?:{id:string;state:string}[]};
   if(!state.businessState)return; // Older markers require a separate authoritative resolution.
   if(!['requested','expired-unpaid','cancelled','completed','no-show'].includes(state.businessState)||state.version!==marker.reviewed_version||!Number.isSafeInteger(state.updatedAt)||state.updatedAt!>marker.created_at||!Array.isArray(state.allocations)||state.allocations.length>200)throw new Error('Invalid committed deletion resolution.');
   await db.batch([db.prepare('UPDATE inquiries SET business_state=?,version=?,updated_at=? WHERE id=? AND version<=? AND updated_at<=?').bind(state.businessState,state.version!,state.updatedAt!,marker.deleted_record_id,state.version!,marker.created_at),
    ...state.allocations.map(a=>{if(!['released','historical'].includes(a.state)&&!(state.businessState==='completed'||state.businessState==='no-show'))throw new Error('Unresolved active allocation.');return db.prepare('UPDATE calendar_allocations SET state=? WHERE id=? AND inquiry_id=?').bind(a.state,a.id,marker.deleted_record_id);})]);
  }},now);
  if(!done)throw new Error('Deletion replay exceeds isolated recovery envelope.');
 }
 await db.prepare("UPDATE outbox SET state='suppressed',exception_code='isolated-restore-review',lease_until_at=NULL WHERE state IN ('pending','sending','failed')").run();
 // No auto-resume: owner must separately reconcile provider dashboards, unresolved
 // operations, expiry and unsent messages, verify photos and fresh usage, then
 // explicitly activate infrastructure. Cooper never gains Tyson authority.
 return {state:'reconciling',through:journal.through,unresolved};
}
