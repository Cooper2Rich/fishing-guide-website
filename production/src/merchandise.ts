import type { AtomicDatabase,PreparedDatabase } from './storage/repositories.ts';
import { Capacity,DAY } from './storage/capacity.ts';
import { CONTENT_COSTS } from './testimonials.ts';
import { hashToken } from './staff-auth.ts';
import { providerUrl,SQUARE_IMAGE_ORIGIN,squareDisplay } from './square.ts';
import type { MerchDisplay,SquarePolicy,SquareReader } from './square.ts';

export type Feature={id:string;version:number;item_id:string;image_id:string;listing_url:string;image_url:string;alt:string;proof:string;featured:number;ready:number;ready_display_json:string|null;actor_id:string;operation:string;updated_at:number};
export type CachedFeature=Feature&{feature_version:number|null;display_json:string|null;success_at:number|null;failed_at:number|null};
export const FRESH=15*60_000;export const EXPIRE=30*60_000;
export function merchId(value:string){if(!/^[a-f0-9-]{36}$/.test(value))throw new RangeError('Invalid feature reference.');return value;}
const projection='SELECT f.*,c.feature_version,c.display_json,c.success_at,c.failed_at FROM merch_features f LEFT JOIN merch_display_cache c ON c.feature_id=f.id';
export async function feature(db:PreparedDatabase,id:string):Promise<CachedFeature|null>{return db.prepare(projection+' WHERE f.id=?').bind(merchId(id)).first<CachedFeature>();}
export async function features(db:PreparedDatabase,removed=false,before=Number.MAX_SAFE_INTEGER,beforeId='~'):Promise<CachedFeature[]> {return(await db.prepare(projection+' WHERE f.featured=? AND (f.updated_at<? OR f.updated_at=? AND f.id<?) ORDER BY f.updated_at DESC,f.id DESC LIMIT 25').bind(removed?0:1,before,before,beforeId).all<CachedFeature>()).results;}
export function visibleFeature(row:CachedFeature,policy:SquarePolicy,now:number):{display:MerchDisplay;stale:boolean;buy:boolean}|null {
  if(!policy.enabled)return null;
  if(!row.featured||row.version!==row.feature_version||row.success_at===null||now<row.success_at||!row.display_json)return null;
  const age=now-row.success_at;const stale=age>=FRESH;
  if(age>=EXPIRE||stale&&!(row.failed_at!==null&&row.failed_at>=row.success_at&&row.failed_at<=now))return null;
  try {const display=JSON.parse(row.display_json) as MerchDisplay;
    if(display.listing!==row.listing_url||display.image!==row.image_url||providerUrl(display.listing,policy.origin)!==display.listing||providerUrl(display.image,SQUARE_IMAGE_ORIGIN)!==display.image||typeof display.name!=='string'||!Array.isArray(display.variants)||!display.variants.length||display.variants.length>250||display.variants.some(v=>typeof v.name!=='string'||v.cents!==null&&(!Number.isSafeInteger(v.cents)||v.cents<0)))return null;
    return {display,stale,buy:!stale&&Boolean(row.ready)&&row.ready_display_json===row.display_json&&display.variants.every(v=>v.cents!==null)&&policy.fulfillmentProof};
  }catch{return null;}
}
export function featureEdit(fields:Record<string,string>,policy:SquarePolicy) {
  if(Object.keys(fields).some(k=>!['csrf','operation','version','action','item','image','listing','photo','alt','proof','publication','permission','ready'].includes(k)))throw new RangeError('Use the visible reference fields.');
  merchId(fields.operation??'');if(!/^\d{1,9}$/.test(fields.version??''))throw new RangeError('Review the current version.');
  const text=(key:string,max:number)=>{const value=(fields[key]??'').trim();if(!value||Array.from(value).length>max||Array.from(value).some(c=>c.charCodeAt(0)<32))throw new RangeError(`Review ${key}.`);return value;};
  const item=text('item',192);const image=text('image',192);if(![item,image].every(id=>/^[A-Za-z0-9_-]+$/.test(id)))throw new RangeError('Use exact Square object references.');
  if(fields.publication!=='1'||fields.permission!=='1')throw new RangeError('Confirm actual image permission and independently verified published listing.');
  if(!['','1'].includes(fields.ready??''))throw new RangeError('Review readiness.');
  return {version:Number(fields.version),item_id:item,image_id:image,listing_url:providerUrl(text('listing',1000),policy.origin),image_url:providerUrl(text('photo',1000),SQUARE_IMAGE_ORIGIN),alt:text('alt',160),proof:text('proof',400),ready:fields.ready==='1'?1:0};
}
/** Immutable revision and operation audit with a CAS. An accepted retry only
 * returns its receipt, and cannot undo a later removal or readiness change. */
