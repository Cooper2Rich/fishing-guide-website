import { backupBody } from './backup-view.ts';
import { recoveryPaused } from './backups.ts';
import type { RuntimeEnv } from './env.ts';
import type { AuthDependencies } from './staff-auth.ts';
import { requireAdmin, staffSetup, StaffAuthError } from './staff-auth.ts';
import { boundedFields } from './intake-http.ts';
import { quoteHistory } from './storage/repositories.ts';
import type { InquiryRow } from './storage/records.ts';
import { listBody, manageRecordBody, quoteRecordBody, recordPath, recordTabPath, recordTabs, tripRecordBody, workspacePage } from './workspace-view.ts';
import type { RecordTab } from './workspace-view.ts';
import { saveWorkspaceEdit, workspaceEdit, workspaceFilter, workspaceList, workspaceNavigation, workspaceRecord } from './workspace-store.ts';
import { json } from './http.ts';
import { calendarWorkspace } from './calendar-http.ts';
import { customerAccessControls, customerAdminAction } from './customer-admin.ts';
import { approvalAvailability, approvalControls, phoneConfirmationRoute } from './approval-http.ts';
import { checkoutControls } from './checkout-admin.ts';
import { paymentControls,unavailablePaymentDraft } from './payment-view.ts';
import { phoneDraftRoute } from './phone-http.ts';
import { balanceEdit,recordBalance } from './balance.ts';
import { staffChangeRoute } from './change-http.ts';
import { changeMoneyRoute,changeMoneyControls } from './change-money-http.ts';
import { serviceStatus, statusTabs, reviewCapacity } from './service-status.ts';
import { intakeCapacityAvailable } from './booking-store.ts';
import { resumeMail } from './mail-status.ts';
import { deletionJob } from './record-privacy.ts';
import { privacyRoute, privacyControls, historyTabs } from './privacy-http.ts';

