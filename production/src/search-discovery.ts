import { publishedTrips, tripPath } from './domain/trip-offerings.ts';
import type { TripCatalog } from './domain/trip-offerings.ts';

export const PUBLIC_ORIGIN = 'https://tysonrichoutdoors.com';
export const sitemapPaths = ['/', '/lakes', '/lakes/lake-athens', '/lakes/cedar-creek', '/lakes/purtis-creek', '/about', '/about/bass-fishing', '/about/seasonal-trips', '/book-a-trip', '/faq', '/booking-terms', '/privacy'] as const;

export function canonicalLink(path: string): string {
  return (sitemapPaths as readonly string[]).includes(path) || /^\/book-a-trip\/trips\/[a-z0-9-]{1,40}$/.test(path)
    ? '<link rel="canonical" href="' + PUBLIC_ORIGIN + path + '">' : '';
}

export function searchDiscovery(request: Request, environment: string | undefined, catalog?: TripCatalog | null): Response | null {
  const path = new URL(request.url).pathname;
  if (environment !== 'live' || !['/robots.txt', '/sitemap.xml'].includes(path)) return null;
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const sitemap = path === '/sitemap.xml';
  const trips = publishedTrips(catalog);
  const pages = catalog === undefined ? sitemapPaths : sitemapPaths.filter(page =>
    page !== '/about/bass-fishing' || trips.some(trip => trip.id === 'bass'));
  const body = sitemap
    ? '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + [...pages,...trips.map(trip => tripPath(trip.id))].map(page => '<url><loc>' + PUBLIC_ORIGIN + page + '</loc></url>').join('\n') + '\n</urlset>\n'
    : 'User-agent: *\nAllow: /\nDisallow: /guide\nDisallow: /private\nDisallow: /api/\nDisallow: /media/\nDisallow: /request-received\nDisallow: /recommendation-received\nSitemap: ' + PUBLIC_ORIGIN + '/sitemap.xml\n';
  return new Response(request.method === 'HEAD' ? null : body, { headers: { 'Content-Type': sitemap ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8' } });
}
