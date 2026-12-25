import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { StaffAuthError } from './staff-auth.ts';
import { escapeWorkspace as e, recordPath, workspaceTabs } from './workspace-view.ts';
import { exportableWorkspaceRecord, workspaceFilter, workspaceList, workspaceRecord } from './workspace-store.ts';
import { deleteEdit, deleteReviewedRecord, deletionBlock, deletionJob, reviewDeletion } from './record-privacy.ts';
import { reviewedExport, selectedExport } from './record-export.ts';
const pendingForm=(id:string,csrf:string,operation:string,version:number,stage:number)=>`<p role="status">Deletion is pending (cleanup stage ${stage+1} of 30). This record is quarantined: customer access, edits and new dispatch are disabled. Personal rows remain until all cleanup passes finish.</p><form method="post" action="${recordPath(id)}/delete"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="operation" value="${e(operation)}"><input type="hidden" name="version" value="${version}"><input type="hidden" name="stage" value="confirm"><input type="hidden" name="confirm" value="delete"><button class="button button-primary">Continue confirmed deletion</button></form><p>Each continuation requires the original administrator to have signed in within 10 minutes. Leave and return to this screen to continue safely.</p>`;
type Page=(title:string,body:string,status?:number)=>Response;
export const historyTabs = (exporting: boolean) => workspaceTabs('History and exports', [
  { href: '/guide/history', name: 'Find records', current: !exporting },
  { href: '/guide/exports', name: 'Export', current: exporting },
]);
async function exportForm(db: AtomicDatabase, url: URL, csrf: string, selected: string[], error = ''): Promise<string> {
  const params = new URLSearchParams(url.searchParams);
  params.delete('selected');
  const filter = workspaceFilter(params, true);
  const page = await workspaceList(db, filter);
  const records = new Map(page.records.map(row => [row.id, row]));
  for (const id of selected.slice(0, 10)) {
    if (records.has(id) || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) continue;
    const row = await exportableWorkspaceRecord(db, id);
    if (row) records.set(id, row);
  }
  const next = new URLSearchParams({ q: filter.search });
  if (page.next) { next.set('before', String(page.next.createdAt)); next.set('id', page.next.id); }
  return `${error ? `<p role="alert">${e(error)}</p>` : ''}<h2>Select records to export</h2>
    <p>Select up to 10 records and review the scope before downloading. Each download includes all selected quote, payment and audit rows, up to 1,000 rows or 1 MB. Larger scopes fail without truncation. Private downloads contain customer information.</p>
    <form method="post" action="/guide/exports"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="cursor" value="${e(next.toString())}">
    <div class="field"><label for="export-search">Search name, email or reference</label><input id="export-search" name="q" maxlength="100" value="${e(filter.search)}"></div><button class="button button-secondary" name="stage" value="search">Find records</button>
    <fieldset><legend>Records to include</legend>
    ${[...records.values()].map((row,index) => `<div class="field"><label><input type="checkbox" name="pick${index}" value="${e(row.id)}"${selected.includes(row.id) ? ' checked' : ''}> ${e(row.name)} · ${e(row.reference)}${row.archived ? ' · Archived' : ''}</label></div>`).join('') || '<p>No matches.</p>'}</fieldset>
    ${page.next ? '<button class="button button-secondary" name="stage" value="page">Next 25 records</button>' : ''}
    <button class="button button-primary" name="stage" value="review">Review export scope</button></form>`;
}
export const privacyControls=(id:string,csrf:string)=>`<h2>Export or reviewed deletion</h2><p>Record ID: <code>${e(id)}</code>. <a href="/guide/exports?selected=${encodeURIComponent(id)}">Select this record for export</a></p><p>Archive preserves history. Deletion removes this website's eligible personal record and linked history after a separate review and recent sign-in. Provider records and published photos are handled separately.</p><p><a href="${recordPath(id)}/delete">Review deletion eligibility</a></p><span hidden>${e(csrf)}</span>`;
export async function privacyRoute(request:Request,db:AtomicDatabase,actor:StaffActor,fields:Record<string,string>,now:number,page:Page):Promise<Response|null> {
 const url=new URL(request.url);
 if(url.pathname==='/guide/exports'){
  const tabs = historyTabs(true);
  if(['GET','HEAD'].includes(request.method))return page('History and exports',tabs + await exportForm(db,url,actor.csrf,url.searchParams.getAll('selected').slice(0,1)));
  if(request.method!=='POST')return page('Selected exports','<p>Use the export review form.</p>',405);
  const picks = Object.entries(fields).filter(([key]) => /^pick(?:[0-9]|[12][0-9]|3[0-4])$/.test(key));
  const selection = picks.length ? picks.map(([,id]) => id) : (fields.ids ?? '').trim().split(/\s+/).filter(Boolean);
  try{
   const input = Object.fromEntries(Object.entries(fields).filter(([key]) => !['q','cursor'].includes(key) && !picks.some(([pick]) => pick === key)));
   if (fields.stage === 'search' || fields.stage === 'page') {
    if (Object.keys(input).some(key=>!['csrf','stage'].includes(key)) || selection.length>10) throw new RangeError('Select up to 10 records.');
    const target = new URL(url);
    target.search = fields.stage === 'page' ? fields.cursor ?? '' : new URLSearchParams({q:fields.q ?? ''}).toString();
    return page('History and exports',tabs + await exportForm(db,target,actor.csrf,selection));
   }
   if (picks.length && (fields.stage !== 'review' || fields.ids !== undefined || fields.count !== undefined)) throw new RangeError('Use the export review form.');
   const ids=selectedExport(picks.length ? { ...input, ids: selection.join(' '), count: String(selection.length) } : input);
   const data=await reviewedExport(db,actor,ids,fields.stage==='download'?fields.fingerprint??'':null,now);
   if(fields.stage==='download')return new Response(data.csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="tyson-selected-records.csv"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
   return page('Review selected export',`<p>${data.records} selected records · ${data.rows} total rows. Only these exact IDs are included:</p><ul>${ids.map(id=>`<li>${e(id)}</li>`).join('')}</ul><p>CSV includes contacts, notes, quotes, status, approved payment/refund references and audit timestamps. Credentials, access links, session data and card data are excluded.</p><form method="post" action="/guide/exports"><input type="hidden" name="csrf" value="${e(actor.csrf)}"><input type="hidden" name="stage" value="download"><input type="hidden" name="ids" value="${e(ids.join(' '))}"><input type="hidden" name="count" value="${ids.length}"><input type="hidden" name="fingerprint" value="${data.fingerprint}"><button class="button button-primary">Download ${data.records} selected records as CSV</button></form><p><a href="/guide/exports">Change scope</a></p>`);
  }catch(error){return page('History and exports',tabs + await exportForm(db,url,actor.csrf,selection,error instanceof RangeError?error.message:'Export could not be verified. Your scope is preserved; check authentication and fresh capacity, then review again.'),error instanceof StaffAuthError?error.status:error instanceof RangeError?409:503);}
 }
 const match=/^\/guide\/requests\/([^/]+)\/delete$/.exec(url.pathname);if(!match)return null;
 const id=decodeURIComponent(match[1]!);if(!id||id.length>100)throw new RangeError('Invalid record ID.');
 if(!['GET','HEAD','POST'].includes(request.method))return page('Reviewed deletion','<p>Use the separate review screen.</p>',405);
 let error='';let status=200;let confirm=false;
 if(request.method==='POST'){
  try{const edit=deleteEdit(fields);
   if(fields.stage==='confirm'){
    if(fields.confirm!=='delete')throw new RangeError('Check the explicit deletion confirmation.');
    const complete=await deleteReviewedRecord(db,id,actor,edit,now);
    if(!complete){const job=await deletionJob(db,id);return page('Deletion pending',pendingForm(id,actor.csrf,edit.operation,edit.version,job?.stage??0),202);}
    return page('Record deleted','<p role="status">Eligible live personal record and linked website history deleted. A non-sensitive deletion/audit marker remains. Provider records are unaffected. Recovery copies must expire within seven days and restores must replay this deletion.</p><p><a href="/guide/history">Return to History/Exports</a></p>');
   }
   await reviewDeletion(db,id,actor,edit,now);confirm=true;
  }catch(failure){status=failure instanceof StaffAuthError?failure.status:failure instanceof RangeError?409:503;error=failure instanceof StaffAuthError?'Sign in again within 10 minutes, then review this record again.':failure instanceof RangeError?failure.message:'Deletion review is unavailable. Your form is preserved; check fresh capacity and retry.';}
 }
 const job=await deletionJob(db,id);
 if(job){const receipt=await db.prepare('SELECT actor_id,reviewed_version FROM deletion_markers WHERE operation_key=?').bind(job.operation_key).first<{actor_id:string;reviewed_version:number}>();
 return page('Deletion pending',`${error?`<p role="alert">${e(error)}</p>`:''}${receipt?.actor_id===actor.id?pendingForm(id,actor.csrf,job.operation_key.slice(7),receipt.reviewed_version,job.stage):'<p>Deletion is pending. The administrator who confirmed this operation must continue it.</p>'}`,error?status:202);}
 const row=await workspaceRecord(db,id);if(!row)return page('Record unavailable',`<p>${e(error||'This record is unavailable; it may already have been deleted.')}</p><a href="/guide/history">History/Exports</a>`,404);
 const blocked=await deletionBlock(db,id,now);
 const operation=fields.operation??crypto.randomUUID();const version=fields.version??String(row.version);
 return page(confirm?'Confirm reviewed deletion':'Review deletion eligibility',`${error?`<p role="alert">${e(error)}</p>`:''}<p><a href="${recordPath(id)}">Return to ${e(row.reference)}</a></p><h2>${e(row.name)}</h2><p>Exact record: <code>${e(id)}</code> · submitted version ${e(version)} · current version ${row.version}.</p><p>This separate action removes contacts, notes, immutable quotes, linked website financial history, private access and delivery recipes for this record. Linked other customer records remain, with a deleted recommendation pointer removed. Archive preserves all of this history.</p><p>Stripe, Square and Printful records are unaffected. Photos and content are not deleted here. Recovery snapshots must expire within seven days; deletion markers must be replayed before a restore is activated.</p>${blocked?`<p role="alert">${e(blocked)}</p>`:`<p>Currently eligible. Final confirmation repeats record, financial, session and recent sign-in checks atomically.</p>`}<form method="post" action="${recordPath(id)}/delete"><input type="hidden" name="csrf" value="${e(actor.csrf)}"><input type="hidden" name="operation" value="${e(operation)}"><input type="hidden" name="version" value="${e(version)}"><input type="hidden" name="stage" value="${confirm?'confirm':'review'}">${confirm?'<p><label><input type="checkbox" name="confirm" value="delete" required> I reviewed this exact record and want to delete its eligible live personal data and linked website history.</label></p>':''}<button class="button button-secondary"${blocked?' disabled':''}>${confirm?'Confirm deletion of this record':'Continue to separate deletion confirmation'}</button></form><p><a href="/guide/login?recent=1">Sign in again</a> if your sign-in is ten minutes old. If a record changes, copy your draft and reload its detail before starting a new review.</p>`,status);
}
