import { Repositories } from '../src/storage/repositories.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { INITIAL_PRICES, createRequestQuote } from '../src/domain/quotes.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import type { ApprovalInput } from '../src/approval.ts';
import { Stripe } from '../src/stripe.ts';
import { STRIPE_CONFIG, STRIPE_NOW } from './stripe-fixture.ts';
export const APPROVAL_NOW=STRIPE_NOW;
export const APPROVAL_SECRET='d'.repeat(64);
export function approvalInput(patch:Partial<ApprovalInput>={}):ApprovalInput {
 return {operation:crypto.randomUUID(),version:1,selection:{kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:4},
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
/** Disposable offline dependency only: never imported into the Worker. */
export function syntheticApprovalStripe(clock:()=>number=()=>APPROVAL_NOW) {
 const sessions=new Map<string,Record<string,unknown>>(); const calls:{path:string;body:string;key:string|null}[]=[];
 let lost=0; let lostExpiry=0; let unavailable=false; let permanent=false; let onCreate:(()=>Promise<void>)|undefined; let onGet:(()=>Promise<void>)|undefined;
 let onExpire:(()=>Promise<void>)|undefined;
 const stripe=new Stripe(STRIPE_CONFIG,async (url,init)=>{
   const path=new URL(String(url)).pathname; const key=new Headers(init?.headers).get('Idempotency-Key');
   const body=String(init?.body??''); calls.push({path,body,key});
   if(unavailable) throw new Error('Synthetic outage');
   if(init?.method==='GET') { await onGet?.(); const s=sessions.get(path.split('/').at(-1)!); if(!s) return new Response(null,{status:404});
     if(s.status==='open' && Number(s.expires_at)*1000<=clock()) {s.status='expired';s.url=null;} return Response.json(s); }
   if(path.endsWith('/expire')) { await onExpire?.(); const s=sessions.get(path.split('/').at(-2)!); if(!s || s.status==='complete') return new Response(null,{status:400}); s.status='expired';s.url=null;
     if(lostExpiry-->0) throw new Error('Synthetic lost expiry'); return Response.json(s); }
   if(permanent) return new Response(null,{status:400});
   const p=new URLSearchParams(body); const id=`cs_test_${p.get('metadata[attempt]')!.replaceAll('-','_')}`;
   let s=sessions.get(id);
   if(!s) { s={id,object:'checkout.session',livemode:false,mode:'payment',currency:'usd',amount_total:7500,client_reference_id:p.get('client_reference_id'),
     metadata:Object.fromEntries(['booking','approval','attempt','generation','environment'].map(k=>[k,p.get(`metadata[${k}]`)])),
     payment_method_types:['card'],payment_link:null,recovered_from:null,after_expiration:null,status:'open',payment_status:'unpaid',payment_intent:null,
     created:Math.floor(clock()/1000),expires_at:Number(p.get('expires_at')),url:'https://checkout.stripe.com/c/pay/synthetic'}; sessions.set(id,s); }
   await onCreate?.(); if(lost-->0) throw new Error('Synthetic lost response'); return Response.json(s);
 });
 return {stripe,sessions,calls,lose:(n=1)=>{lost=n;},loseExpiry:()=>{lostExpiry=1;},outage:(value=true)=>{unavailable=value;},fail:()=>{permanent=true;},created:(fn:()=>Promise<void>)=>{onCreate=fn;},retrieved:(fn:()=>Promise<void>)=>{onGet=fn;},expiring:(fn:()=>Promise<void>)=>{onExpire=fn;}};
}
