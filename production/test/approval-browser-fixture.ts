/** Disposable offline browser harness. Not imported by the production bundle.
 * Native form credentials are RSA-signed and use the real nonce/key verifier.
 * No network calls, real identities, persistent storage or production flags. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { workspaceRoute } from '../src/workspace-http.ts';
import { seedApproval, syntheticApprovalStripe, APPROVAL_SECRET as CUSTOMER_SECRET } from './approval-fixture.ts';
import { customerRoute } from '../src/customer-http.ts';
import { FULL_AGE } from '../src/customer-access.ts';
import { staffRoute } from '../src/staff-http.ts';
import { secureResponse } from '../src/http.ts';
import { IDLE_AGE, requireRecent, requireTyson, StaffAuthError } from '../src/staff-auth.ts';
import { staffEnv, staffFixture } from './staff-fixture.ts';
import { renderPublicPage } from '../src/public-pages.ts';
import { bookingRoute, isBookingFormPath } from '../src/booking-http.ts';
import { currentReadiness } from '../src/readiness.ts';
import { currentPrices } from '../src/prices.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';

const f = await staffFixture(Date.now()); let clock = Math.floor(Date.now()/60000)*60000; let missing = false; let noScript = false;
await seedApproval(f.port, ['REQUEST-A','REQUEST-B'], clock);
const synthetic=syntheticApprovalStripe(()=>clock);
f.db.exec(localBudgetSql(clock, 0));
let proof: unknown = null;
const controls = () => `<h1>Offline authentication fixture</h1><p>Synthetic accounts and local public keys only. No provider calls.</p>
  <p>Fixture clock: ${new Date(clock).toISOString()}</p><p><a href="/guide/requests/REQUEST-A/approve">Approval draft A</a> · <a href="/guide/requests/REQUEST-B/approve">Approval draft B</a></p>
  <p><a href="/guide/login">Sign-in page</a> · <a href="/guide">Workspace</a> · <a href="/__fixture/expire">Expire idle session</a> · <a href="/__fixture/missing">Missing configuration</a> · <a href="/__fixture/ready">Restore configuration</a></p>
  <pre>${JSON.stringify({ sessions: f.db.prepare('SELECT count(*) n FROM sessions').get(), audit: f.db.prepare('SELECT actor_id, action FROM audit_entries').all(), keyFetches: f.calls(), proof }, null, 2)}</pre>`;
const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url ?? '/', 'http://localhost:8788');
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of incoming) { size += chunk.length; if (size > 65536) throw new Error('Body bound.'); chunks.push(chunk); }
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) if (typeof value === 'string') headers.set(key, value);
    if (!url.pathname.startsWith('/guide')) headers.set('CF-Connecting-IP', '192.0.2.30');
    const request = new Request(url, { method: incoming.method ?? 'GET', headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    let response: Response;
    if (url.pathname.startsWith('/__fixture/')) {
      if (url.pathname === '/__fixture/expire') clock += IDLE_AGE;
      if (url.pathname === '/__fixture/missing') missing = true;
      if (url.pathname === '/__fixture/ready') { missing = false; noScript = false; clock = Date.now(); }
      if (url.pathname === '/__fixture/no-script') noScript = true;
      if (url.pathname === '/__fixture/customer-expire-full') clock += FULL_AGE;
      if (url.pathname === '/__fixture/customer-expire-payment') clock += 3 * FULL_AGE;
      response = new Response(controls(), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    } else if (url.pathname.startsWith('/assets/') && /^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname)) {
      const type = url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.woff2') ? 'font/woff2' : url.pathname.endsWith('.js') ? 'text/javascript' : 'image/jpeg';
      response = new Response(readFileSync(new NodeURL('../public' + url.pathname, import.meta.url)), { headers: { 'Content-Type': type } });
    } else {
      const env = { ...(missing ? { ...staffEnv, GOOGLE_CLIENT_ID: '' } : staffEnv), INTAKE_SECRET: 'c'.repeat(64), CUSTOMER_ACCESS_SECRET: CUSTOMER_SECRET }; const deps = { ...f.deps, now: clock };
      if (incoming.method === 'POST') proof = { origin: headers.get('Origin'), site: headers.get('Sec-Fetch-Site'), referrer: headers.get('Referer'), path: url.pathname };
      if (url.pathname === '/fixture-tyson' || url.pathname === '/fixture-recent') {
        try {
          const actor = url.pathname === '/fixture-tyson' ? await requireTyson(request, env, '', deps) : await requireRecent(request, env, '', deps);
          response = new Response(`Guard accepted ${actor.role}`, { headers: { 'Content-Type': 'text/plain' } });
        } catch (error) { response = new Response('Guard denied', { status: error instanceof StaffAuthError ? error.status : 503 }); }
      } else response = await customerRoute(request, env, f.port, clock) ?? await workspaceRoute(request, env, deps, synthetic.stripe) ?? await staffRoute(request, env, deps)
        ?? await bookingRoute(request, env, f.port, clock)
        ?? new Response(renderPublicPage(url.pathname, false, await currentPrices(f.port), await currentReadiness(f.port), clock) ?? 'Fixture not found', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      if (url.pathname === '/guide/login' && response.status === 200) {
        let body = await response.text();
        const nonce = /data-nonce="([a-f0-9]+)"/.exec(body)![1]!; const csrf = /data-csrf="([a-f0-9]+)"/.exec(body)![1]!;
        const issued = { iat: Math.floor(clock / 1000), exp: Math.floor(clock / 1000) + 3600 };
        const credential = await f.issue(nonce, issued);
        const cooper = await f.issue(nonce, { ...issued, sub: staffEnv.GOOGLE_COOPER_SUBJECT! });
        const form = (label: string, token: string) => `<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${token}"><button class="button button-primary">${label}</button></form>`;
        body = body.replace('<script src="/assets/staff-auth.js" defer></script>', '').replace('Loading Google sign-in…', 'Offline RSA fixture: use a synthetic identity below.')
          .replace('</section>', `${form('Sign in as Tyson (offline RSA)', credential)}${form('Sign in as Cooper (offline RSA)', cooper)}<p><a href="/__fixture/status">Fixture controls</a></p></section>`);
        response = new Response(body, { status: response.status, headers: response.headers });
      }
      response = secureResponse(response, request, { nativeForm: isBookingFormPath(url.pathname) });
      // Test-only browser verification: CSP actually blocks every script while
      // preserving native forms and server-rendered substantive content.
      if (noScript) response.headers.set('Content-Security-Policy', response.headers.get('Content-Security-Policy')!.replace("script-src 'self'", "script-src 'none'"));
    }
    const outputHeaders = Object.fromEntries(response.headers);
    outgoing.writeHead(response.status, { ...outputHeaders, 'set-cookie': response.headers.getSetCookie() });
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch { outgoing.writeHead(500); outgoing.end('Offline fixture unavailable.'); }
});
server.listen(8788, '127.0.0.1', () => console.log('Offline cryptographic staff fixture http://localhost:8788/guide/login'));
