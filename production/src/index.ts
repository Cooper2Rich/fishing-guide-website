import { scheduledBudget, ScheduledBudgetExhausted, scheduledPlan } from './scheduled-budget.ts';
import { dailyBackup, recoveryPaused } from './backups.ts';
import { previewConfig, PreviewUnavailableError } from './config.ts';
import type { RuntimeEnv } from './env.ts';
import { json, secureResponse } from './http.ts';
import { publicRedirect, renderPublicPage, publicPricePaths, publicPaths } from './public-pages.ts';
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
import { testimonialRoute } from './testimonial-http.ts';
import { testimonials } from './testimonials.ts';
import { testimonialGallery } from './testimonial-view.ts';
import { merchandiseRoute } from './merchandise-http.ts';
import { searchDiscovery } from './search-discovery.ts';
import { sitePhotoRoute } from './site-photo-http.ts';
import { applySitePhotos, savedPhotos } from './site-photos.ts';

async function route(request: Request, env: RuntimeEnv): Promise<Response> {
  const config = previewConfig(env);
  const path = new URL(request.url).pathname;
  const discovery = searchDiscovery(request, env.APP_ENV);
  if (discovery) return discovery;
  if(env.DB && !['/guide/login','/guide/logout','/guide/auth/google','/guide/backups','/api/health'].includes(path) && (request.method!=='GET' && request.method!=='HEAD' || path==='/guide' || path.startsWith('/guide/') || path.startsWith('/private/') || ['/request-received','/recommendation-received'].includes(path)) && await recoveryPaused(atomicDatabaseForD1(env.DB))) return json({error:'isolated_recovery',message:'Recovery is isolated. Booking and payment actions are paused. Call Tyson at (903) 286-3878.'},503);
  if (path === '/api/webhooks/resend') {
    return request.method === 'POST' ? json({ error: 'unavailable' }, 503)
      : json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
  }
  if (path === '/api/stripe/webhook') {
    return request.method === 'POST' ? json({ error: 'unavailable', message: 'Online payment is unavailable. Call Tyson at (903) 286-3878.' }, 503)
      : json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
  }
  // Legacy public links carry no record data and retain their safe destinations.
  const legacy = ['GET', 'HEAD'].includes(request.method) ? publicRedirect(path) : undefined;
  if (legacy) return new Response(null, { status: 308, headers: { Location: legacy } });
  const sitePhoto = await sitePhotoRoute(request, env);
  if (sitePhoto) return sitePhoto;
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
    if (path === '/testimonials' && env.DB && env.TESTIMONIALS_ENABLED !== 'false') {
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
  return json({ error: 'not_found', message: 'This route is unavailable. Check /api/health or call Tyson at (903) 286-3878.' }, 404);
}

export default {
  async scheduled(_controller: ScheduledController, env: RuntimeEnv): Promise<void> {
    if(!env.DB)return;
    const {db}=scheduledBudget(atomicDatabaseForD1(env.DB));
    try {
      // One indexed preflight selects the work before any provider call. No
      // empty maintenance phases consume the selected phase's statement envelope.
      if ((await scheduledPlan(db))?.phase === 0 && env.MEDIA) await dailyBackup(db,env.MEDIA,Date.now());
    } catch(error) {
      if(error instanceof ScheduledBudgetExhausted)return;
      // Durable states retain failures and unknown outcomes. Never log private data.
      return;
    }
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
    const publicPath = new URL(request.url).pathname;
    if (env.DB && publicPaths.includes(publicPath) && response.headers.get('Content-Type')?.startsWith('text/html')) {
      // Apply to every public HTML response, including booking forms and dynamic
      // testimonials/merchandise, without changing their dedicated image editors.
      try {
        const rows = await savedPhotos(atomicDatabaseForD1(env.DB), env.APP_ENV ?? '');
        const html = await response.clone().text();
        response = new Response(applySitePhotos(html,publicPath,rows),{status:response.status,headers:response.headers});
      } catch { /* Bundled originals remain readable during a storage outage. */ }
    }
    const secured = secureResponse(response, request, { googleSignIn: new URL(request.url).pathname === '/guide/login' && response.status === 200,
      nativeForm: (isBookingFormPath(new URL(request.url).pathname) || isRecommendationFormPath(new URL(request.url).pathname) || new URL(request.url).pathname.startsWith('/guide/photos/'))
      && response.headers.get('Content-Type')?.startsWith('text/html') === true });
    const path = new URL(request.url).pathname;
    if (env.APP_ENV === 'live' && publicPaths.includes(path) && !isBookingFormPath(path) && !isRecommendationFormPath(path) && ['GET', 'HEAD'].includes(request.method) && secured.status === 200 && secured.headers.get('Content-Type')?.startsWith('text/html')) secured.headers.set('X-Robots-Tag', 'index, follow');
    if (env.APP_ENV === 'live' && ['/robots.txt', '/sitemap.xml'].includes(path) && ['GET', 'HEAD'].includes(request.method) && secured.status === 200) secured.headers.delete('X-Robots-Tag');
    return secured;
  },
};
