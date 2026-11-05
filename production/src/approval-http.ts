import type { AtomicDatabase } from './storage/repositories.ts';
import type { RuntimeEnv } from './env.ts';
import type { StaffActor } from './staff-auth.ts';
import { hashToken, StaffAuthError } from './staff-auth.ts';
import { confirmPhone } from './phone.ts';
import { Approvals, reviewApproval } from './approval.ts';
import type { ApprovalInput } from './approval.ts';
import type { ServiceSelection } from './domain/services.ts';
import { currentPrices } from './prices.ts';
import { currentReadiness } from './readiness.ts';
import { calendarDisplay, chicagoTime } from './calendar-time.ts';
import { Stripe, stripeConfig } from './stripe.ts';
import { escapeWorkspace as e, readableDetails, recordPath } from './workspace-view.ts';
import { formatUsd } from './domain/money.ts';

const hidden=(key:string,value:string)=>`<input type="hidden" name="${e(key)}" value="${e(value)}">`;
function parse(fields:Record<string,string>,phone=false):ApprovalInput {
 if(Object.keys(fields).some(k=>!['csrf','action','operation','version','kind','species','lake','duration','partySize','start','end','deadline','startOffset','endOffset','deadlineOffset','meeting','gear','personalGear','priceVersion','readinessVersion','reviewHash'].includes(k))
   || !['yes','no'].includes(fields.personalGear??'')) throw new RangeError('Review the approval form.');
 const selection:ServiceSelection=fields.kind==='electronics'?{kind:'electronics',location:'athens-area'}:
   {kind:'fishing',species:fields.species,lake:fields.lake,duration:fields.duration,partySize:Number(fields.partySize)} as ServiceSelection;
 return {operation:fields.operation??'',version:Number(fields.version),selection,start:chicagoTime(fields.start??'',fields.startOffset),end:chicagoTime(fields.end??'',fields.endOffset),
   deadline:phone?0:chicagoTime(fields.deadline??'',fields.deadlineOffset),meeting:fields.meeting??'',gear:fields.gear??'',personalGear:fields.personalGear==='yes',priceVersion:fields.priceVersion??'',readinessVersion:fields.readinessVersion??''};
}
export async function approvalControls(db:AtomicDatabase,id:string,csrf:string,tyson:boolean) {
 const pending=await db.prepare("SELECT id FROM approval_preparations WHERE inquiry_id=? AND state IN ('preparing','abandoning') LIMIT 1").bind(id).first<{id:string}>();
 if(pending) return `<h2>Preparing approval</h2><p>Provider outcome is being reconciled. Capacity remains protected; no customer payment access or email is issued.</p>${tyson?`<form method="post" action="${recordPath(id)}/approve">${hidden('csrf',csrf)}${hidden('operation',pending.id)}<button name="action" value="resume" class="button button-primary">Reconcile preparation</button><button name="action" value="abandon" class="button button-secondary">Abandon and safely release</button></form>`:''}`;
 const phone=await db.prepare("SELECT id FROM audit_entries WHERE inquiry_id=? AND action='phone.draft' LIMIT 1").bind(id).first();
 const row=await db.prepare('SELECT business_state,kind FROM inquiries WHERE id=?').bind(id).first<{business_state:string;kind:string}>();
 return row?.business_state==='requested' && row.kind!=='recommendation'?`<h2>Tyson approval</h2><p>${tyson?`<a class="button button-primary" href="${recordPath(id)}/${phone?'phone-confirm':'approve'}">${phone?'Review phone confirmation':'Prepare final approval'}</a>`:'Only Tyson can approve a booking slot.'}</p>`:'';
}
export async function approvalRoute(request:Request,db:AtomicDatabase,env:RuntimeEnv,actor:StaffActor,id:string,fields:Record<string,string>,now:number,
 page:(title:string,body:string,status?:number)=>Response,stripe=new Stripe(stripeConfig(env)),clock:()=>number=Date.now,phone=false):Promise<Response> {
 if(actor.role!=='tyson') throw new StaffAuthError(403);
 if(!phone && !stripe.config)return page('Online booking unavailable','<p>Unpaid request intake remains open. No checkout or deposit was created. Call Tyson at (903) 286-3878 for arrangements.</p>',503);
 const actionPath=`${recordPath(id)}/${phone?'phone-confirm':'approve'}`;
 const back=`<p><a href="${recordPath(id)}">Return to request</a></p>`;
 if(!['GET','HEAD','POST'].includes(request.method)) return page('Approval unavailable',back,405);
 const flow=new Approvals(db,stripe,env.CUSTOMER_ACCESS_SECRET??'',clock);
 try {
   if(!phone && request.method==='POST' && ['resume','abandon'].includes(fields.action??'')) {
     const prep=await flow.get(fields.operation??'');
     if(!prep || prep.inquiry_id!==id || prep.actor_id!==actor.id) throw new RangeError('Preparation unavailable.');
     const result=fields.action==='abandon'?await flow.abandon(prep.id,actor.id,id):await flow.continue(prep.id,actor.id,id);
     return resultPage(result);
   }
   if(request.method==='POST') {
     if(fields.action==='edit') return await editor();
     const input=parse(fields,phone);
     if(phone && fields.action==='confirm' && await db.prepare('SELECT id FROM audit_entries WHERE operation_key=?').bind(`phone-confirm:${input.operation}`).first()) { await confirmPhone(db,id,actor.id,input,now); return resultPage('phone-confirmed'); }
     if(!phone && fields.action==='confirm' && await flow.get(input.operation)) return resultPage(await flow.approve(id,actor.id,input));
     const review=await reviewApproval(db,id,input,now,phone);
     const fingerprint=await hashToken(JSON.stringify(review));
     if(fields.action==='confirm') {
       if(fields.reviewHash!==fingerprint) throw new RangeError('The final review changed. Review the exact deadline and quote again.');
       if(phone){await confirmPhone(db,id,actor.id,input,now);return resultPage('phone-confirmed');}
       return resultPage(await flow.approve(id,actor.id,input));
     }
     if(fields.action!=='review') throw new RangeError('Use the final review form.');
     return page('Final approval review',`<h2>Review before approving</h2>${readableDetails(JSON.stringify({selection:review.selection}))}
       <dl class="workspace-details"><dt>Final current quote</dt><dd>${formatUsd(review.quote.breakdown.totalCents)} - ${phone?`No verified deposit credit; ${formatUsd(review.quote.breakdown.totalCents)} due directly`:`$75 deposit - ${formatUsd(review.quote.breakdown.balanceCents)} balance`}</dd>
       <dt>Actual start</dt><dd>${e(calendarDisplay(review.start))}</dd><dt>Actual end</dt><dd>${e(calendarDisplay(review.end))}</dd>
       ${phone?'':`<dt>Exact deposit deadline</dt><dd><strong>${e(calendarDisplay(review.deadline))}</strong><br>${new Date(review.deadline).toISOString()}</dd>`}
       <dt>Meeting arrangements</dt><dd class="workspace-copy">${e(review.meeting)}</dd><dt>Gear arrangements</dt><dd class="workspace-copy">${e(review.gear)}</dd>
       <dt>Personal gear permission</dt><dd>${review.personalGear?'Allowed as described':'Not permitted'}</dd></dl>
       <p>${phone?'Confirming reserves the exact interval immediately as a phone arrangement. No online payment, payment credit or customer email is implied. Record actual direct collection separately.':'The deadline is fixed. After checkout setup succeeds, this approval is saved and the first customer email is queued. Payment confirms the reservation.'}</p>
       <form method="post" action="${actionPath}">${Object.entries(fields).filter(([k])=>!['action','reviewHash'].includes(k)).map(([k,v])=>hidden(k,v)).join('')}${hidden('reviewHash',fingerprint)}<button class="button button-primary" name="action" value="confirm">${phone?'Confirm exact phone reservation':'Approve exact details and provision $75 deposit'}</button><button class="button button-secondary" name="action" value="edit">Edit details</button></form>${back}`);
   }
   return await editor();
 } catch(error) {
   const message=error instanceof RangeError?error.message:'The provider or save outcome could not be verified. Reconcile any preparation before retrying. Call Tyson for help.';
   try { return await editor(message,error instanceof RangeError?409:503); }
   catch { return page('Approval needs review',`<p role="alert">${e(message)}</p><h2>Preserved draft</h2><dl class="workspace-details">${Object.entries(fields).filter(([k])=>!['csrf','reviewHash'].includes(k)).map(([k,v])=>`<dt>${e(k)}</dt><dd class="workspace-copy">${e(v)}</dd>`).join('')}</dl>${back}`,503); }
 }
 async function editor(error='',status=200):Promise<Response> {
   const row=await db.prepare("SELECT kind,details_json,version FROM inquiries WHERE id=? AND kind<>'recommendation' AND business_state='requested'").bind(id).first<{kind:string;details_json:string;version:number}>();
   if(!row) throw new RangeError('Only a current requested trip can be prepared. Review the request.');
   const prices=await currentPrices(db); const readiness=await currentReadiness(db); const detail=JSON.parse(row.details_json) as {selection?:Record<string,unknown>};
   const selection={...detail.selection,...fields};
   const labels:Record<string,string>={bass:'Bass',crappie:'Crappie','white-bass-hybrids':'White bass / hybrids','lake-athens':'Lake Athens','cedar-creek':'Cedar Creek','purtis-creek':'Purtis Creek State Park Lake','half-day':'Half day','full-day':'Full day'};
   const select=(key:string,label:string,values:readonly string[])=>`<div class="field"><label for="${key}">${label}</label><select id="${key}" name="${key}">${values.map(v=>`<option value="${v}"${String(selection[key])===v?' selected':''}>${labels[v]??v}</option>`).join('')}</select></div>`;
   const time=(key:string,label:string)=>`<div class="field"><label for="${key}">${label} · America/Chicago</label><input type="datetime-local" id="${key}" name="${key}" value="${e(fields[key]??'')}" required><label for="${key}Offset">UTC offset if time occurs twice</label><select id="${key}Offset" name="${key}Offset">${[['','Determine from Chicago time'],['-05:00','CDT · UTC−05:00'],['-06:00','CST · UTC−06:00']].map(([v,l])=>`<option value="${v}"${fields[`${key}Offset`]===v?' selected':''}>${l}</option>`).join('')}</select></div>`;
   return page('Prepare final approval',`${error?`<p class="workspace-error" role="alert">${e(error)} Your entered details are preserved. Current rates and readiness will be used only after you review the revised breakdown again.</p>`:''}<p>Enter actual times; package names never set trip hours. ${phone?'Phone arrangements require no online deposit deadline.':'The exact deposit deadline must be 31 minutes through 72 elapsed hours from approval and strictly before start.'} A second screen shows every final detail.</p>
     <form method="post" action="${actionPath}">${hidden('csrf',actor.csrf)}${hidden('operation',crypto.randomUUID())}${hidden('version',String(row.version))}${hidden('kind',row.kind)}${hidden('priceVersion',prices.id)}${hidden('readinessVersion',readiness.id)}
     ${row.kind==='fishing'?select('species','Final experience',['bass','crappie','white-bass-hybrids'])+select('lake','Final lake',['lake-athens','cedar-creek','purtis-creek'])+select('duration','Package',['half-day','full-day'])+select('partySize','Anglers',['1','2','3',...(String(selection.partySize)==='4'?['4']:[])]):'<p>Electronics · Athens area</p>'}
     ${time('start','Actual start')}${time('end','Actual end')}${phone?'':time('deadline','Exact deposit deadline')}
     <div class="field"><label for="meeting">Meeting arrangements</label><textarea id="meeting" name="meeting" maxlength="2000" required>${e(fields.meeting??'')}</textarea></div>
     <div class="field"><label for="gear">Gear arrangements</label><textarea id="gear" name="gear" maxlength="2000" required>${e(fields.gear??'')}</textarea></div>
     <div class="field"><label for="personalGear">Personal gear permission</label><select id="personalGear" name="personalGear" required><option value="">Choose explicitly</option><option value="no"${fields.personalGear==='no'?' selected':''}>Not permitted</option><option value="yes"${fields.personalGear==='yes'?' selected':''}>Allowed as described above</option></select></div>
     <button name="action" value="review" class="button button-primary">Review exact approval details</button></form>${back}`,status);
 }
 function resultPage(result:string) { if(result==='phone-confirmed')return page('Phone reservation confirmed',`<p>Tyson confirmed the actual interval and final quote. No verified Stripe payment or deposit credit is implied. Record money actually collected in the trip record.</p>${back}`); return page(result==='approved'?'Approved — deposit due':result==='rolled-back'?'Requested — approval rolled back':'Preparing approval — reconciliation required',
   `<p>${result==='approved'?'The final quote, fixed deadline and unpaid hold are saved. The first customer email is queued; delivery is pending. The reservation requires a verified deposit.':result==='rolled-back'?'Preparation was safely rolled back. Any created session is verified expired. No customer email or payment access was issued.':'The provider outcome is unresolved. The interval remains protected and no customer email or payment access is issued. Use the request controls to reconcile or abandon safely.'}</p>${back}`); }
}
