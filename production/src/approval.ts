import type { AtomicDatabase } from './storage/repositories.ts';
import type { InquiryRow, QuoteRow } from './storage/records.ts';
import type { ApprovalQuote, RequestQuote } from './domain/quotes.ts';
import type { ServiceSelection } from './domain/services.ts';
import { createApprovalQuote } from './domain/quotes.ts';
import { currentPrices } from './prices.ts';
import { currentServicePolicy } from './readiness.ts';
import { calendarInterval, chicagoDay } from './calendar-time.ts';
import { isCalendarDate, selectedTrip, selectedTripId, serviceErrors } from './domain/services.ts';
import { readTripCatalog, readTripRevision } from './trip-offerings.ts';
import { openTripSeasons } from './domain/trip-offerings.ts';

export type ApprovalInput = { operation: string; version: number; selection: ServiceSelection; start: number; end: number;
 deadline: number; meeting: string; gear: string; personalGear: boolean; priceVersion: string; readinessVersion: string; catalogVersion?: number };
export type ApprovalReview = ApprovalInput & { quote: ApprovalQuote; originalId: string; revision: number; catalogVersion: number };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export async function reviewPhoneApproval(db: AtomicDatabase, id: string, input: ApprovalInput, now: number): Promise<ApprovalReview> {
 calendarInterval(input.start,input.end);
 if(input.start<=now || input.deadline!==0) throw new RangeError('Choose a future actual interval for the phone arrangement.');
 if (!uuid.test(input.operation) || !Number.isSafeInteger(input.version) || input.version < 1 || !input.meeting.trim() || input.meeting.length>2000
   || !input.gear.trim() || input.gear.length>2000 || typeof input.personalGear!=='boolean'
   || input.selection.kind==='fishing' && input.selection.lake==='discussion') throw new RangeError('Review the final lake, actual times, meeting and gear arrangements.');
 const row = await db.prepare("SELECT * FROM inquiries WHERE id=? AND business_state='requested' AND kind<>'recommendation' AND version=?").bind(id,input.version).first<InquiryRow>();
 if(!await db.prepare("SELECT id FROM audit_entries WHERE inquiry_id=? AND action='phone.draft' LIMIT 1").bind(id).first()
   || await db.prepare("SELECT id FROM approvals WHERE inquiry_id=? LIMIT 1").bind(id).first()
   || await db.prepare("SELECT id FROM approval_preparations WHERE inquiry_id=? AND state IN ('preparing','abandoning','approved') LIMIT 1").bind(id).first()) throw new RangeError('Only a standalone phone draft without an online approval can be confirmed here.');
 const original = await db.prepare("SELECT * FROM quotes WHERE inquiry_id=? AND stage='request' ORDER BY revision LIMIT 1").bind(id).first<QuoteRow>();
 if (!row || !original || row.kind!==input.selection.kind) throw new RangeError('This request changed or is not eligible. Reload and review it.');
 const day = chicagoDay(input.start);
 const [prices, policy, catalog] = await Promise.all([currentPrices(db),currentServicePolicy(db,input.selection,day,now),readTripCatalog(db)]);
 if (prices.id!==input.priceVersion || policy.version!==input.readinessVersion || catalog.version!==(input.catalogVersion ?? 1)) throw new RangeError('Rates or service readiness changed. Reload and review the current eligible service.');
 const revision = (await db.prepare('SELECT COALESCE(MAX(revision),0)+1 n FROM approvals WHERE inquiry_id=?').bind(id).first<{n:number}>())!.n;
 const originalRequest = JSON.parse(original.snapshot_json) as RequestQuote;
 const previous = originalRequest.breakdown.selection;
 const unpublished = !selectedTrip(previous,catalog);
 let quote: ApprovalQuote;
 if (unpublished) {
   const proposed = input.selection;
   const snapshot = originalRequest.breakdown.tripOffering;
   const historical = previous.kind === 'fishing' && previous.lake === 'discussion'
     ? await readTripRevision(db,selectedTripId(previous),snapshot?.version ?? 1) : null;
   const unchanged = selectedTripId(previous) === selectedTripId(proposed) && previous.kind === proposed.kind &&
     (previous.kind !== 'fishing' || proposed.kind === 'fishing' && (previous.lake === proposed.lake || previous.lake === 'discussion'
       && historical?.lakes.some(lake => lake.id === proposed.lake)) && previous.duration === proposed.duration && previous.partySize === proposed.partySize);
   if (!unchanged) throw new RangeError('A withdrawn trip can only be confirmed using the original selection and quoted price.');
   const historicalWindows = snapshot?.seasons ?? (historical ? openTripSeasons(historical) : []);
   const season = snapshot?.season ?? (proposed.kind === 'fishing' ? historicalWindows.find(item => item.lake === proposed.lake) : undefined);
   if (snapshot?.seasonMode === 'unset' || snapshot?.seasonMode === 'seasonal' &&
       (!season?.open || !season.approach.trim() || !season.equipment.trim() || !isCalendarDate(season.startsOn) ||
        !isCalendarDate(season.endsOn) || !(season.startsOn <= day && day <= season.endsOn))
       || !snapshot && Object.keys(policy.errors).length) {
     throw new RangeError('Choose an actual date inside an eligible season for the original trip and lake.');
   }
   const selection = previous.kind === 'fishing' && proposed.kind === 'fishing' && previous.lake === 'discussion'
     ? { ...previous, lake:proposed.lake, lakeName:historical!.lakes.find(lake => lake.id === proposed.lake)!.name } : previous;
   quote = { stage:'approval', revision, approvedDate:day, originalRequest,
     breakdown:{ ...originalRequest.breakdown, selection, ...(snapshot ? { tripOffering:{ ...snapshot,season:season ?? null } } : {}) } };
 } else {
   const context = {...policy.context,catalog,date:day};
   const errors = serviceErrors(input.selection,context);
   if (Object.keys(errors).length) throw new RangeError(Object.values(errors).join(' '));
   quote = createApprovalQuote(originalRequest,revision,input.selection,prices,context);
 }
 return {...input,catalogVersion:catalog.version,selection:quote.breakdown.selection,meeting:input.meeting.trim(),gear:input.gear.trim(),originalId:original.id,revision,quote};
}
