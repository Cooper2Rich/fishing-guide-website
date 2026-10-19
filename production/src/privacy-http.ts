import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { StaffAuthError } from './staff-auth.ts';
import { escapeWorkspace as e, recordPath } from './workspace-view.ts';
import { workspaceRecord } from './workspace-store.ts';
import { deleteEdit, deleteReviewedRecord, deletionBlock, reviewDeletion } from './record-privacy.ts';
import { reviewedExport, selectedExport } from './record-export.ts';
type Page=(title:string,body:string,status?:number)=>Response;
export const exportForm=(csrf:string,fields:Record<string,string>={},error='')=>`${error?`<p role="alert">${e(error)}</p>`:''}<h2>Selected record export</h2><p>Enter 1–10 exact record IDs, separated by spaces or lines, and confirm their count. Review the scope before downloading. Each download includes all selected quote, payment and audit rows, up to 1,000 rows / 1 MB; larger scopes fail without truncation. Private downloads contain customer information; keep them outside Git.</p><form method="post" action="/guide/exports"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="stage" value="review"><div class="field"><label for="export-ids">Selected record IDs</label><textarea id="export-ids" name="ids" maxlength="1010" required>${e(fields.ids??'')}</textarea></div><div class="field"><label for="export-count">Exact number of selected records</label><input id="export-count" type="number" name="count" min="1" max="10" value="${e(fields.count??'')}" required></div><button class="button button-primary">Review export scope</button></form>`;
export const privacyControls=(id:string,csrf:string)=>`<h2>Export or reviewed deletion</h2><p>Record ID: <code>${e(id)}</code>. <a href="/guide/exports?selected=${encodeURIComponent(id)}">Select this record for export</a></p><p>Archive preserves history. Deletion removes this website's eligible personal record and linked history after a separate review and recent sign-in. Provider records and published photos are handled separately.</p><p><a href="${recordPath(id)}/delete">Review deletion eligibility</a></p><span hidden>${e(csrf)}</span>`;
export async function privacyRoute(request:Request,db:AtomicDatabase,actor:StaffActor,fields:Record<string,string>,now:number,page:Page):Promise<Response|null> {
 const url=new URL(request.url);
 if(url.pathname==='/guide/exports'){
  if(['GET','HEAD'].includes(request.method))return page('Selected exports',exportForm(actor.csrf,{ids:url.searchParams.get('selected')??'',count:url.searchParams.has('selected')?'1':''}));
  if(request.method!=='POST')return page('Selected exports','<p>Use the export review form.</p>',405);
  try{
   const ids=selectedExport(fields);const data=await reviewedExport(db,actor,ids,fields.stage==='download'?fields.fingerprint??'':null,now);
   if(fields.stage==='download')return new Response(data.csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="tyson-selected-records.csv"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
   return page('Review selected export',`<p>${data.records} selected records · ${data.rows} total rows. Only these exact IDs are included:</p><ul>${ids.map(id=>`<li>${e(id)}</li>`).join('')}</ul><p>CSV includes contacts, notes, quotes, status, approved payment/refund references and audit timestamps. Credentials, access links, session data and card data are excluded.</p><form method="post" action="/guide/exports"><input type="hidden" name="csrf" value="${e(actor.csrf)}"><input type="hidden" name="stage" value="download"><input type="hidden" name="ids" value="${e(ids.join(' '))}"><input type="hidden" name="count" value="${ids.length}"><input type="hidden" name="fingerprint" value="${data.fingerprint}"><button class="button button-primary">Download ${data.records} selected records as CSV</button></form><p><a href="/guide/exports">Change scope</a></p>`);
  }catch(error){return page('Selected exports',exportForm(actor.csrf,fields,error instanceof RangeError?error.message:'Export could not be verified. Your scope is preserved; check authentication and fresh capacity, then review again.'),error instanceof StaffAuthError?error.status:error instanceof RangeError?409:503);}
 }
 const match=/^\/guide\/requests\/([^/]+)\/delete$/.exec(url.pathname);if(!match)return null;
 const id=decodeURIComponent(match[1]!);if(!id||id.length>100)throw new RangeError('Invalid record ID.');
 if(!['GET','HEAD','POST'].includes(request.method))return page('Reviewed deletion','<p>Use the separate review screen.</p>',405);
 let error='';let status=200;let confirm=false;
 if(request.method==='POST'){
  try{const edit=deleteEdit(fields);
   if(fields.stage==='confirm'){
    if(fields.confirm!=='delete')throw new RangeError('Check the explicit deletion confirmation.');
    await deleteReviewedRecord(db,id,actor,edit,now);
    return page('Record deleted','<p role="status">Eligible live personal record and linked website history deleted. A non-sensitive deletion/audit marker remains. Provider records are unaffected. Retained recovery copies expire within seven days and restores must replay this deletion.</p><p><a href="/guide/history">Return to History/Exports</a></p>');
   }
   await reviewDeletion(db,id,actor,edit,now);confirm=true;
  }catch(failure){status=failure instanceof StaffAuthError?failure.status:failure instanceof RangeError?409:503;error=failure instanceof StaffAuthError?'Sign in again within 10 minutes, then review this record again.':failure instanceof RangeError?failure.message:'Deletion review is unavailable. Your form is preserved; check fresh capacity and retry.';}
 }
 const row=await workspaceRecord(db,id);if(!row)return page('Record unavailable',`<p>${e(error||'This record is unavailable; it may already have been deleted.')}</p><a href="/guide/history">History/Exports</a>`,404);
 const blocked=await deletionBlock(db,id,now);
 const operation=fields.operation??crypto.randomUUID();const version=fields.version??String(row.version);
 return page(confirm?'Confirm reviewed deletion':'Review deletion eligibility',`${error?`<p role="alert">${e(error)}</p>`:''}<p><a href="${recordPath(id)}">Return to ${e(row.reference)}</a></p><h2>${e(row.name)}</h2><p>Exact record: <code>${e(id)}</code> · submitted version ${e(version)} · current version ${row.version}.</p><p>This separate action removes contacts, notes, immutable quotes, linked website financial history, private access and delivery recipes for this record. Linked other customer records remain, with a deleted recommendation pointer removed. Archive preserves all of this history.</p><p>Stripe, Square and Printful records are unaffected. Photos and content are not deleted here. Recovery snapshots rotate out within seven days; deletion markers must be replayed before a restore is activated.</p>${blocked?`<p role="alert">${e(blocked)}</p>`:`<p>Currently eligible. Final confirmation repeats record, financial, session and recent sign-in checks atomically.</p>`}<form method="post" action="${recordPath(id)}/delete"><input type="hidden" name="csrf" value="${e(actor.csrf)}"><input type="hidden" name="operation" value="${e(operation)}"><input type="hidden" name="version" value="${e(version)}"><input type="hidden" name="stage" value="${confirm?'confirm':'review'}">${confirm?'<p><label><input type="checkbox" name="confirm" value="delete" required> I reviewed this exact record and want to delete its eligible live personal data and linked website history.</label></p>':''}<button class="button button-secondary"${blocked?' disabled':''}>${confirm?'Confirm deletion of this record':'Continue to separate deletion confirmation'}</button></form><p><a href="/guide/login?recent=1">Sign in again</a> if your sign-in is ten minutes old. If a record changes, copy your draft and reload its detail before starting a new review.</p>`,status);
}
