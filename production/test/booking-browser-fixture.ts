/** Explicit offline browser fault harness; never imported by the Worker bundle.
 * Uses only disposable synthetic data, no persisted preview/customer records. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { bookingRoute, isBookingFormPath } from '../src/booking-http.ts';
import { recommendationRoute, isRecommendationFormPath } from '../src/recommendation-http.ts';
import { secureResponse } from '../src/http.ts';
import { renderPublicPage } from '../src/public-pages.ts';
import { bookingFixture } from './booking-fixture.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import type { RuntimeEnv } from '../src/env.ts';

let f = bookingFixture(Date.now());
let revision = 0;
let boundary: unknown = null;
let lastAccepted: { path: string; body: string } | null = null;
const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const controls = () => `<h1>Offline intake fixture controls</h1><p>Synthetic in-memory records only. No provider calls or mail.</p>
  <a href="/__fixture/revise">Append revised rate</a> · <a href="/__fixture/fail">Fail late outbox write</a> ·
  <a href="/__fixture/recover">Recover writes</a> · <a href="/__fixture/reset">Reset disposable fixture</a>
  <pre>${JSON.stringify({ inquiries: f.count('inquiries'), quotes: f.count('quotes'), outbox: f.count('outbox'),
    receipts: f.count('submission_receipts'), holds: f.count('calendar_allocations'),
    totals: f.db.prepare('SELECT total_cents FROM quotes').all(),
    recipients: f.db.prepare('SELECT recipient_key FROM outbox').all(), boundary }, null, 2)}</pre>
  ${lastAccepted ? `<form method="post" action="${lastAccepted.path}">${[...new URLSearchParams(lastAccepted.body)]
    .map(([key, value]) => `<input type="hidden" name="${escaped(key)}" value="${escaped(value)}">`).join('')}
    <button>Replay last accepted request</button></form>` : ''}`;
const env: RuntimeEnv = { APP_ENV: 'preview', PROVIDER_MODE: 'disabled', INTAKE_SECRET: 'e'.repeat(64),
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url ?? '/', 'http://localhost:8788');
    let response: Response;
    if (url.pathname.startsWith('/__fixture/')) {
      if (url.pathname === '/__fixture/revise') f.revise(`fixture-rate-${++revision}`, Date.now());
      if (url.pathname === '/__fixture/fail') f.db.exec("CREATE TRIGGER IF NOT EXISTS fixture_fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fixture write fault'); END");
      if (url.pathname === '/__fixture/recover') f.db.exec('DROP TRIGGER IF EXISTS fixture_fail');
      if (url.pathname === '/__fixture/reset') { f.close(); f = bookingFixture(Date.now()); }
      response = new Response(controls(), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'same-origin' } });
    } else if (url.pathname.startsWith('/assets/') && /^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname)) {
      const type = url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.woff2') ? 'font/woff2' : url.pathname.endsWith('.png') ? 'image/png' : 'image/jpeg';
      response = new Response(readFileSync(new NodeURL('../public' + url.pathname, import.meta.url)), { headers: { 'Content-Type': type } });
    } else {
      f.db.exec(localBudgetSql(Date.now(), 0));
      const chunks: Buffer[] = []; let bytes = 0;
      for await (const chunk of incoming) { bytes += chunk.length; if (bytes > 70000) throw new Error('Fixture body bound.'); chunks.push(chunk); }
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) if (typeof value === 'string') headers.set(key, value);
      headers.set('CF-Connecting-IP', '192.0.2.55');
      if (incoming.method === 'POST') boundary = { originMatches: headers.get('Origin') === url.origin, origin: headers.get('Origin'), expectedOrigin: url.origin,
        cookiePresent: /tro_intake=[a-f0-9]{64}/.test(headers.get('Cookie') ?? ''), crossSite: headers.get('Sec-Fetch-Site') === 'cross-site' };
      const request = new Request(url, { method: incoming.method ?? 'GET', headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
      response = secureResponse(await recommendationRoute(request, env, f.port) ?? await bookingRoute(request, env, f.port) ?? new Response(renderPublicPage(url.pathname) ?? 'Not found', { headers: { 'Content-Type': 'text/html' } }), request,
        { nativeForm: isBookingFormPath(url.pathname) || isRecommendationFormPath(url.pathname) });
      if (response.status === 303) lastAccepted = { path: url.pathname, body: Buffer.concat(chunks).toString('utf8') };
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch { outgoing.writeHead(500); outgoing.end('Offline fixture unavailable.'); }
});
server.listen(8788, '127.0.0.1', () => console.log('Offline synthetic browser fixture: http://localhost:8788/book-a-trip/half-day · controls /__fixture/status'));
