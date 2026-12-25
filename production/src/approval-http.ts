import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { hashToken, StaffAuthError } from './staff-auth.ts';
import { confirmPhone } from './phone.ts';
import { reviewPhoneApproval } from './approval.ts';
import type { ApprovalInput } from './approval.ts';
import type { ServiceSelection } from './domain/services.ts';
import { currentPrices } from './prices.ts';
import { currentReadiness } from './readiness.ts';
import { calendarDisplay, chicagoTime } from './calendar-time.ts';
import { escapeWorkspace as e, readableDetails, recordPath } from './workspace-view.ts';
import { formatUsd } from './domain/money.ts';
import { publishedTrips } from './domain/trip-offerings.ts';
import { readTripCatalog } from './trip-offerings.ts';

const hidden=(key:string,value:string)=>`<input type="hidden" name="${e(key)}" value="${e(value)}">`;
function parse(fields:Record<string,string>):ApprovalInput {
 if(Object.keys(fields).some(k=>!['csrf','action','operation','version','kind','species','tripId','lake','duration','partySize','start','end','deadline','startOffset','endOffset','deadlineOffset','meeting','gear','personalGear','priceVersion','readinessVersion','catalogVersion','reviewHash'].includes(k))
   || !['yes','no'].includes(fields.personalGear??'')) throw new RangeError('Review the approval form.');
 const selection:ServiceSelection=fields.kind==='electronics'?{kind:'electronics',location:'athens-area',...(fields.tripId ? { tripId:fields.tripId } : {})}:
   {kind:'fishing',species:fields.species,lake:fields.lake,duration:fields.duration,partySize:Number(fields.partySize)} as ServiceSelection;
 return {operation:fields.operation??'',version:Number(fields.version),selection,start:chicagoTime(fields.start??'',fields.startOffset),end:chicagoTime(fields.end??'',fields.endOffset),
   deadline:0,meeting:fields.meeting??'',gear:fields.gear??'',personalGear:fields.personalGear==='yes',priceVersion:fields.priceVersion??'',readinessVersion:fields.readinessVersion??'',
   ...(fields.catalogVersion ? { catalogVersion:Number(fields.catalogVersion) } : {})};
}
export async function approvalControls(db:AtomicDatabase,id:string,csrf:string,tyson:boolean) {
 const pending=await db.prepare("SELECT id FROM approval_preparations WHERE inquiry_id=? AND state IN ('preparing','abandoning') LIMIT 1").bind(id).first<{id:string}>();
 if(pending) return `<h2>Preparing approval</h2><p>Provider outcome is being reconciled. Capacity remains protected; no customer payment access or email is issued.</p>${tyson?`<form method="post" action="${recordPath(id)}/approve">${hidden('csrf',csrf)}${hidden('operation',pending.id)}<button name="action" value="resume" class="button button-primary">Reconcile preparation</button><button name="action" value="abandon" class="button button-secondary">Abandon and safely release</button></form>`:''}`;
 const phone=await db.prepare("SELECT id FROM audit_entries WHERE inquiry_id=? AND action='phone.draft' LIMIT 1").bind(id).first();
 const row=await db.prepare('SELECT business_state,kind FROM inquiries WHERE id=?').bind(id).first<{business_state:string;kind:string}>();
 return row?.business_state==='requested' && row.kind!=='recommendation'?`<h2>Tyson approval</h2><p>${tyson?`<a class="button button-primary" href="${recordPath(id)}/${phone?'phone-confirm':'approve'}">${phone?'Review phone confirmation':'Prepare final approval'}</a>`:'Only Tyson can approve a booking slot.'}</p>`:'';
}
export async function approvalAvailability(db: AtomicDatabase, id: string): Promise<string> {
 const row = await db.prepare("SELECT details_json FROM inquiries WHERE id=? AND kind<>'recommendation'").bind(id).first<{ details_json:string }>();
 const selection = row ? (JSON.parse(row.details_json) as { selection?:ServiceSelection }).selection : undefined;
 const catalog = await readTripCatalog(db);
 const trip = selection && publishedTrips(catalog).find(offer => offer.id === (selection.kind === 'fishing' ? selection.species : selection.tripId ?? 'electronics'));
 if (!trip) return '<p>This trip is no longer offered. Review the saved trip and contact the customer before making arrangements.</p>';
 const eligible = trip.kind === 'electronics' ? `<p>Meeting area: ${e(trip.meetingArea)}</p>` :
   `<p>Currently offered lakes: ${trip.lakes.map(lake=>e(lake.name)).join(', ')}.</p>${trip.seasonMode === 'year-round' ? '<p>This trip runs year-round.</p>' :
      '<p>Season eligibility depends on the lake and actual trip date.</p>' +
      trip.lakes.map(lake => {
        const season = trip.seasons.find(item => item.lake === lake.id && item.open);
        return `<p>${e(lake.name)}: ${season ? e(season.startsOn) + ' through ' + e(season.endsOn) + ', inclusive.' : 'Closed for approval until Tyson sets its season.'}</p>`;
      }).join('')}`;
 return `<h2>${e(trip.name)}</h2>${eligible}`;
}
export async function phoneConfirmationRoute(request:Request,db:AtomicDatabase,actor:StaffActor,id:string,fields:Record<string,string>,now:number,
 page:(title:string,body:string,status?:number)=>Response):Promise<Response> {
 if(actor.role!=='tyson') throw new StaffAuthError(403);
 const actionPath=`${recordPath(id)}/phone-confirm`;
 const back=`<p><a href="${recordPath(id)}">Return to request</a></p>`;
 if(!['GET','HEAD','POST'].includes(request.method)) return page('Approval unavailable',back,405);
 try {
   if(request.method==='POST') {
     if(fields.action==='edit' || fields.action==='refresh-selection') return await editor();
     const input=parse(fields);
     if(fields.action==='confirm' && await db.prepare('SELECT id FROM audit_entries WHERE operation_key=?').bind(`phone-confirm:${input.operation}`).first()) { await confirmPhone(db,id,actor.id,input,now); return resultPage(); }
     const review=await reviewPhoneApproval(db,id,input,now);
     const fingerprint=await hashToken(JSON.stringify(review));
     if(fields.action==='confirm') {
       if(fields.reviewHash!==fingerprint) throw new RangeError('The final review changed. Review the exact deadline and quote again.');
       await confirmPhone(db,id,actor.id,input,now);
       return resultPage();
     }
     if(fields.action!=='review') throw new RangeError('Use the final review form.');
     return page('Final approval review',`<h2>Review before approving</h2>${readableDetails(JSON.stringify({selection:review.selection}))}
       <dl class="workspace-details"><dt>Final current quote</dt><dd>${formatUsd(review.quote.breakdown.totalCents)} - No verified deposit credit; ${formatUsd(review.quote.breakdown.totalCents)} due directly</dd>
       <dt>Actual start</dt><dd>${e(calendarDisplay(review.start))}</dd><dt>Actual end</dt><dd>${e(calendarDisplay(review.end))}</dd>
       <dt>Meeting arrangements</dt><dd class="workspace-copy">${e(review.meeting)}</dd><dt>Gear arrangements</dt><dd class="workspace-copy">${e(review.gear)}</dd>
       <dt>Personal gear permission</dt><dd>${review.personalGear?'Allowed as described':'Not permitted'}</dd></dl>
       <p>Confirming reserves the exact interval immediately as a phone arrangement. No online payment, payment credit or customer email is implied. Record actual direct collection separately.</p>
       <form method="post" action="${actionPath}">${Object.entries(fields).filter(([k])=>!['action','reviewHash'].includes(k)).map(([k,v])=>hidden(k,v)).join('')}${hidden('reviewHash',fingerprint)}<button class="button button-primary" name="action" value="confirm">Confirm exact phone reservation</button><button class="button button-secondary" name="action" value="edit">Edit details</button></form>${back}`);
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
   const [prices,readiness,catalog]=await Promise.all([currentPrices(db),currentReadiness(db),readTripCatalog(db)]);
   const detail=JSON.parse(row.details_json) as {selection?:Record<string,unknown>};
   const selection={...detail.selection,...fields};
   const key=row.kind==='fishing'?'species':'tripId';
   const originalId=String(detail.selection?.[key]??'electronics');
   const matching=publishedTrips(catalog).filter(trip=>trip.kind===row.kind);
   const originalAvailable=matching.some(trip=>trip.id===originalId);
   const chosen=matching.find(trip=>trip.id===String(selection[key]??originalId))??matching.find(trip=>trip.id===originalId);
   const select=(key:string,label:string,values:readonly (readonly [string,string])[])=>`<div class="field"><label for="${key}">${label}</label><select id="${key}" name="${key}">${values.map(([v,name])=>`<option value="${e(v)}"${String(selection[key]??originalId)===v?' selected':''}>${e(name)}</option>`).join('')}</select></div>`;
   const time=(key:string,label:string)=>`<div class="field"><label for="${key}">${label} · America/Chicago</label><input type="datetime-local" id="${key}" name="${key}" value="${e(fields[key]??'')}" required><label for="${key}Offset">UTC offset if time occurs twice</label><select id="${key}Offset" name="${key}Offset">${[['','Determine from Chicago time'],['-05:00','CDT · UTC−05:00'],['-06:00','CST · UTC−06:00']].map(([v,l])=>`<option value="${v}"${fields[`${key}Offset`]===v?' selected':''}>${l}</option>`).join('')}</select></div>`;
   return page('Prepare final approval',`${error?`<p class="workspace-error" role="alert">${e(error)} Your entered details are preserved. Current rates and readiness will be used only after you review the revised breakdown again.</p>`:''}<p>Enter actual times; package names never set trip hours. Phone arrangements require no online deposit deadline. A second screen shows every final detail.</p>
     <form method="post" action="${actionPath}">${hidden('csrf',actor.csrf)}${hidden('operation',crypto.randomUUID())}${hidden('version',String(row.version))}${hidden('kind',row.kind)}${hidden('priceVersion',prices.id)}${hidden('readinessVersion',readiness.id)}${hidden('catalogVersion',String(catalog.version))}
     ${!originalAvailable ? `<p>This trip was withdrawn. Confirm using the original arrangements and quoted price.</p>${readableDetails(row.details_json)}
       ${hidden(key,originalId)}${row.kind==='fishing' ? ['lake','duration','partySize'].map(name=>hidden(name,String(detail.selection?.[name]??''))).join('') : ''}` :
       select(key,'Final trip',matching.map(trip=>[trip.id,trip.name])) + '<button name="action" value="refresh-selection" class="button button-secondary" formnovalidate>Update trip choices</button>' +
       (row.kind==='fishing' ? select('lake','Final lake',chosen?.lakes.map(lake=>[lake.id,lake.name])??[]) +
         select('duration','Package',([['half-day','Half day'],['full-day','Full day']] as const).filter(([duration])=>duration==='half-day'?chosen?.halfDay!==null:chosen?.fullDay!==null)) +
         select('partySize','Anglers',[['1','1'],['2','2'],['3','3']]) : `<p>Meeting area: ${e(chosen?.meetingArea??'Ask Tyson')}</p>`)}
     ${time('start','Actual start')}${time('end','Actual end')}
     <div class="field"><label for="meeting">Meeting arrangements</label><textarea id="meeting" name="meeting" maxlength="2000" required>${e(fields.meeting??'')}</textarea></div>
     <div class="field"><label for="gear">Gear arrangements</label><textarea id="gear" name="gear" maxlength="2000" required>${e(fields.gear??'')}</textarea></div>
     <div class="field"><label for="personalGear">Personal gear permission</label><select id="personalGear" name="personalGear" required><option value="">Choose explicitly</option><option value="no"${fields.personalGear==='no'?' selected':''}>Not permitted</option><option value="yes"${fields.personalGear==='yes'?' selected':''}>Allowed as described above</option></select></div>
     <button name="action" value="review" class="button button-primary">Review exact approval details</button></form>${back}`,status);
 }
 function resultPage() { return page('Phone reservation confirmed',`<p>Tyson confirmed the actual interval and final quote. No verified Stripe payment or deposit credit is implied. Record money actually collected in the trip record.</p>${back}`); }
}
