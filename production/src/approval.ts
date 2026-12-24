import type { AtomicDatabase } from './storage/repositories.ts';
import type { InquiryRow, QuoteRow } from './storage/records.ts';
import type { ApprovalQuote, RequestQuote } from './domain/quotes.ts';
import type { ServiceSelection } from './domain/services.ts';
import { createApprovalQuote } from './domain/quotes.ts';
import { currentPrices } from './prices.ts';
import { currentServicePolicy } from './readiness.ts';
import { calendarInterval, chicagoDay } from './calendar-time.ts';

export type ApprovalInput = { operation: string; version: number; selection: ServiceSelection; start: number; end: number;
 deadline: number; meeting: string; gear: string; personalGear: boolean; priceVersion: string; readinessVersion: string };
export type ApprovalReview = ApprovalInput & { quote: ApprovalQuote; originalId: string; revision: number };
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
 const prices = await currentPrices(db); const policy = await currentServicePolicy(db,input.selection,chicagoDay(input.start),now);
 if (prices.id!==input.priceVersion || policy.version!==input.readinessVersion || Object.keys(policy.errors).length) throw new RangeError('Rates or service readiness changed. Reload and review the current eligible service.');
 const revision = (await db.prepare('SELECT COALESCE(MAX(revision),0)+1 n FROM approvals WHERE inquiry_id=?').bind(id).first<{n:number}>())!.n;
 return {...input,meeting:input.meeting.trim(),gear:input.gear.trim(),originalId:original.id,revision,
   quote:createApprovalQuote(JSON.parse(original.snapshot_json) as RequestQuote,revision,input.selection,prices,{...policy.context,date:chicagoDay(input.start)})};
}
