import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { savePhoneDraft } from './phone.ts';
import { currentPrices, PRICE_FIELDS } from './prices.ts';
import { currentReadiness } from './readiness.ts';
import { escapeWorkspace as e,recordPath } from './workspace-view.ts';
import { formatUsd } from './domain/money.ts';

export async function phoneDraftRoute(request:Request,db:AtomicDatabase,actor:StaffActor,fields:Record<string,string>,now:number,
 page:(title:string,body:string,status?:number)=>Response):Promise<Response> {
 if(!['GET','HEAD','POST'].includes(request.method))return page('Phone draft','<p>Use the visible draft form.</p>',405);
 let error='';let status=200;
 if(request.method==='POST')try {
  const id=await savePhoneDraft(db,actor.id,fields,now);return new Response(null,{status:303,headers:{Location:recordPath(id)}});
 }catch(failure){error=failure instanceof RangeError?failure.message:'The save could not be verified. Review the record list, then retry the same operation. Your draft is preserved.';status=failure instanceof RangeError?409:503;}
 try {
  const prices=await currentPrices(db);const readiness=await currentReadiness(db);
  const electronic=(fields.kind??new URL(request.url).searchParams.get('kind'))==='electronics';
  const hidden=(key:string,value:string)=>`<input type="hidden" name="${key}" value="${e(value)}">`;
  const input=(key:string,label:string,type:string,max:number)=>`<div class="field"><label for="${key}">${label}</label><input id="${key}" name="${key}" type="${type}" maxlength="${max}" value="${e(fields[key]??'')}" required></div>`;
  const area=(key:string,label:string)=>`<div class="field"><label for="${key}">${label}</label><textarea id="${key}" name="${key}" maxlength="2000">${e(fields[key]??'')}</textarea></div>`;
  const select=(key:string,label:string,values:readonly (readonly [string,string])[])=>`<div class="field"><label for="${key}">${label}</label><select id="${key}" name="${key}">${values.map(([v,l])=>`<option value="${v}"${fields[key]===v?' selected':''}>${l}</option>`).join('')}</select></div>`;
  return page('Draft phone / in-person booking',`${error?`<p role="alert" class="workspace-error">${e(error)}</p>`:''}<p>Both administrators can save complete contact, service and quote records. A draft reserves no time. Tyson reviews the actual interval and confirms separately; online deposit is not required for phone arrangements.</p>
   <p><a href="/guide/phone">Fishing draft</a> · <a href="/guide/phone?kind=electronics">Electronics draft</a></p>
   <h2>Current quote schedule</h2><dl class="workspace-details">${PRICE_FIELDS.map(([key,label])=>`<dt>${label}</dt><dd>${formatUsd(key==='extraOne'||key==='extraTwo'?prices.rates[key]:prices.rates.base[key])}</dd>`).join('')}</dl><p>Prices include the service base plus the applicable additional-angler surcharge. The entire approved total is due directly unless actual offline collections are recorded. The shared online $75 schedule is not payment credit.</p>
   <form method="post" action="/guide/phone">${hidden('csrf',actor.csrf)}${hidden('operation',fields.operation??crypto.randomUUID())}${hidden('priceVersion',prices.id)}${hidden('readinessVersion',readiness.id)}${hidden('kind',electronic?'electronics':'fishing')}
   ${input('name','Customer name','text',100)}${input('email','Email','email',254)}${input('phone','Callback phone','tel',40)}${input('date','Preferred date (does not reserve capacity)','date',10)}
   ${electronic?'<p>Electronics · Athens area. Tyson sets the actual appointment length.</p>'+area('appointmentNotes','Boat, electronics and meeting notes'):select('species','Experience',[['bass','Bass'],['crappie','Crappie (requires configured seasonal readiness)'],['white-bass-hybrids','White bass / hybrids (requires configured seasonal readiness)']])+select('lake','Lake',[['cedar-creek','Cedar Creek'],['lake-athens','Lake Athens'],['purtis-creek','Purtis Creek']])+select('duration','Package label (never sets hours)',[['half-day','Half day'],['full-day','Full day']])+select('partySize','Anglers',[['1','1'],['2','2'],['3','3'],['4','4']])+select('equipment','Equipment',[['provided','Guide provides gear'],['personal','Request personal gear permission']])+area('equipmentNotes','Personal equipment notes')}
   ${area('notes','Other notes')}<button class="button button-primary">Save phone draft and quote</button></form>`,status);
 }catch{return page('Phone draft needs review',`<p role="alert">${e(error||'Current rates or readiness could not be read. Copy your draft and reload before retrying.')}</p><dl class="workspace-details">${Object.entries(fields).filter(([k])=>k!=='csrf').map(([k,v])=>`<dt>${e(k)}</dt><dd class="workspace-copy">${e(v)}</dd>`).join('')}</dl>`,503);}
}
