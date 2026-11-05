import { secureResponse } from './http.ts';
import { publicPaths, renderPublicPage } from './public-pages.ts';
import { INITIAL_PRICES } from './domain/quotes.ts';

/** Only approved public files are packaged or exposed, including photo attribution. */
export const publicReviewAssets = [
  '/assets/site.css', '/assets/brand.css', '/assets/public.css',
  '/assets/geist.woff2', '/assets/geist-license.txt',
  '/assets/tyson-rich-outdoors-logo.png', '/assets/lake-athens.jpg',
  '/assets/purtis-creek.jpg', '/assets/cedar-creek.jpg', '/assets/family-fishing.jpg',
  '/photo-sources.json', '/robots.txt',
] as const;
const assets = new Set<string>(publicReviewAssets);
const pages = new Set(publicPaths);
const redirects: Record<string, string> = {
  '/about/crappie-fishing': '/about/seasonal-trips',
  '/about/white-bass-hybrids-fishing': '/about/seasonal-trips#white-bass-hybrids',
  '/electronics': '/book-a-trip/electronics-setup',
  '/electronics-setup': '/book-a-trip/electronics-setup',
  '/photo-credits': '/#photo-credits',
};
export interface PublicReviewEnv { ASSETS: { fetch(request: Request): Promise<Response> } }

/** Public read-only release: no data, identity, provider or scheduled entry points. */
export default {
  async fetch(request: Request, env: PublicReviewEnv): Promise<Response> {
    let response: Response;
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response = new Response('Method not allowed.', { status: 405, headers: { Allow: 'GET, HEAD' } });
      } else if (assets.has(path)) {
        // Never forward query flags, cookies or request headers to the asset service.
        response = await env.ASSETS.fetch(new Request(`${url.origin}${path}`, { method: request.method }));
      } else if (pages.has(path)) {
        response = new Response(renderPublicPage(path, false, INITIAL_PRICES, undefined, undefined, true), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      } else {
        const destination = redirects[path] ?? (path.endsWith('/') && pages.has(path.slice(0, -1)) ? path.slice(0, -1) : undefined);
        response = destination ? new Response(null, { status: 308, headers: { Location: destination } }) : new Response('Not found.', { status: 404 });
      }
    } catch {
      response = new Response('Public preview is temporarily unavailable. Call Tyson at (903) 286-3878.', { status: 503 });
    }
    const secured = secureResponse(response, request);
    // This entry has no scripts or forms, including on the unavailable merchandise page.
    secured.headers.set('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'none'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    return secured;
  },
};
