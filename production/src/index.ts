import { dailyBackup, recoveryPaused } from './backups.ts';
import { previewConfig, PreviewUnavailableError } from './config.ts';
import type { RuntimeEnv } from './env.ts';
import { json, secureResponse } from './http.ts';
import { publicRedirect, renderPublicPage, publicPricePaths } from './public-pages.ts';
import { workspaceRoute } from './workspace-http.ts';
import { customerRoute } from './customer-http.ts';
import { staffRoute } from './staff-http.ts';
import { bookingRoute, isBookingFormPath } from './booking-http.ts';
import { recommendationRoute, isRecommendationFormPath } from './recommendation-http.ts';
import { currentReadiness, CLOSED_READINESS } from './readiness.ts';
import type { Readiness } from './readiness.ts';
import { currentPrices } from './prices.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import type { PriceVersion } from './domain/quotes.ts';
import { stripeWebhookRoute } from './stripe-webhook.ts';
import { Approvals } from './approval.ts';
import { Stripe, stripeConfig } from './stripe.ts';
import { CheckoutLifecycle } from './checkout-lifecycle.ts';
import { recoverDeposits } from './deposits.ts';
import { recoverRefunds } from './change-money.ts';
import { resendWebhookRoute } from './resend-webhook.ts';
import { Resend, resendConfig } from './resend.ts';
import { MailDelivery } from './mail-delivery.ts';
import { scheduleReminder, releaseMailEnvelope } from './mail-schedule.ts';
import { testimonialRoute } from './testimonial-http.ts';
import { testimonials } from './testimonials.ts';
import { testimonialGallery } from './testimonial-view.ts';
import { merchandiseRoute } from './merchandise-http.ts';

async function route(request: Request, env: RuntimeEnv): Promise<Response> {
  const config = previewConfig(env);
  const path = new URL(request.url).pathname;
  if(env.DB && !['/guide/login','/guide/logout','/guide/auth/google','/guide/backups','/api/health'].includes(path) && (request.method!=='GET' && request.method!=='HEAD' || path==='/guide' || path.startsWith('/guide/') || path.startsWith('/private/') || ['/request-received','/recommendation-received'].includes(path)) && await recoveryPaused(atomicDatabaseForD1(env.DB))) return json({error:'isolated_recovery',message:'Recovery is isolated. Booking and payment actions are paused. Call Tyson at (903) 286-3878.'},503);
  const resendWebhook = await resendWebhookRoute(request, env);
  if (resendWebhook) return resendWebhook;
  const stripeWebhook = await stripeWebhookRoute(request, env);
  if (stripeWebhook) return stripeWebhook;
  // Legacy public links carry no record data and retain their safe destinations.
  const legacy = ['GET', 'HEAD'].includes(request.method) ? publicRedirect(path) : undefined;
  if (legacy) return new Response(null, { status: 308, headers: { Location: legacy } });
  const merchandise=await merchandiseRoute(request,env);
  if(merchandise)return merchandise;
  const customer = await customerRoute(request, env);
  if (customer) return customer;
  const photos = await testimonialRoute(request,env);
  if (photos) return photos;
  const workspace = await workspaceRoute(request, env);
  if (workspace) return workspace;
  const staff = await staffRoute(request, env);
  if (staff) return staff;
  const recommendation = await recommendationRoute(request, env);
  if (recommendation) return recommendation;
  const booking = await bookingRoute(request, env);
  if (booking) return booking;
  if (path === '/api/health') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ error: 'method_not_allowed', message: 'Use GET or HEAD.' }, 405, { Allow: 'GET, HEAD' });
    }
    // Liveness only: do not query storage or expose account IDs or secrets.
    return json({ status: 'ok', ...config });
  }
  if ((request.method === 'GET' || request.method === 'HEAD') && !path.startsWith('/api/')) {
    if (path === '/testimonials' && env.DB) {
      const before = new URL(request.url).searchParams.get('before');
      if (before && !/^\d{1,16}$/.test(before)) return json({ error:'invalid_page' },400);
      try {
        const cursorId = new URL(request.url).searchParams.get('id');
        if (cursorId && !/^[a-f0-9-]{36}$/.test(cursorId)) return json({ error:'invalid_page' },400);
        const rows = await testimonials(atomicDatabaseForD1(env.DB),env.APP_ENV ?? '',true,before ? Number(before) : undefined,cursorId ?? undefined);
        if (rows.length) return new Response(testimonialGallery(rows),{headers:{'Content-Type':'text/html; charset=utf-8'}});
      } catch { /* Readable empty collection and phone fallback remain available. */ }
    }
    let prices: PriceVersion | null = null;
    try { if (env.DB && publicPricePaths.includes(path)) prices = await currentPrices(atomicDatabaseForD1(env.DB)); } catch { /* Static information and phone fallback remain readable. */ }
    let readiness: Readiness = { id: CLOSED_READINESS, entries: [] };
    try { if (env.DB && publicPricePaths.includes(path)) readiness = await currentReadiness(atomicDatabaseForD1(env.DB)); } catch { /* Seasonal fails closed. */ }
    const page = renderPublicPage(path, env.APP_ENV === 'preview' && new URL(request.url).searchParams.get('demo') === '1', prices, readiness);
    if (page) return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return asset;
  }
  return json({ error: 'not_found', message: 'This preview route is unavailable. Check /api/health or call Tyson at (903) 286-3878.' }, 404);
}

export default {
  async scheduled(_controller: ScheduledController, env: RuntimeEnv): Promise<void> {
    if(!env.DB)return;
    const db=atomicDatabaseForD1(env.DB);if(await recoveryPaused(db))return;
    if(env.MEDIA)try{if(await dailyBackup(db,env.MEDIA,Date.now()))return;}catch{/* Keep failed recovery visible without logging private data. */}
    const config=stripeConfig(env);
    if(config){const stripe=new Stripe(config);
    await recoverDeposits(db,Date.now());
    await recoverRefunds(db,new Stripe(stripeConfig(env)),Date.now());
    await new CheckoutLifecycle(db,stripe).recover();
    await new Approvals(db,stripe,env.CUSTOMER_ACCESS_SECRET??'').recover();
    }
    await scheduleReminder(db,Date.now());
    await new MailDelivery(db,new Resend(resendConfig(env)),env.CUSTOMER_ACCESS_SECRET??'').run();
    await releaseMailEnvelope(db);
  },
  async fetch(request: Request, env: RuntimeEnv): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env);
    } catch (error) {
      response = error instanceof PreviewUnavailableError
        ? json({ error: 'unavailable', message: 'This environment is unavailable. Call Tyson at (903) 286-3878.' }, 503)
        : json({ error: 'internal_error', message: 'Something went wrong. Please try again or call Tyson at (903) 286-3878.' }, 500);
      // Never log the request, exception, credentials or private URL contents.
    }
    return secureResponse(response, request, { googleSignIn: new URL(request.url).pathname === '/guide/login' && response.status === 200,
      nativeForm: (isBookingFormPath(new URL(request.url).pathname) || isRecommendationFormPath(new URL(request.url).pathname))
      && response.headers.get('Content-Type')?.startsWith('text/html') === true });
  },
};
