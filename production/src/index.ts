import { previewConfig, PreviewUnavailableError } from './config.ts';
import type { RuntimeEnv } from './env.ts';
import { json, secureResponse } from './http.ts';
import { guideUnavailable, publicRedirect, renderPublicPage } from './public-pages.ts';
import { bookingRoute, isBookingFormPath } from './booking-http.ts';
import { recommendationRoute, isRecommendationFormPath } from './recommendation-http.ts';

async function route(request: Request, env: RuntimeEnv): Promise<Response> {
  const config = previewConfig(env);
  const path = new URL(request.url).pathname;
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
    const redirect = publicRedirect(path);
    if (redirect) return new Response(null, { status: 308, headers: { Location: redirect } });
    const page = path === '/guide' || path === '/guide/login' ? guideUnavailable() : renderPublicPage(path, env.APP_ENV === 'preview' && new URL(request.url).searchParams.get('demo') === '1');
    if (page) return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return asset;
  }
  return json({ error: 'not_found', message: 'This preview route is unavailable. Check /api/health or call Tyson at (903) 286-3878.' }, 404);
}

export default {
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
    return secureResponse(response, request, { nativeForm: (isBookingFormPath(new URL(request.url).pathname) || isRecommendationFormPath(new URL(request.url).pathname))
      && response.headers.get('Content-Type')?.startsWith('text/html') === true });
  },
};
