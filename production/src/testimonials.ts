import type { AtomicDatabase, PreparedDatabase } from './storage/repositories.ts';
import type { AssetRow, ContentRow } from './storage/records.ts';
import { Capacity, DAY } from './storage/capacity.ts';
import type { ReservationCost } from './storage/capacity.ts';
import type { Photo } from './testimonial-images.ts';
import { hashToken } from './staff-auth.ts';
import { cancelLateMedia,mediaDeadline } from './media-deadline.ts';

export type MediaBucket = Pick<R2Bucket,'put' | 'get'>;
export type Testimonial = ContentRow & { photo_alt: string; credit: string; removed?: boolean };
export type Upload = { operation: string; actor_id: string; content_id: string; environment: string; asset_id: string; object_key: string; checksum: string; mime_type: string; bytes: number; width: number; height: number; state: 'reserved' | 'stored' | 'linked'; created_at: number; updated_at: number; trip_draft_json: string | null };
export type TestimonialEdit = { operation: string; version: number; title: string; body: string; alt: string; credit: string; visibility: 'draft' | 'published' | 'unpublished'; permission: 0 | 1; demo: 0 | 1; removed?: true };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function testimonialId(id: string) { if (!uuid.test(id)) throw new RangeError('Invalid story reference.'); return id; }
export function testimonialEdit(fields: Record<string,string>, environment: string): TestimonialEdit {
  const allowed = ['csrf','operation','version','review','title','body','alt','credit','visibility','permission','demo','staged'];
  if (Object.keys(fields).some(k => !allowed.includes(k))) throw new RangeError('Use the visible story fields.');
  testimonialId(fields.operation ?? '');
  const version = fields.review || fields.version || '';
  if (!/^\d{1,9}$/.test(version)) throw new RangeError('Review the current story version.');
  const text = (key: string, max: number, required = true) => { const value = (fields[key] ?? '').trim(); if (Array.from(value).length > max || required && !value || Array.from(value).some(c => c.charCodeAt(0) < 32 && !['\n','\r','\t'].includes(c))) throw new RangeError(`Check ${key}: ${required ? 'required, ' : ''}up to ${max} characters.`); return value; };
  const visibility = fields.visibility;
  if (!['draft','published','unpublished'].includes(visibility ?? '') || !['','1'].includes(fields.permission ?? '') || !['','1'].includes(fields.demo ?? '')) throw new RangeError('Review publication settings.');
  if (visibility === 'published' && fields.permission !== '1') throw new RangeError('Confirm permission for both the photograph and story before publishing.');
  if (environment === 'live' && fields.demo === '1') throw new RangeError('Demo placeholders cannot be published in production.');
  return { operation: fields.operation!, version: Number(version), title: text('title',80), body: text('body',500), alt: text('alt',160), credit: text('credit',200), visibility: visibility as TestimonialEdit['visibility'], permission: fields.permission === '1' ? 1 : 0, demo: fields.demo === '1' ? 1 : 0 };
}
function story(row: ContentRow): Testimonial { const settings = JSON.parse(row.settings_json) as { alt?: string; credit?: string; removed?: boolean }; return { ...row, photo_alt: settings.alt ?? '', credit: settings.credit ?? '', removed: settings.removed === true }; }
export async function testimonial(db: PreparedDatabase, id: string, environment: string, kind: 'testimonial' | 'page' = 'testimonial'): Promise<Testimonial | null> {
  const row = await db.prepare('SELECT * FROM content WHERE id=? AND kind=? AND environment=?').bind(testimonialId(id),kind,environment).first<ContentRow>();
  return row ? story(row) : null;
}
export async function testimonials(db: PreparedDatabase, environment: string, published = false, before = Number.MAX_SAFE_INTEGER, beforeId = '~', tab?: 'published' | 'unpublished'): Promise<Testimonial[]> {
  return (await db.prepare(`SELECT * FROM content WHERE environment=? AND kind='testimonial'
    AND COALESCE(json_extract(settings_json,'$.removed'),0)=0
    ${published ? "AND visibility='published' AND permission_to_publish=1 AND is_demo=0 AND asset_id IS NOT NULL" : ''}
    ${tab === 'published' ? "AND visibility='published'" : tab === 'unpublished' ? "AND visibility<>'published'" : ''}
    AND (created_at < ? OR created_at = ? AND id < ?) ORDER BY created_at DESC,id DESC LIMIT 50`).bind(environment,before,before,beforeId).all<ContentRow>()).results.map(story);
}
export const CONTENT_COSTS: ReservationCost[] = [{ budgetId:'intake-requests',units:2 },{ budgetId:'intake-reads',units:250 },{ budgetId:'intake-writes',units:100 },{ budgetId:'intake-storage',units:40000 },{ budgetId:'intake-cpu',units:100 }];
export const MEDIA_READ_COSTS: ReservationCost[] = [{ budgetId:'intake-requests',units:1 },{ budgetId:'intake-reads',units:100 },{ budgetId:'intake-writes',units:50 },{ budgetId:'intake-storage',units:10000 },{ budgetId:'intake-cpu',units:30 },{ budgetId:'media-r2-reads',units:1 }];
export async function uploadReceipt(db: PreparedDatabase, operation: string) { return db.prepare('SELECT * FROM testimonial_uploads WHERE operation=?').bind(operation).first<Upload>(); }
const uploadCosts = (bytes: number) => [...CONTENT_COSTS,{ budgetId:'media-r2-storage',units:bytes,mediaUnits:bytes },{ budgetId:'media-r2-writes',units:1 }];
function finishUploadStatements(db: AtomicDatabase, operation: string, bytes: number, now: number) {
  const capacity = new Capacity(db);
  return [
    db.prepare(`INSERT INTO assets(id,object_key,environment,mime_type,bytes,width,height,checksum,source,license_credit,visibility,created_by,created_at)
      SELECT asset_id,object_key,environment,mime_type,bytes,width,height,checksum,'Business supplied; permission recorded on linked content','See linked content attribution','private',actor_id,created_at FROM testimonial_uploads WHERE operation=? AND state='reserved' ON CONFLICT(id) DO NOTHING`).bind(operation),
    db.prepare("UPDATE testimonial_uploads SET state='stored',updated_at=? WHERE operation=? AND state='reserved'").bind(now,operation),
    ...uploadCosts(bytes).map(c => capacity.finishStatement(`photo:${operation}`,c.budgetId,'settled')),
  ];
}
/** Reserve before the external write. Unknown puts retain the key, bytes and
 * operation reservation forever until reviewed recovery, never automatic expiry.
 * A request can dispatch only once; retries reuse its stored result. */
