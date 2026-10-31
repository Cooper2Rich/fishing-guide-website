import { backupBody } from './backup-view.ts';
import { recoveryPaused } from './backups.ts';
import type { RuntimeEnv } from './env.ts';
import type { AuthDependencies } from './staff-auth.ts';
import { requireAdmin, requireTyson, staffSetup, StaffAuthError } from './staff-auth.ts';
import { boundedFields } from './intake-http.ts';
import { Repositories } from './storage/repositories.ts';
import type { InquiryRow } from './storage/records.ts';
import { detailBody, listBody, recordPath, workspacePage } from './workspace-view.ts';
import { saveWorkspaceEdit, workspaceEdit, workspaceFilter, workspaceList, workspaceRecord } from './workspace-store.ts';
import { currentPrices, priceEdit, savePrices } from './prices.ts';
import { priceBody } from './prices-view.ts';
import { currentReadiness, readinessEdit, saveReadiness } from './readiness.ts';
import { readinessBody } from './readiness-view.ts';
import { calendarWorkspace } from './calendar-http.ts';
import { customerAccessControls, customerAdminAction } from './customer-admin.ts';
import { approvalControls, approvalRoute } from './approval-http.ts';
import { Stripe, stripeConfig } from './stripe.ts';
import { CheckoutLifecycle } from './checkout-lifecycle.ts';
import { checkoutControls } from './checkout-admin.ts';
import { paymentControls,unavailablePaymentDraft } from './payment-view.ts';
import { phoneDraftRoute } from './phone-http.ts';
import { balanceEdit,recordBalance } from './balance.ts';
import { staffChangeRoute } from './change-http.ts';
import { changeMoneyRoute,changeMoneyControls } from './change-money-http.ts';
import { serviceStatus, reviewCapacity } from './service-status.ts';
import { resumeMail } from './mail-status.ts';
import { deletionJob } from './record-privacy.ts';
import { privacyRoute, privacyControls, exportForm } from './privacy-http.ts';

