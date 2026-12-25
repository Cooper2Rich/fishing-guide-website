import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { hashToken } from './staff-auth.ts';
import { Capacity, DAY } from './storage/capacity.ts';
import { currentStaffSql, privacyAuthorization, staffBindings } from './record-privacy.ts';

export const EXPORT_RECORDS=10;
export const EXPORT_ROWS=1000;
export const EXPORT_BYTES=1_000_000;
export function selectedExport(fields:Record<string,string>) {
 if(Object.keys(fields).some(k=>!['csrf','ids','count','stage','fingerprint'].includes(k))||!['review','download'].includes(fields.stage??''))throw new RangeError('Use the selected export form.');
 const ids=(fields.ids??'').trim().split(/\s+/);
 if(!ids.length||ids.length>EXPORT_RECORDS||ids.some(id=>!id||id.length>100||!/^[a-zA-Z0-9_-]+$/.test(id))||new Set(ids).size!==ids.length||String(ids.length)!==fields.count)throw new RangeError('Select 1–10 distinct record IDs and confirm their exact count.');
 return ids.sort();
}
/** Quoting alone does not stop spreadsheet formulas. Prefix any dangerous
 * string even behind Unicode whitespace or ASCII control characters. Numbers
 * are separately typed, and never derived from customer strings. */
export function csvCell(value:unknown):string {
 let text=value===null||value===undefined?'':String(value);
 // eslint-disable-next-line no-control-regex -- ASCII controls can precede spreadsheet formulas.
 if(typeof value!=='number'&&/^[\s\u0000-\u0020\u007f-\u009f]*[=+\-@]/u.test(text))text="'"+text;
 return '"'+text.replaceAll('"','""')+'"';
}
type Row=Record<string,string|number|null>;
const columns=['type','record_id','reference','kind','name','email','phone','notes','follow_up','business_state','archived','source_recommendation_id','created_at','received_at','updated_at','version','quote_id','stage','revision','price_version_id','original_quote_id','currency','base_cents','surcharge_cents','total_cents','deposit_cents','balance_cents','payment_id','provider','provider_payment_id','payment_kind','payment_state','amount_cents','occurred_at','refund_id','provider_refund_id','refund_state','audit_action','audit_at'] as const;
const selectionPaths={service:'kind',species:'species',lake:'lake',duration:'duration',party_size:'partySize',location:'location',
 trip_name:'tripName',lake_name:'lakeName',meeting_area:'meetingArea'};
const selectionProjection=(prefix:string)=>Object.fromEntries(Object.entries(selectionPaths).map(([key,path])=>[key,prefix+'.'+path]));
const detailPaths={...selectionProjection('selection'),preferred_date:'preferredDate',equipment:'equipment',equipment_notes:'equipmentNotes',appointment_notes:'appointmentNotes',recommended_water:'water',other_water:'otherWater'};
const quotePaths={...selectionProjection('breakdown.selection'),preferred_date:'preferredDate',approved_date:'approvedDate',base_rate_key:'breakdown.baseRateKey',additional_anglers:'breakdown.additionalAnglers',
 trip_offering_id:'breakdown.tripOffering.id',trip_version:'breakdown.tripOffering.version',season_mode:'breakdown.tripOffering.seasonMode',
 season_starts_on:'breakdown.tripOffering.season.startsOn',season_ends_on:'breakdown.tripOffering.season.endsOn',
 season_approach:'breakdown.tripOffering.season.approach',season_equipment:'breakdown.tripOffering.season.equipment',season_windows:'breakdown.tripOffering.seasons',third_angler_rate:'breakdown.tripOffering.thirdAnglerCents',
 rate_bass_half:'breakdown.priceVersion.rates.base.bassHalf',rate_bass_full:'breakdown.priceVersion.rates.base.bassFull',rate_crappie_half:'breakdown.priceVersion.rates.base.crappieHalf',rate_crappie_full:'breakdown.priceVersion.rates.base.crappieFull',rate_hybrids_half:'breakdown.priceVersion.rates.base.hybridsHalf',rate_electronics:'breakdown.priceVersion.rates.base.electronics',rate_extra_one:'breakdown.priceVersion.rates.extraOne',rate_extra_two:'breakdown.priceVersion.rates.extraTwo'};