export async function saveFeature(db:AtomicDatabase,actor:string,id:string,fields:Record<string,string>,policy:SquarePolicy,now:number):Promise<'saved'|'stale'> {
  merchId(id);merchId(fields.operation??'');const remove=fields.action==='remove';if(!remove&&fields.action!=='feature')throw new RangeError('Unknown reference action.');
  if(remove&&Object.keys(fields).some(k=>!['csrf','operation','version','action'].includes(k)))throw new RangeError('Use the removal form.');
  if(!/^\d{1,9}$/.test(fields.version??''))throw new RangeError('Review the version.');
  const current=await db.prepare('SELECT * FROM merch_features WHERE id=?').bind(id).first<Feature>();
  const edit=remove?null:featureEdit(fields,policy);const version=Number(fields.version);const key=`merch:${fields.operation}`;
  const fingerprint=await hashToken(JSON.stringify({actor,id,remove,version,edit}));
  const receipt=()=>db.prepare('SELECT actor_id,detail_json FROM audit_entries WHERE operation_key=?').bind(key).first<{actor_id:string;detail_json:string}>();
  const prior=await receipt();if(prior){if(prior.actor_id===actor&&JSON.parse(prior.detail_json).fingerprint===fingerprint)return 'saved';throw new RangeError('Operation belongs to different details.');}
  if(remove&&!current)return 'stale';
  const data=remove?current!:edit!;const capacity=new Capacity(db);
  let approvedDisplay:string|null=null;
  if(!remove&&data.ready){
    const cached=await feature(db,id);const shown=cached?visibleFeature(cached,policy,now):null;
    if(!cached||!shown||shown.stale||shown.display.variants.some(v=>v.cents===null)||['item_id','image_id','listing_url','image_url'].some(k=>data[k as keyof typeof data]!==current?.[k as keyof Feature]))throw new RangeError('Refresh the exact current references and review every USD variant price before Tyson readiness approval.');
    approvedDisplay=cached.display_json;
  }
  const snapshot=remove?{...current,featured:0,ready:0,ready_display_json:null}:{...edit,ready_display_json:approvedDisplay};
  const enabled=`EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper') ${!remove&&data.ready?'AND role=\'tyson\'':''})`;
  await db.batch([
    ...capacity.reserveStatements(key,'existing-work',CONTENT_COSTS,now,now+DAY),
    db.prepare(`INSERT INTO merch_features(id,version,item_id,image_id,listing_url,image_url,alt,proof,featured,ready,ready_display_json,actor_id,operation,updated_at)
      SELECT ?,1,?,?,?,?,?,?,1,?,?,?,?,? WHERE ?=0 AND ${enabled} AND NOT EXISTS(SELECT 1 FROM merch_features WHERE id=?)`).bind(id,data.item_id,data.image_id,data.listing_url,data.image_url,data.alt,data.proof,data.ready,approvedDisplay,actor,fields.operation!,now,version,actor,id),
    db.prepare(`UPDATE merch_features SET version=version+1,item_id=?,image_id=?,listing_url=?,image_url=?,alt=?,proof=?,featured=?,ready=?,ready_display_json=?,actor_id=?,operation=?,updated_at=? WHERE id=? AND version=? AND ${enabled}`)
      .bind(data.item_id,data.image_id,data.listing_url,data.image_url,data.alt,data.proof,remove?0:1,remove?0:data.ready,approvedDisplay,actor,fields.operation!,now,id,version,actor),
    db.prepare(`INSERT INTO merch_revisions(feature_id,version,snapshot_json,actor_id,created_at) SELECT CASE WHEN EXISTS(SELECT 1 FROM merch_features WHERE id=? AND version=? AND operation=?) THEN ? ELSE NULL END,?,?,?,?`)
      .bind(id,version+1,fields.operation!,id,version+1,JSON.stringify(snapshot),actor,now),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at) VALUES(?,?,'administrator','merch.feature',?,?,?)`).bind(crypto.randomUUID(),actor,key,JSON.stringify({fingerprint,id,version:version+1,removed:remove}),now),
    ...CONTENT_COSTS.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
  ]).catch(async error=>{if(await receipt())return;if(((await db.prepare('SELECT version FROM merch_features WHERE id=?').bind(id).first<{version:number}>())?.version??0)!==version)return;throw error;});
  const accepted=await receipt();if(!accepted)return 'stale';if(accepted.actor_id!==actor||JSON.parse(accepted.detail_json).fingerprint!==fingerprint)throw new RangeError('Operation belongs to different details.');return 'saved';
}
/** One explicit refresh per request, guarded before provider dispatch. Failed
 * results never move success_at. In-flight obsolete results cannot restore data. */
export async function refreshFeature(db:AtomicDatabase,actor:string,id:string,version:number,operation:string,policy:SquarePolicy,reader:SquareReader,now:number):Promise<string> {
  merchId(id);merchId(operation);if(!Number.isSafeInteger(version)||version<1)throw new RangeError('Review feature version.');
  const receipt=()=>db.prepare('SELECT * FROM merch_refreshes WHERE operation=?').bind(operation).first<{feature_id:string;feature_version:number;actor_id:string;state:string}>();
  const replay=(prior:NonNullable<Awaited<ReturnType<typeof receipt>>>)=>{if(prior.feature_id!==id||prior.feature_version!==version||prior.actor_id!==actor)throw new RangeError('Refresh belongs to a different reference.');return prior.state;};
  const prior=await receipt();if(prior)return replay(prior);
  if(!reader.enabled)return 'unavailable';
  const feature=await db.prepare('SELECT * FROM merch_features WHERE id=? AND version=? AND featured=1').bind(id,version).first<Feature>();if(!feature)return 'obsolete';
  const capacity=new Capacity(db);const key=`merch-refresh:${operation}`;
  let dispatched=false;
  await db.batch([
    db.prepare(`INSERT INTO merch_refreshes(operation,feature_id,feature_version,actor_id,state,started_at) SELECT ?,?,?,CASE WHEN EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper')) AND EXISTS(SELECT 1 FROM merch_features WHERE id=? AND version=? AND featured=1) AND NOT EXISTS(SELECT 1 FROM merch_refreshes WHERE feature_id=? AND started_at>?) THEN ? ELSE NULL END,'running',?`).bind(operation,id,version,actor,id,version,id,now-60_000,actor,now),
    ...capacity.reserveStatements(key,'new-work',CONTENT_COSTS,now,now+DAY),
    ...CONTENT_COSTS.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
  ]).then(()=>{dispatched=true;}).catch(async error=>{const winner=await receipt();if(winner){replay(winner);return;}throw error;});
  if(!dispatched){const winner=await receipt();return winner?replay(winner):'unavailable';}
  if((await receipt())?.state!=='running')return (await receipt())?.state??'unavailable';
  let display:MerchDisplay|null=null;let invalid=false;
  try {const raw=await reader.retrieve(feature.item_id);try{display=squareDisplay(raw,feature,policy);}catch{invalid=true;}}catch{ /* Provider failure may use bounded stale data. */ }
  const active='EXISTS(SELECT 1 FROM merch_features WHERE id=? AND version=? AND featured=1)';
  await db.batch([
    db.prepare(`INSERT INTO merch_display_cache(feature_id,feature_version,display_json,success_at,failed_at) SELECT ?,?,?,?,? WHERE ${active} ON CONFLICT(feature_id) DO UPDATE SET feature_version=excluded.feature_version,display_json=CASE WHEN ?=1 THEN NULL WHEN excluded.display_json IS NOT NULL THEN excluded.display_json WHEN merch_display_cache.feature_version=excluded.feature_version THEN merch_display_cache.display_json ELSE NULL END,success_at=CASE WHEN ?=1 THEN NULL WHEN excluded.success_at IS NOT NULL THEN excluded.success_at WHEN merch_display_cache.feature_version=excluded.feature_version THEN merch_display_cache.success_at ELSE NULL END,failed_at=excluded.failed_at`)
      .bind(id,version,display?JSON.stringify(display):null,display?now:null,display?null:now,id,version,invalid?1:0,invalid?1:0),
    db.prepare(`UPDATE merch_refreshes SET state=CASE WHEN ${active} THEN ? ELSE 'obsolete' END,finished_at=? WHERE operation=? AND state='running'`).bind(id,version,display?'refreshed':'failed',now,operation),
  ]);
  return (await receipt())!.state;
}
