import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { savePhoneDraft } from './phone.ts';
import { currentPrices } from './prices.ts';
import { currentReadiness } from './readiness.ts';
import { escapeWorkspace as e,recordPath } from './workspace-view.ts';
import { formatUsd } from './domain/money.ts';
import { publishedTrips } from './domain/trip-offerings.ts';
import { readTripCatalog } from './trip-offerings.ts';

export async function phoneDraftRoute(request:Request,db:AtomicDatabase,actor:StaffActor,fields:Record<string,string>,now:number,
 page:(title:string,body:string,status?:number)=>Response):Promise<Response> {
 if(!['GET','HEAD','POST'].includes(request.method))return page('Phone draft','<p>Use the visible draft form.</p>',405);
 let error='';let status=200;
 if(request.method==='POST' && fields.action!=='refresh-selection')try {
  const id=await savePhoneDraft(db,actor.id,fields,now);return new Response(null,{status:303,headers:{Location:recordPath(id)}});
 }catch(failure){error=failure instanceof RangeError?failure.message:'The save could not be verified. Review the record list, then retry the same operation. Your draft is preserved.';status=failure instanceof RangeError?409:503;}
 try {
  const [prices,readiness,catalog]=await Promise.all([currentPrices(db),currentReadiness(db),readTripCatalog(db)]);
  const query = new URL(request.url).searchParams;
  const electronic=(fields.kind??query.get('kind'))==='electronics';
  const offerings = publishedTrips(catalog);
  const matching = offerings.filter(trip => trip.kind === (electronic ? 'electronics' : 'fishing'));
  const requested = electronic ? fields.tripId || query.get('trip') : fields.species || query.get('trip');
  const chosen = matching.find(trip => trip.id === requested) ?? matching.find(trip => trip.id === (electronic ? 'electronics' : 'bass')) ?? matching[0];
  const links = '<p><a href="/guide/phone">Fishing draft</a> · <a href="/guide/phone?kind=electronics">Appointment draft</a></p>';
  if (!chosen) return page('Phone booking',links + '<p>No published trips are available for this type of phone booking. Review Trips offered before saving a draft.</p><p><a href="/guide/trips">Trips offered</a></p>'+
    (Object.keys(fields).length ? `<dl class="workspace-details">${Object.entries(fields).filter(([key])=>key!=='csrf').map(([key,value])=>`<dt>${e(key)}</dt><dd>${e(value)}</dd>`).join('')}</dl>` : ''),status);
  const hidden=(key:string,value:string)=>`<input type="hidden" name="${key}" value="${e(value)}">`;
  const input=(key:string,label:string,type:string,max:number)=>`<div class="field"><label for="${key}">${label}</label><input id="${key}" name="${key}" type="${type}" maxlength="${max}" value="${e(fields[key]??'')}" required></div>`;
  const area=(key:string,label:string)=>`<div class="field"><label for="${key}">${label}</label><textarea id="${key}" name="${key}" maxlength="2000">${e(fields[key]??'')}</textarea></div>`;
  const select=(key:string,label:string,values:readonly (readonly [string,string])[],fallback='')=>`<div class="field"><label for="${key}">${label}</label><select id="${key}" name="${key}">${values.map(([v,l])=>`<option value="${e(v)}"${(fields[key]||fallback)===v?' selected':''}>${e(l)}</option>`).join('')}</select></div>`;
  const rates = chosen.kind === 'electronics' ? [['Appointment',chosen.appointment]] as const :
    [['Half-day',chosen.halfDay],['Full-day',chosen.fullDay],['Third angler',catalog.thirdAnglerCents]] as const;
  return page('Draft phone / in-person booking',`${error?`<p role="alert" class="workspace-error">${e(error)}</p>`:''}<p>A draft holds no time. Only Tyson can confirm a phone booking. Online booking and payment are unavailable.</p>
   ${links}
   <h2>Current quote schedule</h2><dl class="workspace-details">${rates.map(([label,amount])=>`<dt>${label}</dt><dd>${amount === null ? 'Unavailable' : formatUsd(amount)}</dd>`).join('')}</dl><p>The entire approved total is due directly unless offline collections are recorded.</p>
   <form method="post" action="/guide/phone">${hidden('csrf',actor.csrf)}${hidden('operation',fields.operation??crypto.randomUUID())}${hidden('priceVersion',prices.id)}${hidden('readinessVersion',readiness.id)}${hidden('catalogVersion',String(catalog.version))}${hidden('kind',electronic?'electronics':'fishing')}
   ${select(electronic?'tripId':'species','Trip offering',matching.map(trip=>[trip.id,trip.name]),chosen.id)}<button class="button button-secondary" name="action" value="refresh-selection" formnovalidate>Update trip choices</button>
   ${input('name','Customer name','text',100)}${input('email','Email','email',254)}${input('phone','Callback phone','tel',40)}${input('date','Preferred date (does not reserve capacity)','date',10)}
   ${electronic?`<p>Meeting area: ${e(chosen.meetingArea)}. Tyson sets the actual appointment length.</p>`+area('appointmentNotes','Boat, electronics and meeting notes'):select('lake','Lake',[...chosen.lakes.map(lake=>[lake.id,lake.name] as const),['discussion','Discussion / no preference']])+select('duration','Package label (never sets hours)',[['half-day','Half day'],['full-day','Full day']].filter(([key])=>key==='half-day'?chosen.halfDay!==null:chosen.fullDay!==null) as [string,string][])+select('partySize','Anglers',[['1','1'],['2','2'],['3','3']])+select('equipment','Equipment',[['provided','Guide provides gear'],['personal','Request personal gear permission']])+area('equipmentNotes','Personal equipment notes')}
   ${area('notes','Other notes')}<button class="button button-primary">Save phone draft and quote</button></form>`,status);
 }catch{return page('Phone draft needs review',`<p role="alert">${e(error||'Current rates or readiness could not be read. Copy your draft and reload before retrying.')}</p><dl class="workspace-details">${Object.entries(fields).filter(([k])=>k!=='csrf').map(([k,v])=>`<dt>${e(k)}</dt><dd class="workspace-copy">${e(v)}</dd>`).join('')}</dl>`,503);}
}