export async function workspaceRoute(request: Request, env: RuntimeEnv, deps: AuthDependencies = {}): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (path !== '/guide' && !path.startsWith('/guide/')) return null;
  if (['/guide/login', '/guide/logout', '/guide/auth/google'].includes(path)) return null;
  let page: ((title: string, body: string, status?: number) => Response) | undefined;
  try {
    let fields: Record<string, string> = {};
    if (request.method === 'POST') { try { fields = await boundedFields(request, path === '/guide/exports' ? 38 : 24); } catch { throw new StaffAuthError(400); } }
    const actor = await requireAdmin(request, env, fields.csrf, deps); const { db } = await staffSetup(env, deps);
    let navigation: Awaited<ReturnType<typeof workspaceNavigation>> = null;
    page = (title: string, body: string, status = 200) => workspacePage(title, body, actor, env, path, status, navigation);
    const paused = await recoveryPaused(db);
    if (!paused && path === '/guide/jump' && ['GET','HEAD'].includes(request.method)) {
      const filter = workspaceFilter(url.searchParams);
      const matches = filter.search ? (await workspaceList(db, { ...filter, archive: 'all' })).records.slice(0, 8) : [];
      return json(matches.map(row => ({ name: row.name, reference: row.reference, href: recordPath(row.id) })), 200, { 'Cache-Control': 'private, no-store' });
    }
    if (!paused) navigation = await workspaceNavigation(db, deps.now ?? Date.now());
    if(path==='/guide/backups' && ['GET','HEAD'].includes(request.method))return page('Backups and recovery',await backupBody(db,deps.now??Date.now()));
    if(paused)return page('Recovery isolated','<p>Private records, booking and payment actions are paused until owner recovery review.</p><a href="/guide/backups">Backup status</a>',503);
    const record = /^\/guide\/requests\/([^/]+)(?:\/(.*))?$/.exec(path);
    let row: InquiryRow | null = null;
    let tab: RecordTab = 'trip';
    if (record) {
      const id = decodeURIComponent(record[1]!);
      if (!id || id.length > 100) throw new RangeError('Invalid reference.');
      const section = record[2] ?? '';
      const quarantined = await deletionJob(db,id);
      if (quarantined && section !== 'delete') {
        return page('Deletion pending',`<p>This record is quarantined for confirmed deletion.</p><p><a href="${recordPath(id)}/delete">Continue deletion</a></p>`,409);
      }
      if (section === 'delete' && (quarantined || request.method === 'POST')) {
        return await privacyRoute(request,db,actor,fields,deps.now??Date.now(),page);
      }
      row = await workspaceRecord(db, id);
      if (!row) return page('Record unavailable', '<p>Return to Requests or search History.</p>', 404);
      const requestedTab = url.searchParams.get('tab');
      if (requestedTab && !['trip', 'payment', 'changes', 'manage'].includes(requestedTab)) throw new RangeError('Invalid record tab.');
      tab = section.startsWith('changes') ? 'changes' : ['balance','checkout'].includes(section) ? 'payment' :
        ['access','delete'].includes(section) || fields.action === 'archive' || fields.action === 'unarchive' ? 'manage' :
          requestedTab === 'payment' || !requestedTab && url.searchParams.has('before') ? 'payment' : requestedTab === 'manage' ? 'manage' : 'trip';
      const attention = new Set<RecordTab>();
      const flags = await db.prepare(`SELECT
        (EXISTS(SELECT 1 FROM checkout_lifecycles WHERE inquiry_id=? AND exception_code IS NOT NULL) OR
         EXISTS(SELECT 1 FROM checkout_attempts WHERE inquiry_id=? AND state IN ('unknown','expiry-pending')) OR
         EXISTS(SELECT 1 FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id
           LEFT JOIN checkout_attempts c ON c.id=d.checkout_id WHERE e.state='failed'
           AND (c.inquiry_id=? OR json_extract(d.verified_json,'$.booking')=?))) AS payment,
        EXISTS(SELECT 1 FROM change_requests WHERE inquiry_id=? AND state IN ('requested','reviewing')) AS changes`)
        .bind(id,id,id,id,id).first<{payment:number;changes:number}>();
      if (flags?.payment) attention.add('payment');
      if (flags?.changes) attention.add('changes');
      const base = page;
      page = (title, body, status = 200) => base(title, recordTabs(row!, tab, attention) + body, status);
      if (requestedTab === 'changes' && !section && ['GET','HEAD'].includes(request.method)) {
        return new Response(null,{status:303,headers:{Location:recordTabPath(id,'changes')}});
      }
    }
    const privacy=await privacyRoute(request,db,actor,fields,deps.now??Date.now(),page);
    if(privacy)return privacy;
    if(path==='/guide/status'){
      if(request.method==='POST'){
        try{if(fields.action==='resume-mail')await resumeMail(db,actor,fields,deps.now??Date.now());else await reviewCapacity(db,actor,fields,deps.now??Date.now());return new Response(null,{status:303,headers:{Location:'/guide/status?tab=limits'}});}
        catch{return page('Service status','<p role="alert">Circuit review was not accepted. Reload fresh trusted usage and provider status before retrying.</p>'+await serviceStatus(db,actor.csrf,deps.now??Date.now(),'limits'),409);}
      }
      if(!['GET','HEAD'].includes(request.method))return page('Service status','<p>Use the mail review form.</p>',405);
      const tab = statusTabs.find(([key]) => key === url.searchParams.get('tab'))?.[0] ?? 'overview';
      const intakeConfigured = /^[a-f0-9]{64,128}$/.test(env.INTAKE_SECRET ?? '') || env.MANAGED_INTAKE_ENABLED === 'true';
      const requestsOn = tab === 'overview' && intakeConfigured && await intakeCapacityAvailable(db,deps.now??Date.now());
      return page('Service status',await serviceStatus(db,actor.csrf,deps.now??Date.now(),tab,requestsOn));
    }
    const moneyAction=/^\/guide\/requests\/([^/]+)\/changes\/resolve(?:\/(review|progress))?$/.exec(path);
    if(moneyAction){
      if (fields.action==='refund' && moneyAction[2]!=='review' || moneyAction[2]==='progress')return page('Online refund unavailable','<p>No provider refund was requested. Existing payment and refund states require manual reconciliation. Call Tyson at (903) 286-3878.</p>',503);
      return await changeMoneyRoute(request,db,actor,decodeURIComponent(moneyAction[1]!),fields,deps.now??Date.now(),moneyAction[2]??'',page);
    }
    const changeAction=/^\/guide\/requests\/([^/]+)\/changes(\/personal)?$/.exec(path);
    if(changeAction){const id=decodeURIComponent(changeAction[1]!);if(!id || id.length>100)throw new RangeError('Invalid reference.');return await staffChangeRoute(request,db,actor,id,fields,deps.now??Date.now(),page,Boolean(changeAction[2]),await changeMoneyControls(db,id,actor));}
    if(path==='/guide/phone')return await phoneDraftRoute(request,db,actor,fields,deps.now??Date.now(),page);
    const phoneAction=/^\/guide\/requests\/([^/]+)\/phone-confirm$/.exec(path);
    if(phoneAction){const id=decodeURIComponent(phoneAction[1]!);if(!id || id.length>100)throw new RangeError('Invalid reference.');return await phoneConfirmationRoute(request,db,actor,id,fields,deps.now??Date.now(),page);}
    const balanceAction=/^\/guide\/requests\/([^/]+)\/balance$/.exec(path);
    if(balanceAction) {
      const id=decodeURIComponent(balanceAction[1]!);if(!id || id.length>100)throw new RangeError('Invalid reference.');
      if(request.method!=='POST')return page('Direct balance collection','<p>Use the direct collection form on the trip record.</p>',405);
      let error='';let status=409;
      try {
        const result=await recordBalance(db,id,actor.id,balanceEdit(fields,deps.now??Date.now()),deps.now??Date.now());
        if(result==='saved')return new Response(null,{status:303,headers:{Location:recordTabPath(id,'payment')}});
        error=result==='conflict'?'This operation was already used for different collection details. Review the audit history.':'Collection could not be recorded: the approval, balance, administrator or trip state changed.';
      }catch(failure){status=failure instanceof RangeError?400:503;error=failure instanceof RangeError?failure.message:'Collection could not be verified. Retry the same operation after reviewing the audit history.';}
      try{return page('Direct balance collection',await paymentControls(db,id,actor.csrf,fields,error),status);}
      catch{return page('Direct balance collection',unavailablePaymentDraft(fields,error),503);}
    }
    if (/^\/guide\/requests\/[^/]+\/checkout$/.test(path)) {
      return page('Online payment unavailable','<p>No checkout was created. Call Tyson at (903) 286-3878 for arrangements.</p>',503);
    }
    const approvalAction = /^\/guide\/requests\/([^/]+)\/approve$/.exec(path);
    if (approvalAction) {
      const id=decodeURIComponent(approvalAction[1]!); if(!id || id.length>100) throw new RangeError('Invalid reference.');
      if (actor.role !== 'tyson') throw new StaffAuthError(403);
      if (['GET','HEAD'].includes(request.method)) {
        return page('Trip approval review', '<p>Online booking and payment are unavailable. Review current arrangements and call the customer.</p>' + await approvalAvailability(db,id,url.searchParams,deps.now ?? Date.now()));
      }
      return page('Online booking unavailable','<p>Unpaid request intake remains open. No checkout or deposit was created. Call Tyson at (903) 286-3878 for arrangements.</p>',503);
    }
    const accessAction = /^\/guide\/requests\/([^/]+)\/access$/.exec(path);
    if (accessAction) {
      let id: string; try { id = decodeURIComponent(accessAction[1]!); } catch { throw new RangeError('Invalid reference.'); }
      if (!id || id.length > 100) throw new RangeError('Invalid reference.');
      return await customerAdminAction(request, db, env, actor, id, fields, deps.now ?? Date.now(), page);
    }
    if (path === '/guide/calendar' || path.startsWith('/guide/calendar/')) return await calendarWorkspace(request, db, actor, deps.now ?? Date.now(), fields, page);
    if (path === '/guide/prices' || path === '/guide/services') {
      return ['GET','HEAD'].includes(request.method)
        ? new Response(null,{ status:303, headers:{ Location:'/guide/trips' } })
        : page('Trips offered','<p>This form moved. <a href="/guide/trips">Open the trip editor</a> to review the current trip before saving.</p>',409);
    }
    if (path === '/guide' && ['GET', 'HEAD'].includes(request.method)) return page('Guide workspace', '<p>Choose an area to get started.</p><p><a href="/guide/requests">Open the Requests inbox</a></p>');
    const detail = /^\/guide\/requests\/([^/]+)$/.exec(path);
    if (!['GET', 'HEAD'].includes(request.method) && !(detail && request.method === 'POST')) return page('Method unavailable', '<p>Use the visible workspace forms.</p>', 405);
    if (path === '/guide/requests' || path === '/guide/history') {
      const params = new URLSearchParams(url.searchParams);
      if (path === '/guide/requests' && !params.has('archive')) params.set('archive', params.size ? 'active' : 'follow-up');
      const filter = workspaceFilter(params, path === '/guide/history');
      return page(path === '/guide/history' ? 'History and exports' : 'Requests',
        (path === '/guide/requests' ? '<p class="workspace-notice">Check Requests daily while email alerts are off. A request does not hold a date. Online booking and payment are unavailable.</p>' : historyTabs(false)) +
        listBody(await workspaceList(db, filter), filter, path, navigation?.total));
    }
    if (!detail) return page('Workspace page unavailable', '<p><a href="/guide/requests">Return to Requests</a></p>', 404);
    let id: string; try { id = decodeURIComponent(detail[1]!); } catch { throw new RangeError('Invalid reference.'); }
    if (!id || id.length > 100) throw new RangeError('Invalid reference.');
    if (!row) return page('Record unavailable', '<p>Return to Requests or search History.</p>', 404);
    let error = ''; let status = 200;
    if (request.method === 'POST') {
      try {
        const edit = workspaceEdit(fields); const result = await saveWorkspaceEdit(db, id, actor.id, edit, deps.now ?? Date.now());
        if (result === 'saved') return new Response(null, { status: 303, headers: { Location: recordTabPath(id, tab) } });
        status = 409; error = result === 'stale' ? 'Another administrator changed this record. Review the current values before saving again.' : 'This operation key has already been used for a different edit. Reload and review.';
      } catch (failure) { status = failure instanceof RangeError ? 400 : 503; error = failure instanceof RangeError ? failure.message : 'The save could not be verified. Your draft is preserved; reload and review before retrying.'; }
      try { row = await workspaceRecord(db, id) ?? row; } catch { status = 503; error += ' Current values could not be refreshed; displayed values are from the last successful read. Your entered draft is preserved.'; }
    }
    if (tab === 'payment') {
      const params = new URLSearchParams(url.searchParams);
      params.delete('tab');
      const quotes = await quoteHistory(db, id, 25, workspaceFilter(params).cursor);
      return page(row.reference, await paymentControls(db,id,actor.csrf) + await checkoutControls(db,id,actor.csrf) + quoteRecordBody(row, quotes), status);
    }
    if (tab === 'manage') {
      let accessControls: string;
      try { accessControls = await customerAccessControls(db, id, actor.csrf, env, deps.now ?? Date.now()); }
      catch { status = 503; accessControls = '<h2>Customer private links</h2><p>Private link eligibility could not be verified. Reload the record before managing access.</p>'; }
      return page(row.reference, manageRecordBody(row, actor.csrf, fields, error) + accessControls + privacyControls(id,actor.csrf), status);
    }
    const linked = await db.prepare('SELECT * FROM inquiries WHERE source_recommendation_id = ? ORDER BY created_at DESC, id DESC LIMIT 26').bind(id).all<InquiryRow>();
    const trip = tripRecordBody(row, linked.results, actor.csrf, fields, error);
    const phone = row.business_state === 'requested' && row.kind !== 'recommendation' &&
      await db.prepare("SELECT id FROM audit_entries WHERE inquiry_id=? AND action='phone.draft' LIMIT 1").bind(id).first();
    if (phone && actor.role === 'tyson') {
      return phoneConfirmationRoute(new Request(request.url), db, actor, id, {}, deps.now ?? Date.now(),
        (_title, body, formStatus = 200) => page!(row!.reference, body + trip, status === 200 ? formStatus : status));
    }
    const next = await approvalControls(db,id,actor.csrf,actor.role==='tyson');
    return page(row.reference, (phone ? '<p>Only Tyson can confirm a phone booking.</p>' : next) + trip, status);
  } catch (error) {
    const status = error instanceof StaffAuthError ? error.status : error instanceof RangeError ? 400 : 503;
    if (path === '/guide' && status === 401) return null;
    if (page) return page(status === 400 ? 'Invalid workspace filter or form' : 'Workspace page unavailable', '<p>Return to the workspace areas and try again.</p>', status);
    return new Response(`<h1>${status === 400 ? 'Invalid workspace filter or form' : 'Workspace access unavailable'}</h1><p>No record data is shown.</p><p><a href="/guide/login">Sign in again</a></p>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}