const arrangementPaths={meeting:'meeting',gear:'gear',personal_gear:'personalGear'};
const projection=(column:string,paths:Record<string,string>)=>Object.entries(paths).map(([name,path])=>`CASE WHEN json_type(${column},'$.${path}') IN (${name === 'season_windows' ? "'array'" : "'text','integer','real','true','false'"}) THEN json_extract(${column},'$.${path}') END ${name}`).join(',');
const allColumns=[...columns,...new Set([...Object.keys(detailPaths),...Object.keys(quotePaths)]),'approval_id','start_at','end_at','booking_deadline_at','mode',...Object.keys(arrangementPaths)];
export async function collectExport(db:AtomicDatabase,ids:string[]) {
 selectedExport({ids:ids.join(' '),count:String(ids.length),stage:'review'});
 const placeholders=ids.map(()=>'?').join(',');const limit=EXPORT_ROWS+1;
 // Atomic batch gives a coherent scope; every projection is an explicit
 // allowlist. Never export raw JSON recipes, credentials, access/session hashes,
 // provider payloads, card fields, or SQL supplied by a browser.
 const queries=[
  `SELECT 'record' type,id record_id,reference,kind,name,email,phone,notes,follow_up,business_state,archived,source_recommendation_id,created_at,received_at,updated_at,version,${projection('details_json',detailPaths)} FROM inquiries WHERE id IN (${placeholders}) AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=inquiries.id) ORDER BY id LIMIT 11`,
  `SELECT 'quote' type,inquiry_id record_id,id quote_id,stage,revision,price_version_id,original_quote_id,currency,base_cents,surcharge_cents,total_cents,deposit_cents,balance_cents,created_at,${projection('snapshot_json',quotePaths)} FROM quotes WHERE inquiry_id IN (${placeholders}) ORDER BY inquiry_id,revision,stage LIMIT ${limit}`,
  `SELECT 'approval' type,inquiry_id record_id,id approval_id,quote_id,revision,start_at,end_at,booking_deadline_at,mode,created_at,${projection('arrangements_json',arrangementPaths)} FROM approvals WHERE inquiry_id IN (${placeholders}) ORDER BY inquiry_id,revision LIMIT ${limit}`,
  `SELECT 'payment' type,inquiry_id record_id,id payment_id,provider,provider_payment_id,kind payment_kind,state payment_state,amount_cents,currency,occurred_at,received_at FROM payments WHERE inquiry_id IN (${placeholders}) ORDER BY inquiry_id,received_at,id LIMIT ${limit}`,
  `SELECT 'refund' type,p.inquiry_id record_id,r.id refund_id,r.provider_refund_id,r.state refund_state,r.amount_cents,r.currency,r.occurred_at,r.received_at FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.inquiry_id IN (${placeholders}) ORDER BY p.inquiry_id,r.received_at,r.id LIMIT ${limit}`,
  `SELECT 'audit' type,inquiry_id record_id,action audit_action,created_at audit_at FROM audit_entries WHERE inquiry_id IN (${placeholders}) ORDER BY inquiry_id,created_at,id LIMIT ${limit}`,
 ];
 const result=await db.batch(queries.map(sql=>db.prepare(sql).bind(...ids))) as {results:Row[]}[];
 const records=result[0]!.results;
 if(records.length!==ids.length||ids.some(id=>!records.some(r=>r.record_id===id)))throw new RangeError('Selected scope changed or a record is unavailable. No partial export was produced.');
 const rows=result.flatMap(r=>r.results);
 if(rows.length>EXPORT_ROWS)throw new RangeError('Selected history exceeds 1,000 export rows. Choose a smaller scope; no history was truncated.');
 const csv='\ufeff'+[allColumns.map(csvCell).join(','),...rows.map(row=>allColumns.map(k=>csvCell(row[k])).join(','))].join('\r\n')+'\r\n';
 if(new TextEncoder().encode(csv).byteLength>EXPORT_BYTES)throw new RangeError('Selected export exceeds 1 MB. Choose a smaller scope; no partial download was produced.');
 return {csv,records:records.length,rows:rows.length,fingerprint:await hashToken(csv),versions:records.map(r=>({id:r.record_id,version:r.version}))};
}
export async function reviewedExport(db:AtomicDatabase,actor:StaffActor,ids:string[],expected:string|null,now:number) {
 await privacyAuthorization(db,actor,now);
 const plan=[{budgetId:'intake-requests',units:2},{budgetId:'intake-reads',units:20000},{budgetId:'intake-writes',units:25},{budgetId:'intake-storage',units:3000},{budgetId:'intake-cpu',units:100}];
 const capacity=new Capacity(db);const operation=`export:${crypto.randomUUID()}`;
 await db.batch(capacity.reserveStatements(operation,'existing-work',plan,now,now+DAY));
 try{
  const exported=await collectExport(db,ids);
  if(expected!==null&&(!/^[a-f0-9]{64}$/.test(expected)||expected!==exported.fingerprint))throw new RangeError('Selected records or history changed after review. Review the current scope and counts again.');
  await db.batch([
   db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
    SELECT CASE WHEN ${currentStaffSql} AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN inquiries i ON i.id=json_extract(j.value,'$.id') WHERE i.id IS NULL OR i.version<>json_extract(j.value,'$.version') OR EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=i.id)) THEN ? ELSE NULL END,?,'administrator',?,?,?,?`)
    .bind(...staffBindings(actor,now),JSON.stringify(exported.versions),crypto.randomUUID(),actor.id,expected===null?'records.export-reviewed':'records.exported',operation,JSON.stringify({ids,count:ids.length,rows:exported.rows}),now),
   ...plan.map(c=>capacity.finishStatement(operation,c.budgetId,'settled')),
  ]);
  return exported;
 }catch(error){await db.batch(plan.map(c=>capacity.finishStatement(operation,c.budgetId,'settled')));throw error;}
}