export async function stagePhoto(db: AtomicDatabase, bucket: MediaBucket, actor: string, id: string, environment: string, operation: string, photo: Photo, now: number, deadline = 10_000, collection: 'testimonials' | 'site-photos' | 'trip-photos' = 'testimonials', tripDraft: string | null = null): Promise<string> {
  if (collection !== 'trip-photos') testimonialId(id);
  else if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new RangeError('Invalid trip reference.');
  testimonialId(operation);
  const prior = await uploadReceipt(db,operation);
  if (prior) {
    if (prior.actor_id !== actor || prior.content_id !== id || prior.environment !== environment || prior.checksum !== photo.checksum) throw new RangeError('This upload operation belongs to different photo details. Review before starting a new edit.');
    if (prior.state === 'reserved') throw new RangeError('The previous upload outcome needs recovery review. Its capacity and photo key remain reserved; contact Tyson before a new upload.');
    return prior.asset_id;
  }
  const assetId = crypto.randomUUID(); const objectKey = `${collection}/${environment}/${crypto.randomUUID()}`;
  const key = `photo:${operation}`; const capacity = new Capacity(db);
  const costs = uploadCosts(photo.bytes.length);
  try {
    await db.batch([
      db.prepare(`INSERT INTO testimonial_uploads(operation,actor_id,content_id,environment,asset_id,object_key,checksum,mime_type,bytes,width,height,state,created_at,updated_at,trip_draft_json)
        VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper')) THEN ? ELSE NULL END,?,?,?,?,?,?,?,?,?,'reserved',?,?,?)`)
        .bind(operation,actor,actor,id,environment,assetId,objectKey,photo.checksum,photo.mime,photo.bytes.length,photo.width,photo.height,now,now,tripDraft),
      ...capacity.reserveStatements(key,'new-work',costs,now,now+DAY),
    ]);
  } catch (error) { const winner = await uploadReceipt(db,operation); if (winner && winner.actor_id === actor && winner.content_id === id && winner.environment === environment && winner.checksum === photo.checksum && winner.state !== 'reserved') return winner.asset_id; throw error; }
  // Do not retry the provider write after any failure, including a failed DB
  // acknowledgment. The reservation and journal describe every possible object.
  const object = await mediaDeadline(bucket.put(objectKey,new Uint8Array(photo.bytes),{ httpMetadata:{ contentType:photo.mime },sha256:photo.checksum }),deadline);
  if (!object) throw new Error('Photo upload outcome unknown.');
  await db.batch(finishUploadStatements(db,operation,photo.bytes.length,now));
  return assetId;
}
/** Metered recovery checks the original key once, never writes another object. */
export async function recoverPhoto(db: AtomicDatabase,bucket: MediaBucket,actor: string,environment: string,uploadOperation: string,operation: string,now: number,deadline = 10_000): Promise<'stored' | 'unknown'> {
  testimonialId(uploadOperation);testimonialId(operation);
  if(!await db.prepare("SELECT id FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper')").bind(actor).first())throw new RangeError('Administrator unavailable.');
  const key=`photo-recovery:${operation}`;const fingerprint=await hashToken(JSON.stringify({actor,environment,uploadOperation}));
  const receipt=()=>db.prepare('SELECT actor_id,fingerprint,state FROM testimonial_recovery_checks WHERE operation=?').bind(operation).first<{actor_id:string;fingerprint:string;state:'checking'|'stored'|'unknown'}>();
  const replay=(prior:NonNullable<Awaited<ReturnType<typeof receipt>>>)=>{if(prior.actor_id!==actor||prior.fingerprint!==fingerprint)throw new RangeError('Recovery operation belongs to a different review.');return prior.state==='stored'?'stored' as const:'unknown' as const;};
  const prior=await receipt();if(prior)return replay(prior);
  const upload=await uploadReceipt(db,uploadOperation);if(!upload||upload.environment!==environment)throw new RangeError('Upload unavailable.');
  const capacity=new Capacity(db);
  try{await db.batch([
    db.prepare(`INSERT INTO testimonial_recovery_checks(operation,actor_id,upload_operation,fingerprint,state,created_at) VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper')) THEN ? ELSE NULL END,?,?,'checking',?)`).bind(operation,actor,actor,uploadOperation,fingerprint,now),
    ...(upload.state==='reserved'?[...capacity.reserveStatements(key,'existing-work',MEDIA_READ_COSTS,now,now+DAY),...MEDIA_READ_COSTS.map(c=>capacity.finishStatement(key,c.budgetId,'settled'))]:[]),
  ]);}catch(error){const winner=await receipt();if(winner)return replay(winner);throw error;}
  let result:'stored'|'unknown'=upload.state==='reserved'?'unknown':'stored';
  if(upload.state==='reserved'){
    const object=await mediaDeadline(bucket.get(upload.object_key),deadline,cancelLateMedia).catch(()=>null);
    const checksum=object?.checksums.sha256;
    if(object?.body)void object.body.cancel().catch(()=>{});
    const hash=checksum?Array.from(new Uint8Array(checksum),b=>b.toString(16).padStart(2,'0')).join(''):'';
    if(object&&object.size===upload.bytes&&hash===upload.checksum&&object.httpMetadata?.contentType===upload.mime_type)result='stored';
  }
  await db.batch([
    ...(result==='stored'&&upload.state==='reserved'?finishUploadStatements(db,uploadOperation,upload.bytes,now):[]),
    db.prepare("UPDATE testimonial_recovery_checks SET state=? WHERE operation=? AND state='checking'").bind(result,operation),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
      VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper')) THEN ? ELSE NULL END,'administrator','testimonial.upload-recovery',?,?,?)`)
      .bind(crypto.randomUUID(),actor,actor,key,JSON.stringify({fingerprint,uploadOperation,result}),now),
  ]);
  return replay((await receipt())!);
}
/** Immutable revision snapshots retain replaced photos for recovery/backup.
 * Accepted operation receipts never reapply an old publication state. */
