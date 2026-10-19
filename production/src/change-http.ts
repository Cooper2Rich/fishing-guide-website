import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { StaffAuthError } from './staff-auth.ts';
import { approvedAccess } from './customer-access.ts';
import { changeHistory, recordPersonalAdjustment, submitChange } from './changes.ts';
import { changeForm,changeHistoryBody,preservedChangeDraft } from './change-view.ts';
import { recordPath } from './workspace-view.ts';

export async function staffChangeRoute(request:Request,db:AtomicDatabase,actor:StaffActor,id:string,fields:Record<string,string>,now:number,
 page:(title:string,body:string,status?:number)=>Response,personal=false,moneyControls=''):Promise<Response> {
 const action=`${recordPath(id)}/changes${personal?'/personal':''}`;
 if(!['GET','HEAD','POST'].includes(request.method) || personal && request.method!=='POST')return page('Change request','<p>Use the change review form on the trip record.</p>',405);
 let error='';let status=200;
 if(request.method==='POST')try {
  if(personal)await recordPersonalAdjustment(db,id,actor.id,fields,now);else await submitChange(db,id,{kind:'staff',id:actor.id},fields,now);
  return new Response(null,{status:303,headers:{Location:recordPath(id)+'/changes'}});
 }catch(failure){if(failure instanceof StaffAuthError)throw failure;status=failure instanceof RangeError?409:503;error=failure instanceof RangeError?failure.message:'The save could not be verified. Retry the same operation after reviewing the record.';}
 try {
  const access=await approvedAccess(db,id);if(!access)return page('Change request unavailable','<p>Only approved trip records accept change requests.</p>',404);
  const history=changeHistoryBody(await changeHistory(db,id),true,actor.csrf,id,actor.role==='tyson');
  return page('Change and cancellation requests',`${personal&&error?preservedChangeDraft(fields,error,action):''}${history}${moneyControls}${changeForm(access,actor.csrf,recordPath(id)+'/changes',true,actor.role==='tyson',personal?{}:fields,personal?'':error)}<p><a href="${recordPath(id)}">Return to trip record</a></p>`,status);
 }catch{return page('Change request needs review',preservedChangeDraft(fields,error||'Current trip information could not be read. Reload before submitting a new request.',action),503);}
}
