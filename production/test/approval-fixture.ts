import { Repositories } from '../src/storage/repositories.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { INITIAL_PRICES, createRequestQuote } from '../src/domain/quotes.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import type { ApprovalInput } from '../src/approval.ts';
import { STAFF_NOW } from './staff-fixture.ts';
export const APPROVAL_NOW=STAFF_NOW;
export const APPROVAL_SECRET='d'.repeat(64);
export function approvalInput(patch:Partial<ApprovalInput>={}):ApprovalInput {
 return {operation:crypto.randomUUID(),version:1,selection:{kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:3},
   start:APPROVAL_NOW+4*86400000,end:APPROVAL_NOW+4*86400000+3600000,deadline:APPROVAL_NOW+72*3600000,
   meeting:'Cedar Creek ramp · call at arrival',gear:'Guide supplies tackle; personal rods allowed',personalGear:true,
   priceVersion:INITIAL_PRICES.id,readinessVersion:'unconfigured',...patch};
}
export async function seedApproval(db:AtomicDatabase,ids=['REQUEST-A','REQUEST-B'],now=APPROVAL_NOW) {
 await db.prepare("INSERT INTO administrators(id,google_subject,role,created_at) VALUES('owner-fixture','synthetic-tyson','tyson',?) ON CONFLICT(id) DO NOTHING").bind(now).run();
 await db.prepare("INSERT INTO administrators(id,google_subject,role,created_at) VALUES('admin-fixture','synthetic-cooper','cooper',?) ON CONFLICT(id) DO NOTHING").bind(now).run();
 const r=new Repositories(db); await r.insertPriceVersion(INITIAL_PRICES,now,null);
 for(const id of ids) {
   const input=approvalInput();
   await db.prepare(`INSERT INTO inquiries(id,reference,intent_key,kind,name,email,phone,details_json,created_at,received_at,updated_at)
     VALUES(?,?,?,'fishing','Synthetic approval angler','angler@example.invalid','903-555-0100',?,?,?,?)`)
     .bind(id,id,`intent-${id}`,JSON.stringify({selection:input.selection,equipment:'personal'}),now,now,now).run();
   const quote=createRequestQuote(id,1,input.selection,INITIAL_PRICES,INITIAL_PRICES.id,{date:'2026-10-25'});
   if(!quote.ok) throw new Error('Synthetic quote failed'); await r.insertQuote(`${id}-original`,id,quote.quote,null,now);
 }
 // The exact production measurements/admission guards still run in fixtures.
 for(const sql of localBudgetSql(now,0).split(';').filter(v=>v.trim())) await db.prepare(sql).run();
}