const areas: Record<string, string> = { '/guide/testimonials': 'Testimonials', '/guide/status': 'Service status' };
export async function workspaceRoute(request: Request, env: RuntimeEnv, deps: AuthDependencies = {}, approvalStripe?: Stripe): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (path !== '/guide' && !path.startsWith('/guide/')) return null;
  if (['/guide/login', '/guide/logout', '/guide/auth/google'].includes(path)) return null;
  try {
    let fields: Record<string, string> = {};
    if (request.method === 'POST') { try { fields = await boundedFields(request); } catch { throw new StaffAuthError(400); } }
    const actor = await requireAdmin(request, env, fields.csrf, deps); const { db } = await staffSetup(env, deps);
    const page = (title: string, body: string, status = 200) => workspacePage(title, body, actor, env, path, status);
    if(path==='/guide/backups' && ['GET','HEAD'].includes(request.method))return page('Backups and recovery',await backupBody(db,deps.now??Date.now()));
    if(await recoveryPaused(db))return page('Recovery isolated','<p>Private records, booking and payment actions are paused until owner recovery review.</p><a href="/guide/backups">Backup status</a>',503);
    const privacy=await privacyRoute(request,db,actor,fields,deps.now??Date.now(),page);
    if(privacy)return privacy;
    const quarantined=/^\/guide\/requests\/([^/]+)/.exec(path);
    if(quarantined&&await deletionJob(db,decodeURIComponent(quarantined[1]!)))return page('Deletion pending',`<p>This record is quarantined for confirmed deletion.</p><p><a href="${recordPath(decodeURIComponent(quarantined[1]!))}/delete">Continue deletion</a></p>`,409);
    if(path==='/guide/status'){
      if(request.method==='POST'){
        try{if(fields.action==='resume-mail')await resumeMail(db,actor,fields,deps.now??Date.now());else await reviewCapacity(db,actor,fields,deps.now??Date.now());return new Response(null,{status:303,headers:{Location:'/guide/status'}});}
        catch{return page('Service status','<p role="alert">Circuit review was not accepted. Reload fresh trusted usage and provider status before retrying.</p>'+await serviceStatus(db,env,actor.csrf,deps.now??Date.now()),409);}
      }
      if(!['GET','HEAD'].includes(request.method))return page('Service status','<p>Use the mail review form.</p>',405);
      return page('Service status',await serviceStatus(db,env,actor.csrf,deps.now??Date.now()));
    }
    const moneyAction=/^\/guide\/requests\/([^/]+)\/changes\/resolve(?:\/(review|progress))?$/.exec(path);
    if(moneyAction){
      if((fields.action==='refund' && moneyAction[2]!=='review'||moneyAction[2]==='progress') && !(approvalStripe?.config ?? stripeConfig(env)))return page('Online refund unavailable','<p>No provider refund was requested. Existing payment and refund states require manual reconciliation. Call Tyson at (903) 286-3878.</p>',503);
      return await changeMoneyRoute(request,db,approvalStripe??new Stripe(stripeConfig(env)),actor,decodeURIComponent(moneyAction[1]!),fields,deps.now??Date.now(),moneyAction[2]??'',page,deps.now===undefined?Date.now:()=>deps.now!);
    }
    const changeAction=/^\/guide\/requests\/([^/]+)\/changes(\/personal)?$/.exec(path);
    if(changeAction){const id=decodeURIComponent(changeAction[1]!);if(!id || id.length>100)throw new RangeError('Invalid reference.');return await staffChangeRoute(request,db,actor,id,fields,deps.now??Date.now(),page,Boolean(changeAction[2]),await changeMoneyControls(db,id,actor));}
    if(path==='/guide/phone')return await phoneDraftRoute(request,db,actor,fields,deps.now??Date.now(),page);
    const phoneAction=/^\/guide\/requests\/([^/]+)\/phone-confirm$/.exec(path);
    if(phoneAction){const id=decodeURIComponent(phoneAction[1]!);if(!id || id.length>100)throw new RangeError('Invalid reference.');return await approvalRoute(request,db,env,actor,id,fields,deps.now??Date.now(),page,approvalStripe,deps.now===undefined?Date.now:()=>deps.now!,true);}
    const balanceAction=/^\/guide\/requests\/([^/]+)\/balance$/.exec(path);
    if(balanceAction) {
      const id=decodeURIComponent(balanceAction[1]!);if(!id || id.length>100)throw new RangeError('Invalid reference.');
      if(request.method!=='POST')return page('Direct balance collection','<p>Use the direct collection form on the trip record.</p>',405);
      let error='';let status=409;
      try {
        const result=await recordBalance(db,id,actor.id,balanceEdit(fields,deps.now??Date.now()),deps.now??Date.now());
        if(result==='saved')return new Response(null,{status:303,headers:{Location:recordPath(id)}});
        error=result==='conflict'?'This operation was already used for different collection details. Review the audit history.':'Collection could not be recorded: the approval, balance, administrator or trip state changed.';
      }catch(failure){status=failure instanceof RangeError?400:503;error=failure instanceof RangeError?failure.message:'Collection could not be verified. Retry the same operation after reviewing the audit history.';}
      try{return page('Direct balance collection',await paymentControls(db,id,actor.csrf,fields,error),status);}
      catch{return page('Direct balance collection',unavailablePaymentDraft(fields,error),503);}
    }
    const checkoutAction = /^\/guide\/requests\/([^/]+)\/checkout$/.exec(path);
    if (checkoutAction) {
      if(!(approvalStripe?.config ?? stripeConfig(env)))return page('Online payment unavailable','<p>No checkout was created. Call Tyson at (903) 286-3878 for arrangements.</p>',503);
      if(request.method!=='POST') return page('Checkout reconciliation','<p>Use the checkout controls on the trip record.</p>',405);
      const id=decodeURIComponent(checkoutAction[1]!); if(!id || id.length>100) throw new RangeError('Invalid reference.');
      await new CheckoutLifecycle(db,approvalStripe??new Stripe(stripeConfig(env)),deps.now===undefined?Date.now:()=>deps.now!).run(id);
      return new Response(null,{status:303,headers:{Location:recordPath(id)}});
    }
    const approvalAction = /^\/guide\/requests\/([^/]+)\/approve$/.exec(path);
    if (approvalAction) {
      const id=decodeURIComponent(approvalAction[1]!); if(!id || id.length>100) throw new RangeError('Invalid reference.');
      return await approvalRoute(request,db,env,actor,id,fields,deps.now??Date.now(),page,approvalStripe,deps.now===undefined?Date.now:()=>deps.now!);
    }
    const accessAction = /^\/guide\/requests\/([^/]+)\/access$/.exec(path);
    if (accessAction) {
      let id: string; try { id = decodeURIComponent(accessAction[1]!); } catch { throw new RangeError('Invalid reference.'); }
      if (!id || id.length > 100) throw new RangeError('Invalid reference.');
      return await customerAdminAction(request, db, env, actor, id, fields, deps.now ?? Date.now(), page);
    }
    if (path === '/guide/calendar' || path.startsWith('/guide/calendar/')) return await calendarWorkspace(request, db, actor, deps.now ?? Date.now(), fields, page);
    if (path === '/guide/services') {
      if (!['GET', 'HEAD', 'POST'].includes(request.method)) return page('Method unavailable', '<p>Use the visible service form.</p>', 405);
      if (request.method === 'POST') await requireTyson(request, env, fields.csrf, deps);
      let readiness;
      try { readiness = await currentReadiness(db); } catch { return page('Seasonal readiness', readinessBody(null, actor.csrf, actor.role === 'tyson', deps.now ?? Date.now(), fields, 'Current readiness is unavailable. Your draft is preserved; reload and review before saving.'), 503); }
      let error = ''; let status = 200;
      if (request.method === 'POST') {
        try {
          const result = await saveReadiness(db, actor.id, readinessEdit(fields), deps.now ?? Date.now());
          if (result === 'saved') return new Response(null, { status: 303, headers: { Location: '/guide/services' } });
          status = 409; error = result === 'stale' ? 'Tyson changed the service configuration in another session. Review current settings before saving again.' : 'This operation key was used for a different edit. Reload and review.';
        } catch (failure) { status = failure instanceof RangeError ? 400 : 503; error = failure instanceof RangeError ? failure.message : 'The save could not be verified. Your draft is preserved; reload and review before retrying.'; }
        try { readiness = await currentReadiness(db); } catch { status = 503; error += ' Current settings could not be refreshed; the last successful read is shown.'; }
      }
      return page('Seasonal readiness', readinessBody(readiness, actor.csrf, actor.role === 'tyson', deps.now ?? Date.now(), fields, error), status);
    }
    if (path === '/guide' && ['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 303, headers: { Location: '/guide/requests' } });
    const detail = /^\/guide\/requests\/([^/]+)$/.exec(path);
    if (!['GET', 'HEAD'].includes(request.method) && !((detail || path === '/guide/prices') && request.method === 'POST')) return page('Method unavailable', '<p>Use the visible workspace forms.</p>', 405);
    if (path === '/guide/prices') {
      let prices;
      try { prices = await currentPrices(db); } catch { return page('Trip prices', priceBody(null, actor.csrf, fields, 'Current rates are unavailable. Your entered draft is preserved; reload and review before saving.'), 503); }
      let error = ''; let status = 200;
      if (request.method === 'POST') {
        try {
          const result = await savePrices(db, actor.id, priceEdit(fields), deps.now ?? Date.now());
          if (result === 'saved') return new Response(null, { status: 303, headers: { Location: '/guide/prices' } });
          status = 409; error = result === 'stale' ? 'Another administrator changed the rates. Review current rates before saving again.' : 'This operation key was used for a different edit. Reload and review.';
        } catch (failure) { status = failure instanceof RangeError ? 400 : 503; error = failure instanceof RangeError ? failure.message : 'The save could not be verified. Your draft is preserved; reload and review before retrying.'; }
        try { prices = await currentPrices(db); } catch { status = 503; error += ' Current rates could not be refreshed; the last successful read is shown.'; }
      }
      return page('Trip prices', priceBody(prices, actor.csrf, fields, error), status);
    }
    if (areas[path]) return page(areas[path]!, '<p><a href="/guide/services">Seasonal readiness</a></p><p>This workspace area is not available yet. No changes can be made here.</p><p><a href="/guide/requests">Return to Requests</a></p>');
    if (path === '/guide/requests' || path === '/guide/history') {
      const filter = workspaceFilter(url.searchParams, path === '/guide/history');
      return page(path === '/guide/history' ? 'History/Exports' : 'Requests', listBody(await workspaceList(db, filter), filter, path)+(path==='/guide/history'?exportForm(actor.csrf):''));
    }
    if (!detail) return page('Workspace page unavailable', '<p><a href="/guide/requests">Return to Requests</a></p>', 404);
    let id: string; try { id = decodeURIComponent(detail[1]!); } catch { throw new RangeError('Invalid reference.'); }
    if (!id || id.length > 100) throw new RangeError('Invalid reference.');
    let row = await workspaceRecord(db, id); if (!row) return page('Record unavailable', '<p>Return to Requests or search History.</p>', 404);
    const cursor = workspaceFilter(url.searchParams).cursor;
    const quotes = await new Repositories(db).quoteHistory(id, 25, cursor);
    const linked = await db.prepare('SELECT * FROM inquiries WHERE source_recommendation_id = ? ORDER BY created_at DESC, id DESC LIMIT 26').bind(id).all<InquiryRow>();
    let error = ''; let status = 200;
    if (request.method === 'POST') {
      try {
        const edit = workspaceEdit(fields); const result = await saveWorkspaceEdit(db, id, actor.id, edit, deps.now ?? Date.now());
        if (result === 'saved') return new Response(null, { status: 303, headers: { Location: recordPath(id) } });
        status = 409; error = result === 'stale' ? 'Another administrator changed this record. Review the current values before saving again.' : 'This operation key has already been used for a different edit. Reload and review.';
      } catch (failure) { status = failure instanceof RangeError ? 400 : 503; error = failure instanceof RangeError ? failure.message : 'The save could not be verified. Your draft is preserved; reload and review before retrying.'; }
      try { row = await workspaceRecord(db, id) ?? row; } catch { status = 503; error += ' Current values could not be refreshed; displayed values are from the last successful read. Your entered draft is preserved.'; }
    }
    let accessControls: string;
    try { accessControls = await customerAccessControls(db, id, actor.csrf, env, deps.now ?? Date.now()); }
    catch { status = 503; accessControls = '<h2>Customer private links</h2><p>Private link eligibility could not be verified. Reload the record before managing access.</p>'; }
    return page(row.reference, detailBody(row, quotes, linked.results, actor.csrf, fields, error) + `<p><a href="${recordPath(id)}/changes">Review change / cancellation requests</a></p>` + await paymentControls(db,id,actor.csrf) + await approvalControls(db,id,actor.csrf,actor.role==='tyson') + accessControls + await checkoutControls(db,id,actor.csrf)+privacyControls(id,actor.csrf), status);
  } catch (error) {
    const status = error instanceof StaffAuthError ? error.status : error instanceof RangeError ? 400 : 503;
    return new Response(`<h1>${status === 400 ? 'Invalid workspace filter or form' : 'Workspace access unavailable'}</h1><p>No record data is shown.</p><p><a href="/guide/login">Sign in again</a></p>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}
