import type { RuntimeEnv } from './env.ts';
import { stripeCheckoutResponse } from './http.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import { boundedFields } from './intake-http.ts';
import { readStaffCookie, staffOrigin, StaffAuthError } from './staff-auth.ts';
import { closeCustomerSession, customerCsrf, customerPath, customerSecret, customerSession, exchangeCustomerLink } from './customer-access.ts';
import type { CustomerScope } from './customer-access.ts';
import { customerEntry, customerPage, customerRecord } from './customer-view.ts';
import { CheckoutLifecycle } from './checkout-lifecycle.ts';
import { Stripe, stripeConfig } from './stripe.ts';
import { balanceSummary } from './balance.ts';
import { changeHistory,submitChange } from './changes.ts';
import { changeForm,changeHistoryBody,preservedChangeDraft,changeFinancialProgress } from './change-view.ts';

export const customerCookieName = (scope: CustomerScope) => scope === 'full-record' ? '__Secure-trip-full' : '__Secure-trip-payment';
export const customerCookie = (scope: CustomerScope, token: string, seconds: number) => `${customerCookieName(scope)}=${token}; Path=/private/${scope === 'full-record' ? 'full' : 'payment'}/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
/** Fragments never reach HTTP/access logs. Query tokens are never accepted,
 * reflected or redirected. Capability/session changes require a same-origin
 * POST. GET/HEAD only read customer data and never change trip state. */
export async function customerRoute(request: Request, env: RuntimeEnv, dbPort?: AtomicDatabase, now = Date.now(), checkoutStripe?: Stripe, clock:()=>number=Date.now): Promise<Response | null> {
  const url = new URL(request.url); if (!url.pathname.startsWith('/private/')) return null;
  const match = /^\/private\/(full|payment)\/([^/]{1,300})(?:\/(exchange|close|pay|changes))?$/.exec(url.pathname);
  if (!match) return customerPage('Private link unavailable', '<p>Use your latest private link or call Tyson for help. No trip information is shown.</p>', 404);
  const scope: CustomerScope = match[1] === 'full' ? 'full-record' : 'payment-only';
  if(match[3]==='pay' && !(checkoutStripe?.config ?? stripeConfig(env))) return customerPage('Online payment unavailable','<p>No payment was taken. Call Tyson at <a href="tel:+19032863878">(903) 286-3878</a> for arrangements.</p>',503);
  let id = ''; try { id = decodeURIComponent(match[2]!); } catch { /* Generic denial below. */ }
  const denied = () => customerEntry(scope, id || 'unavailable', true);
  if (!id || id.length > 100 || url.search || !['GET', 'HEAD', 'POST'].includes(request.method)) return denied();
  try {
    if (!dbPort && !env.DB) return denied();
    const db = dbPort ?? atomicDatabaseForD1(env.DB!); const secret = customerSecret(env.CUSTOMER_ACCESS_SECRET);
    const token = readStaffCookie(request, customerCookieName(scope));
    if (request.method === 'POST') {
      if (!staffOrigin(request)) return denied();
      const fields = await boundedFields(request);
      if(match[3]==='changes' && scope==='full-record' && token && fields.csrf===await customerCsrf(secret,token)) {
        const access=await customerSession(db,token,id,scope,now);if(!access)return denied();
        let error='';let status=409;
        try {await submitChange(db,id,{kind:'customer',token},fields,now);return new Response(null,{status:303,headers:{Location:customerPath(scope,id)}});}
        catch(failure){if(failure instanceof StaffAuthError)return denied();status=failure instanceof RangeError?409:503;error=failure instanceof RangeError?failure.message:'The save could not be verified. Retry the same operation after reviewing the record.';}
        try{return customerPage('Change request needs review',changeHistoryBody(await changeHistory(db,id))+changeForm(access,fields.csrf,customerPath(scope,id)+'/changes',false,false,fields,error),status);}
        catch{return customerPage('Change request needs review',preservedChangeDraft(fields,error,customerPath(scope,id)+'/changes'),503);}
      }
      if (match[3] === 'pay' && scope==='payment-only' && token && fields.csrf===await customerCsrf(secret,token)
        && await customerSession(db,token,id,scope,now)) {
        const result=await new CheckoutLifecycle(db,checkoutStripe??new Stripe(stripeConfig(env)),clock).run(id);
        return result.state==='payable' ? stripeCheckoutResponse(new Response(null,{status:303,headers:{Location:result.url}}))
          : customerPage('Payment needs review','<p>Payment is unavailable while the original checkout and deadline are reconciled. No new deadline or reservation was created. Call Tyson for help.</p>',409);
      }
      if (match[3] === 'exchange') {
        const raw = fields.capability ?? ''; let capability = raw;
        if (raw.includes('#')) { const link = new URL(raw); if (link.origin !== url.origin || link.pathname !== customerPath(scope, id) || link.search) return denied(); capability = link.hash.slice(1); }
        const session = await exchangeCustomerLink(db, capability, id, scope, now);
        return new Response(null, { status: 303, headers: { Location: customerPath(scope, id), 'Set-Cookie': customerCookie(scope, session.token, Math.max(1, Math.floor((session.expires - now) / 1000))) } });
      }
      if (match[3] === 'close' && token && fields.csrf === await customerCsrf(secret, token) && await customerSession(db, token, id, scope, now)) {
        await closeCustomerSession(db, token, now);
        return new Response(null, { status: 303, headers: { Location: customerPath(scope, id), 'Set-Cookie': customerCookie(scope, '', 0) } });
      }
      return denied();
    }
    if (match[3]) return denied();
    const access = await customerSession(db, token, id, scope, now);
    if(!access)return customerEntry(scope,id,Boolean(token));
    const csrf=await customerCsrf(secret,token);
    const changes=scope==='full-record'?await changeFinancialProgress(db,id)+changeHistoryBody(await changeHistory(db,id))+changeForm(access,csrf,customerPath(scope,id)+'/changes'):'';
    const paymentEnabled = Boolean(checkoutStripe?.config ?? stripeConfig(env));
    const response = customerRecord(scope,id,access,csrf,paymentEnabled,await balanceSummary(db,id),changes);
    return scope === 'payment-only' && paymentEnabled ? stripeCheckoutResponse(response) : response;
  } catch { return denied(); }
}
