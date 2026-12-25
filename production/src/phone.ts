import type { AtomicDatabase } from './storage/repositories.ts';
import type { AuditRow } from './storage/records.ts';
import { hashToken, StaffAuthError } from './staff-auth.ts';
import { validateBooking } from './domain/validation.ts';
import { selectionFromInputs } from './booking-form.ts';
import { createRequestQuote, INITIAL_PRICES } from './domain/quotes.ts';
import { currentPrices } from './prices.ts';
import { CLOSED_READINESS, currentServicePolicy } from './readiness.ts';
import { Capacity, DAY } from './storage/capacity.ts';
import { chicagoDay } from './calendar-time.ts';
import { reviewPhoneApproval } from './approval.ts';
import type { ApprovalInput } from './approval.ts';
import { Outbox } from './storage/outbox.ts';
import { readTripCatalog } from './trip-offerings.ts';

function phoneCosts(value:unknown){return [{budgetId:'intake-requests',units:3},{budgetId:'intake-reads',units:500},{budgetId:'intake-writes',units:100},{budgetId:'intake-storage',units:40000+new TextEncoder().encode(JSON.stringify(value)).byteLength*3},{budgetId:'intake-cpu',units:100}];}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
async function administrator(db:AtomicDatabase,actor:string,tyson=false) {
 if(!await db.prepare(`SELECT id FROM administrators WHERE id=? AND enabled=1 AND role IN (${tyson?"'tyson'":"'tyson','cooper'"})`).bind(actor).first()) throw new StaffAuthError(403);
}
async function receipt(db:AtomicDatabase,key:string,fingerprint:string,actor:string,id:string) {
 const row=await db.prepare('SELECT * FROM audit_entries WHERE operation_key=?').bind(key).first<AuditRow>();
 if(!row)return false;
 if(row.actor_id!==actor || row.inquiry_id!==id || JSON.parse(row.detail_json).fingerprint!==fingerprint)throw new RangeError('This operation was used for different phone booking details.');
 return true;
}
/** Standalone staff draft: no allocation, access, checkout or customer mail. */
export async function savePhoneDraft(db:AtomicDatabase,actor:string,fields:Record<string,string>,now:number):Promise<string> {
 await administrator(db,actor);
 if(Object.keys(fields).some(k=>!['csrf','operation','priceVersion','readinessVersion','catalogVersion','tripId','kind','name','email','phone','notes','date','species','lake','duration','partySize','equipment','equipmentNotes','appointmentNotes'].includes(k)) || !uuid.test(fields.operation??''))throw new RangeError('Review the phone draft form.');
 const id=`PHONE-${fields.operation}`;const key=`phone-draft:${fields.operation}`;
 const fingerprint=await hashToken(JSON.stringify({actor,fields:Object.fromEntries(Object.entries(fields).filter(([k])=>k!=='csrf').sort(([a],[b])=>a.localeCompare(b)))}));
 if(await receipt(db,key,fingerprint,actor,id))return id;
 const selection=selectionFromInputs(fields);const policy=await currentServicePolicy(db,selection,fields.date??'',now);
 const catalog=await readTripCatalog(db);
 const valid=validateBooking(fields,{...policy.context,catalog,today:chicagoDay(now)});
 if(!valid.ok)throw new RangeError(Object.values(valid.errors).join(' '));
 const prices=await currentPrices(db);
 if(prices.id!==fields.priceVersion || policy.version!==fields.readinessVersion || String(catalog.version)!==(fields.catalogVersion ?? '1'))throw new RangeError('Rates or readiness changed. Review the current draft again.');
 const quoted=createRequestQuote(id,1,valid.value.selection,prices,prices.id,{...policy.context,catalog,date:valid.value.preferredDate});
 if(!quoted.ok)throw new RangeError('Review current rates.');
 const q=quoted.quote;const b=q.breakdown;const v=valid.value;const capacity=new Capacity(db);const costs=phoneCosts({v,q});
 try {await db.batch([
  ...capacity.reserveStatements(key,'new-work',costs,now,now+DAY),
  db.prepare("INSERT INTO price_versions(id,currency,rates_json,created_at) VALUES(?,'USD',?,?) ON CONFLICT(id) DO NOTHING").bind(INITIAL_PRICES.id,JSON.stringify(INITIAL_PRICES.rates),Date.UTC(2026,9,18)),
  db.prepare(`INSERT INTO inquiries(id,reference,intent_key,kind,name,email,phone,notes,details_json,created_at,received_at,updated_at)
   VALUES(CASE WHEN EXISTS(SELECT 1 FROM administrators WHERE id=? AND enabled=1 AND role IN ('tyson','cooper'))
   AND (SELECT COALESCE(price_version_id,?) FROM current_prices WHERE singleton=1)=?
   AND (SELECT version FROM trip_catalog WHERE singleton=1)=?
   AND (SELECT COALESCE(version_id,?) FROM current_service_readiness WHERE singleton=1)=? THEN ? ELSE NULL END,?,?,?,?,?,?,?,?,?,?,?)`)
   .bind(actor,INITIAL_PRICES.id,prices.id,catalog.version,CLOSED_READINESS,policy.version,id,id,key,v.selection.kind,v.contact.name,v.contact.email,v.contact.phone,v.contact.notes,
    JSON.stringify({origin:'phone',selection:b.selection,preferredDate:v.preferredDate,equipment:v.equipment,equipmentNotes:v.equipmentNotes,appointmentNotes:v.appointmentNotes,
      ...(b.tripOffering?.season || b.tripOffering?.seasons ? { seasonalReadiness:{ version:String(b.tripOffering.version),
        windows:b.tripOffering.seasons ?? [b.tripOffering.season] } } : {})}),now,now,now),
  db.prepare(`INSERT INTO quotes(id,inquiry_id,stage,revision,price_version_id,snapshot_json,currency,base_cents,surcharge_cents,total_cents,deposit_cents,balance_cents,created_at)
   VALUES(?,?,'request',1,?,?,'USD',?,?,?,7500,?,?)`).bind(`${id}-request`,id,prices.id,JSON.stringify(q),b.baseCents,b.surchargeCents,b.totalCents,b.balanceCents,now),
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   VALUES(?,?,'administrator',?,'phone.draft',?,?,?)`).bind(crypto.randomUUID(),actor,id,key,JSON.stringify({fingerprint}),now),
  ...costs.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
 ]);}catch(error){if(!await receipt(db,key,fingerprint,actor,id))throw error;}
 return id;
}

/** One atomic batch owns quote, approval, allocation and business state. The
 * existing calendar triggers protect every active interval, including archives
 * and elapsed holds whose provider outcome has not been resolved. Exact retries
 * return their immutable receipt and never replay mutations after cancellation. */
export async function confirmPhone(db:AtomicDatabase,id:string,actor:string,input:ApprovalInput,now:number):Promise<void> {
 await administrator(db,actor,true);
 const key=`phone-confirm:${input.operation}`;const fingerprint=await hashToken(JSON.stringify({id,actor,input}));
 if(await receipt(db,key,fingerprint,actor,id))return;
 const review=await reviewPhoneApproval(db,id,input,now);const b=review.quote.breakdown;const capacity=new Capacity(db);const costs=phoneCosts(review);
 try {await db.batch([
  ...capacity.reserveStatements(key,'new-work',costs,now,now+DAY),
  db.prepare(`INSERT INTO quotes(id,inquiry_id,stage,revision,price_version_id,original_quote_id,snapshot_json,currency,base_cents,surcharge_cents,total_cents,deposit_cents,balance_cents,created_at)
   VALUES(CASE WHEN EXISTS(SELECT 1 FROM inquiries WHERE id=? AND version=? AND business_state='requested')
   AND EXISTS(SELECT 1 FROM administrators WHERE id=? AND role='tyson' AND enabled=1)
   AND EXISTS(SELECT 1 FROM audit_entries WHERE inquiry_id=? AND action='phone.draft')
   AND NOT EXISTS(SELECT 1 FROM approvals WHERE inquiry_id=?)
   AND NOT EXISTS(SELECT 1 FROM approval_preparations WHERE inquiry_id=? AND state IN ('preparing','abandoning','approved'))
   AND NOT EXISTS(SELECT 1 FROM checkout_attempts WHERE inquiry_id=?)
   AND NOT EXISTS(SELECT 1 FROM payments WHERE inquiry_id=?)
   AND NOT EXISTS(SELECT 1 FROM credits WHERE source_inquiry_id=? OR target_inquiry_id=?)
   AND (SELECT COALESCE(price_version_id,?) FROM current_prices WHERE singleton=1)=?
   AND (SELECT version FROM trip_catalog WHERE singleton=1)=?
   AND (SELECT COALESCE(version_id,?) FROM current_service_readiness WHERE singleton=1)=? THEN ? ELSE NULL END,?,'approval',?,?,?,?, 'USD',?,?,?,7500,?,?)`)
   .bind(id,input.version,actor,id,id,id,id,id,id,id,INITIAL_PRICES.id,input.priceVersion,review.catalogVersion,CLOSED_READINESS,input.readinessVersion,`${key}-quote`,id,review.revision,b.priceVersion.id,review.originalId,JSON.stringify(review.quote),b.baseCents,b.surchargeCents,b.totalCents,b.balanceCents,now),
  db.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at)
   VALUES(?,?,?,?,?,?,?,?,NULL,?,'phone',?)`).bind(key,id,`${key}-quote`,review.revision,actor,key,input.start,input.end,JSON.stringify({meeting:review.meeting,gear:review.gear,personalGear:review.personalGear}),now),
  db.prepare(`INSERT INTO calendar_allocations(id,resource,inquiry_id,approval_id,kind,state,start_at,end_at,expires_at,operation_key,created_by,created_at)
   VALUES(?,'tyson',?,?,'reservation','active',?,?,NULL,?,?,?)`).bind(`${key}-slot`,id,key,input.start,input.end,key,actor,now),
  db.prepare("UPDATE inquiries SET business_state='confirmed',version=version+1,updated_at=? WHERE id=?").bind(now,id),
  new Outbox(db).enqueueStatement({id:`${key}-mail`,inquiryId:id,eventKey:`${key}:confirmed`,recipientKey:`customer:${id}`,
   template:'customer-phone-confirmed',payload:{approval:key}},now),
  db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
   VALUES(?,?,'administrator',?,'phone.confirmed',?,?,?)`).bind(crypto.randomUUID(),actor,id,key,JSON.stringify({fingerprint,approval:key,mode:'phone',verifiedDepositCredit:0}),now),
  ...costs.map(c=>capacity.finishStatement(key,c.budgetId,'settled')),
 ]);}catch(error){if(await receipt(db,key,fingerprint,actor,id))return;if(String(error).includes('calendar interval conflicts'))throw new RangeError('This interval overlaps a hold, reservation, block or unresolved provider outcome. Review the calendar.',{cause:error});throw error;}
}
