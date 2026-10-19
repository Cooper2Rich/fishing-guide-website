import type { AtomicDatabase } from './storage/repositories.ts';
import type { OutboxRow, ApprovalRow, InquiryRow } from './storage/records.ts';
import type { ResendConfig } from './resend.ts';
import { mailbox } from './resend.ts';
import { reconstructCustomerLink } from './customer-access.ts';
import { digest, object } from './stripe.ts';

export type MailRecipe = { version:1; from:string; to:string; origin:string; recipientHash:string; subject:string; text:string;
 fullIssuance:string|null; paymentIssuance:string|null };
export type StoredRecipe = {outbox_id:string;correlation:string;recipe_json:string;body_hash:string;created_at:number;first_dispatch_at:number|null;dispatches:number};
export class ObsoleteMail extends Error {}
const time=(n:number)=>new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeStyle:'short',timeZone:'America/Chicago'}).format(n)+' (America/Chicago)';
const money=(n:number)=>`$${(n/100).toFixed(2)}`;
/** This is the sole logical recipient resolver. Browser fields cannot select
 * headers, templates, sender, cc, bcc or reply-to. */
export async function mailRecipe(db:AtomicDatabase,row:OutboxRow,config:ResendConfig,now:number):Promise<MailRecipe>{
 const fail=():never=>{throw new ObsoleteMail();};
 const inquiry=row.inquiry_id?await db.prepare('SELECT * FROM inquiries WHERE id=? AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=inquiries.id)').bind(row.inquiry_id).first<InquiryRow>():null;
 if(!inquiry)return fail();
 const payload=object(JSON.parse(row.payload_json));let text:string;let subject:string;let full:string|null=null;let payment:string|null=null;let recipient:string;
 if(row.recipient_key==='tyson'){
  if(!['staff-request-received','staff-recommendation-received','staff-checkout-recovery'].includes(row.template))return fail();
  if(row.template==='staff-request-received'&&inquiry.kind==='recommendation'||row.template==='staff-recommendation-received'&&inquiry.kind!=='recommendation')return fail();
  if(row.template==='staff-checkout-recovery'&&!await db.prepare('SELECT approval_id FROM checkout_lifecycles WHERE approval_id=? AND exception_code IS NOT NULL').bind(String(payload.approval??'')).first())return fail();
  recipient=config.tyson;subject=row.template==='staff-checkout-recovery'?'Trip checkout needs review':inquiry.kind==='recommendation'?'Lake recommendation received':'Trip request received';
  text=`${subject}. Reference: ${inquiry.reference}. Review the protected workspace: ${config.origin}/guide/requests/${encodeURIComponent(inquiry.id)}\nA request is not a confirmed reservation.`;
 }else{
  if(row.recipient_key!==`customer:${inquiry.id}`||inquiry.kind==='recommendation'||!mailbox(inquiry.email))return fail();
  recipient=inquiry.email;
  const a=await db.prepare('SELECT * FROM approvals WHERE inquiry_id=? ORDER BY revision DESC LIMIT 1').bind(inquiry.id).first<ApprovalRow>();
  const refundNotice=['customer-refund-pending','customer-refund-succeeded'].includes(row.template);
  if(!a||!refundNotice&&['requested','preparing-approval'].includes(inquiry.business_state))return fail();
  const current=payload.approval===a.id;const state=inquiry.business_state;
  const trip=()=>`Trip: ${time(a.start_at)}. Reference: ${inquiry.reference}.`;
  if(row.template==='customer-approved-deposit'){
   if(!current||state!=='awaiting-deposit'||a.mode!=='online'||!a.booking_deadline_at||a.booking_deadline_at<=now
    ||await db.prepare("SELECT event_id FROM verified_checkout_events WHERE inquiry_id=? AND (paid=1 OR status='complete') LIMIT 1").bind(inquiry.id).first())return fail();
   full=typeof payload.fullIssuance==='string'?payload.fullIssuance:null;payment=typeof payload.paymentIssuance==='string'?payload.paymentIssuance:null;
   if(!full||!payment)return fail();
   const links=(await db.prepare(`SELECT l.id,p.scope FROM customer_link_issuances l JOIN private_access p ON p.token_hash=l.token_hash
    WHERE l.approval_id=? AND p.inquiry_id=? AND ((l.id=? AND p.scope='full-record') OR (l.id=? AND p.scope='payment-only'))`).bind(a.id,inquiry.id,full,payment).all()).results;
   if(links.length!==2)return fail();
   subject='Tyson approved your trip: deposit required';
   text=`${trip()}\nPay the $75 deposit by ${time(a.booking_deadline_at)} to confirm your reservation. The full-record link lasts 24 hours from issuance. The separate payment-only link follows the original deposit deadline.\nCall Tyson at (903) 286-3878 for help.`;
  }else if(row.template==='customer-payment-confirmed'){
   if(!current||state!=='confirmed'||!await db.prepare('SELECT approval_id FROM deposit_confirmations WHERE approval_id=? AND payment_id=?').bind(a.id,String(payload.payment??'')).first())return fail();
   subject='Your trip reservation is confirmed';text=`${trip()}\nYour $75 deposit was verified. Tyson collects the remaining trip balance directly. Keep your original payment receipt.`;
  }else if(row.template==='customer-phone-confirmed'){
   if(!current||state!=='confirmed'||a.mode!=='phone'||!await db.prepare("SELECT id FROM audit_entries WHERE operation_key=? AND action='phone.confirmed'").bind(a.operation_key).first())return fail();
   subject='Tyson confirmed your phone booking';text=`${trip()}\nTyson confirmed this arrangement by phone. No online deposit payment is recorded by this confirmation. Tyson collects the arranged trip balance directly. Call Tyson at (903) 286-3878 for details.`;
  }else if(row.template==='customer-change-approved'){
   if(!current||state!=='confirmed'||!await db.prepare("SELECT id FROM change_operations WHERE id=? AND replacement_id=? AND action='transfer'").bind(row.event_key,a.id).first())return fail();
   const credit=await db.prepare("SELECT amount_cents FROM credits WHERE current_approval_id=? AND state='available' AND forfeited_at IS NULL").bind(a.id).first<{amount_cents:number}>();
   subject='Tyson approved your new trip date';text=`${trip()}\n${credit?`${money(credit.amount_cents)} of your original deposit is applied to this replacement trip.`:'This trip is arranged by phone; no online deposit credit is recorded.'} No new online checkout or deposit deadline was created. Your previous full-record link needs reissue for the new approval; call Tyson at (903) 286-3878.`;
  }else if(row.template==='customer-cancelled'){
   if(state!=='cancelled'||!await db.prepare('SELECT id FROM change_operations WHERE id=? AND inquiry_id=? AND approval_id=? AND replacement_id IS NULL').bind(row.event_key,inquiry.id,String(payload.approval??'')).first())return fail();
   subject='Trip cancellation recorded';text=`Reference: ${inquiry.reference}. Your trip cancellation has been recorded. This message does not claim a completed refund. Call Tyson at (903) 286-3878 to discuss your recorded arrangement.`;
  }else if(['customer-refund-pending','customer-refund-succeeded'].includes(row.template)){
   const refund=await db.prepare('SELECT r.id,r.state,r.amount_cents FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=? AND p.inquiry_id=?').bind(String(payload.refund??''),inquiry.id).first<{id:string;state:string;amount_cents:number}>();
   if(!refund||refund.amount_cents!==7500||refund.state!==(row.template==='customer-refund-pending'?'pending':'succeeded'))return fail();
   subject=refund.state==='succeeded'?'Your $75 refund was verified':'Your $75 refund is pending';
   text=`Reference: ${inquiry.reference}. ${refund.state==='succeeded'?'The full $75 refund was verified. Your bank determines when it appears.':'The full $75 refund has been requested. It is pending and has not been verified as completed.'} Keep your original receipt. Call Tyson at (903) 286-3878 for help.`;
  }else if(row.template==='customer-expired'){
   if(!current||state!=='expired-unpaid'||!a.booking_deadline_at||a.booking_deadline_at>now
    ||await db.prepare("SELECT id FROM payments WHERE inquiry_id=? AND kind='deposit' AND state IN ('pending','unknown','succeeded') LIMIT 1").bind(inquiry.id).first())return fail();
   subject='Your unpaid trip approval expired';text=`Reference: ${inquiry.reference}. The original deposit deadline passed and this unpaid approval expired. The old payment link is unavailable. Call Tyson at (903) 286-3878 to discuss a new request.`;
  }else if(row.template==='customer-trip-reminder'){
   const due=a.start_at-86400000;
   if(!current||state!=='confirmed'||now<due||now>=due+60000||!await db.prepare(`SELECT s.approval_id FROM notification_schedule s JOIN calendar_allocations c ON c.approval_id=s.approval_id
    WHERE s.approval_id=? AND s.confirmed_at<s.due_at AND s.due_at=? AND c.kind='reservation' AND c.state='active' LIMIT 1`).bind(a.id,due).first())return fail();
   subject='Your trip is tomorrow';text=`${trip()}\nYour confirmed trip starts in approximately 24 hours. Call Tyson at (903) 286-3878 for meeting and preparation questions.`;
  }else return fail();
 }
 return {version:1,from:config.from,to:config.testRecipient,origin:config.origin,recipientHash:await digest(recipient),subject,text,
  fullIssuance:full,paymentIssuance:payment};
}
export async function mailBody(db:AtomicDatabase,recipe:MailRecipe,correlation:string,secret:string,now:number):Promise<string>{
 let text=recipe.text;
 if(recipe.fullIssuance&&recipe.paymentIssuance){
  text+=`\n\nFull trip record (24-hour access): ${recipe.origin}${await reconstructCustomerLink(db,secret,recipe.fullIssuance,now)}`;
  text+=`\n\nPayment only (original deposit deadline): ${recipe.origin}${await reconstructCustomerLink(db,secret,recipe.paymentIssuance,now)}`;
 }
 return JSON.stringify({from:recipe.from,to:[recipe.to],subject:recipe.subject,text,
  tags:[{name:'intent',value:correlation},{name:'environment',value:'preview'}]});
}