export async function saveTestimonial(db: AtomicDatabase, actor: string, id: string, environment: string, edit: TestimonialEdit, assetId: string, now: number): Promise<'saved' | 'stale' | 'conflict'> {
  return savePhotoContent(db,actor,id,environment,edit,assetId,now,'testimonial');
}
export async function savePhotoContent(db: AtomicDatabase, actor: string, id: string, environment: string, edit: TestimonialEdit, assetId: string, now: number, kind: 'testimonial' | 'page'): Promise<'saved' | 'stale' | 'conflict'> {
  testimonialId(id); testimonialId(assetId);
  const action = kind === 'page' ? 'site-photo.save' : edit.removed ? 'testimonial.remove' : 'testimonial.save';
  const key = `${kind === 'page' ? 'site-photo' : 'testimonial'}:${edit.operation}`; const fingerprint = await hashToken(JSON.stringify(kind === 'page' ? {actor,id,environment,edit,assetId,kind} : {actor,id,environment,edit,assetId}));
  const accepted = () => db.prepare('SELECT actor_id,detail_json FROM audit_entries WHERE operation_key=?').bind(key).first<{ actor_id:string; detail_json:string }>();
  const prior = await accepted(); if (prior) return prior.actor_id === actor && JSON.parse(prior.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
  const settings = JSON.stringify({ alt:edit.alt,credit:edit.credit,operation:edit.operation,removed:edit.removed }); const capacity = new Capacity(db);
  const eligible = `EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper')) AND EXISTS(SELECT 1 FROM assets a WHERE a.id=? AND a.environment=? AND (EXISTS(SELECT 1 FROM testimonial_revisions r JOIN content c ON c.id=r.content_id WHERE c.id=? AND c.environment=? AND r.asset_id=a.id) OR EXISTS(SELECT 1 FROM testimonial_uploads u WHERE u.asset_id=a.id AND u.actor_id=? AND u.content_id=? AND u.environment=? AND u.state IN ('stored','linked'))))`;
  const eligibility = [actor,assetId,environment,id,environment,actor,id,environment];
  await db.batch([
    ...capacity.reserveStatements(key,'existing-work',CONTENT_COSTS,now,now+DAY),
    db.prepare(`INSERT INTO content(id,kind,environment,title,body,settings_json,asset_id,visibility,permission_to_publish,is_demo,updated_by,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ?=0 AND ${eligible}
      AND NOT EXISTS(SELECT 1 FROM content WHERE id=?) AND NOT EXISTS(SELECT 1 FROM audit_entries WHERE operation_key=?)`)
      .bind(id,kind,environment,edit.title,edit.body,settings,assetId,edit.visibility,edit.permission,edit.demo,actor,now,now,edit.version,...eligibility,id,key),
    db.prepare(`UPDATE content SET title=?,body=?,settings_json=?,asset_id=?,visibility=?,permission_to_publish=?,is_demo=?,updated_by=?,updated_at=?,version=version+1
      WHERE id=? AND environment=? AND kind=? AND version=? AND COALESCE(json_extract(settings_json,'$.removed'),0)=0 AND ${eligible} AND NOT EXISTS(SELECT 1 FROM audit_entries WHERE operation_key=?)`)
      .bind(edit.title,edit.body,settings,assetId,edit.visibility,edit.permission,edit.demo,actor,now,id,environment,kind,edit.version,...eligibility,key),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
      SELECT ?,?,'administrator',?,?,?,? WHERE EXISTS(SELECT 1 FROM content WHERE id=? AND version=? AND updated_by=? AND updated_at=? AND asset_id=? AND json_extract(settings_json,'$.operation')=?)
      AND NOT EXISTS(SELECT 1 FROM audit_entries WHERE operation_key=?)`)
      .bind(crypto.randomUUID(),actor,action,key,JSON.stringify({ fingerprint,id,assetId,version:edit.version+1 }),now,id,edit.version+1,actor,now,assetId,edit.operation,key),
    // Abort and roll back reservations if the CAS or enabled actor check lost.
    db.prepare(`INSERT INTO testimonial_revisions(content_id,version,asset_id,snapshot_json,actor_id,created_at)
      SELECT CASE WHEN EXISTS(SELECT 1 FROM audit_entries WHERE operation_key=? AND actor_id=? AND json_extract(detail_json,'$.fingerprint')=?) THEN ? ELSE NULL END,?,?,?,?,?`)
      .bind(key,actor,fingerprint,id,edit.version+1,assetId,JSON.stringify(edit),actor,now),
    db.prepare("UPDATE testimonial_uploads SET state='linked',updated_at=? WHERE asset_id=? AND actor_id=? AND content_id=?").bind(now,assetId,actor,id),
    ...CONTENT_COSTS.map(c => capacity.finishStatement(key,c.budgetId,'settled')),
  ]).catch(async error => { const winner = await accepted(); if (winner) return; const current = await testimonial(db,id,environment,kind); if ((current?.version ?? 0) !== edit.version) return; throw error; });
  const receipt = await accepted(); return !receipt ? 'stale' : receipt.actor_id === actor && JSON.parse(receipt.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
}
export async function stagedAsset(db: PreparedDatabase, actor: string, id: string, environment: string, operation: string, staged: string): Promise<string | null> {
  if (!staged) return null;
  const receipt = await uploadReceipt(db,operation);
  if (!receipt || receipt.actor_id !== actor || receipt.content_id !== id || receipt.environment !== environment || receipt.asset_id !== staged || receipt.state === 'reserved') throw new RangeError('The replacement preview could not be verified. Select the photo again.');
  return staged;
}
export async function mediaAsset(db: PreparedDatabase, id: string, asset: string, environment: string, privatePreview: boolean): Promise<AssetRow | null> {
  return db.prepare(`SELECT a.* FROM assets a JOIN content c ON c.asset_id=a.id AND c.environment=a.environment
    WHERE c.id=? AND a.id=? AND c.kind='testimonial' AND c.environment=? ${privatePreview ? '' : "AND c.visibility='published' AND c.permission_to_publish=1 AND c.is_demo=0"}`)
    .bind(id,asset,environment).first<AssetRow>();
}
export async function reserveMediaRead(db: AtomicDatabase, now: number) {
  const capacity = new Capacity(db); const key = `media:${crypto.randomUUID()}`;
  await db.batch([...capacity.reserveStatements(key,'existing-work',MEDIA_READ_COSTS,now,now+DAY),...MEDIA_READ_COSTS.map(c => capacity.finishStatement(key,c.budgetId,'settled'))]);
}
