import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { StaffAuthError } from './staff-auth.ts';
import type { Stripe } from './stripe.ts';
import { resolveChange, progressRefund } from './change-money.ts';
import type { Resolution } from './change-money.ts';
import { approvedAccess } from './customer-access.ts';
import { changeHistory } from './changes.ts';
import { POLICY_TEXT, hidden, preservedChangeDraft } from './change-view.ts';
import { escapeWorkspace as e, recordPath } from './workspace-view.ts';
import { chicagoTime, calendarDisplay } from './calendar-time.ts';

function parse(fields:Record<string,string>):Resolution {
 if(Object.keys(fields).some(k=>!['csrf','operation','request','approval','version','action','start','end','offset','confirmed'].includes(k)))throw new RangeError('Review the resolution form.');
 const action=fields.action as Resolution['action'];
 return {operation:fields.operation??'',request:fields.request??'',approval:fields.approval??'',version:Number(fields.version),action,
 start:action==='transfer'?chicagoTime(fields.start??'',fields.offset):0,end:action==='transfer'?chicagoTime(fields.end??'',fields.offset):0};
}
export async function changeMoneyControls(db:AtomicDatabase,id:string,actor:StaffActor):Promise<string> {
 const a=await approvedAccess(db,id);if(!a)return '';
 const progress=(await db.prepare(`SELECT r.state,r.id,r.provider_refund_id,o.state provider_state,o.exception_code FROM refunds r JOIN payments p ON p.id=r.payment_id LEFT JOIN stripe_operations o ON o.operation_key=r.operation_key WHERE p.inquiry_id=? ORDER BY r.received_at DESC LIMIT 10`).bind(id).all<{state:string;id:string;provider_refund_id:string|null;provider_state:string|null;exception_code:string|null}>()).results;
 const credit=await db.prepare('SELECT state,forfeited_at FROM credits WHERE current_approval_id=?').bind(a.approval.id).first<{state:string;forfeited_at:number|null}>();
 const base=recordPath(id)+'/changes/resolve';
 return `<h2>Resolution and refund progress</h2><p>Recording a request above is separate from approving its resolution. Review the actual payment before issuing the full $75 refund. Processing fees are never deducted. Refunds require sign-in within 10 minutes. Only Tyson can cancel or approve an agreed replacement slot. Failed or unknown provider work remains reserved for reconciliation; never create another refund.</p>
 ${credit?`<p>Original deposit position: ${credit.forfeited_at?'forfeited':e(credit.state)}. ${credit.state==='available'&&a.inquiry.business_state==='cancelled'&&!credit.forfeited_at?'Outstanding refundable $75 credit retained until the customer chooses a refund or agrees a new date.':''}</p>`:''}
 ${progress.map(r=>`<article class="workspace-card"><h3>Full $75 refund — ${r.state==='succeeded'?'Verified succeeded':r.state==='failed'?'Failed: administrator reconciliation required':'Pending verification'}</h3><p>${r.state==='succeeded'?'The provider verified the full $75 result.':'A provider submission or receipt is not a completed refund. The deposit cannot also fund another trip.'} Provider operation: ${e(r.provider_state??'queued')}${r.exception_code?` (${e(r.exception_code)})`:''}.</p>${r.state!=='succeeded'?`<form method="post" action="${base}/progress">${hidden('csrf',actor.csrf)}${hidden('request',r.id)}<button class="button button-secondary">Check original refund progress</button></form>`:''}</article>`).join('')}
 ${(await changeHistory(db,id)).filter(r=>r.original_approval_id===a.approval.id&&['requested','reviewing'].includes(r.state)).map(r=>`<form method="post" action="${base}/review" class="workspace-card"><h3>Review resolution: ${e(r.kind)}</h3><p>${e(POLICY_TEXT[r.effective_policy??r.eligibility_decision??'']??'Personal review required.')}</p>${hidden('csrf',actor.csrf)}${hidden('operation',crypto.randomUUID())}${hidden('request',r.id)}${hidden('approval',a.approval.id)}${hidden('version',String(a.inquiry.version))}<div class="field"><label for="resolution-${e(r.id)}">Resolution to review</label><select id="resolution-${e(r.id)}" name="action"><option value="refund">Request full $75 Stripe refund</option>${actor.role==='tyson'?'<option value="transfer">Approve agreed replacement date</option><option value="retain">Cancel Tyson trip; retain refundable credit without agreed date</option><option value="cancel">Approve cancellation with no refundable deposit</option>':''}</select></div>${actor.role==='tyson'?`<div class="field"><label for="start-${e(r.id)}">Agreed replacement start (Chicago; transfer only)</label><input id="start-${e(r.id)}" type="datetime-local" name="start"></div><div class="field"><label for="end-${e(r.id)}">Agreed replacement end (Chicago; transfer only)</label><input id="end-${e(r.id)}" type="datetime-local" name="end"></div><div class="field"><label for="offset-${e(r.id)}">Offset for ambiguous fall-back hour</label><select id="offset-${e(r.id)}" name="offset"><option value="">Automatic unless ambiguous</option><option value="-05:00">CDT -05:00</option><option value="-06:00">CST -06:00</option></select></div>`:''}<button class="button button-secondary">Review resolution separately</button></form>`).join('')}`;
}
export async function changeMoneyRoute(request:Request,db:AtomicDatabase,stripe:Stripe,actor:StaffActor,id:string,fields:Record<string,string>,now:number,stage:string,page:(title:string,body:string,status?:number)=>Response,clock:()=>number=Date.now):Promise<Response> {
 const base=recordPath(id)+'/changes/resolve';
 if(request.method!=='POST')return page('Review resolution','<p>Open the change review on the trip record.</p>',405);
 try {
  if(stage==='progress') {
   const refund=await db.prepare(`SELECT r.id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=? AND p.inquiry_id=?`).bind(fields.request??'',id).first<{id:string}>();
   if(!refund)throw new RangeError('Refund does not belong to this trip.');
   await progressRefund(db,stripe,refund.id,now);
  }else {
   const edit=parse(fields);
   if(stage==='review') {
    const access=await approvedAccess(db,id);if(!access)throw new RangeError('Trip unavailable.');
    return page('Review proposed resolution',`<h2>Final resolution review</h2><p>Current start: ${e(calendarDisplay(access.approval.start_at))}. Action: ${e(edit.action)}.</p>${edit.action==='transfer'?`<p>Agreed replacement: ${e(calendarDisplay(edit.start))} to ${e(calendarDisplay(edit.end))}. The approved price and arrangements are retained. After approval, reissue a customer full-record link from the trip record; old approval links cannot open the replacement. Tyson must approve this exact interval. Calendar conflicts will reject the whole change and protect the existing slot.</p>`:edit.action==='refund'?'<p>Issue the full $75 USD to the original verified Stripe payment, with no fee deduction. This begins a pending refund; completion requires provider verification. Sign in within 10 minutes before confirming.</p>':'<p>Cancel the current reservation. A Tyson cancellation without an agreed date retains the outstanding refundable credit. No new charge is created.</p>'}<form method="post" action="${base}">${Object.entries(fields).map(([k,v])=>hidden(k,v)).join('')}${hidden('confirmed','yes')}<button class="button button-primary">${edit.action==='transfer'?'Tyson approves exact replacement':edit.action==='refund'?'Confirm full $75 refund request':'Confirm cancellation resolution'}</button></form><p><a href="${recordPath(id)}/changes">Return without approving</a></p>`);
   }
   if(fields.confirmed!=='yes')throw new RangeError('Review the resolution before confirming.');
   const result=await resolveChange(db,id,actor,edit,now,stripe,clock);
   if(edit.action==='refund'&&stripe.config)await progressRefund(db,stripe,result,now);
  }
  return new Response(null,{status:303,headers:{Location:recordPath(id)+'/changes'}});
 }catch(error){if(error instanceof StaffAuthError)throw error;return page('Resolution needs review',preservedChangeDraft(fields,error instanceof RangeError?error.message:'The resolution could not be verified. Retry the original operation after reviewing current progress.',`${base}${stage?'/'+stage:''}`),error instanceof RangeError?409:503);}
}
