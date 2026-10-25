import type { RuntimeEnv } from './env.ts';
import { boundedFields } from './intake-http.ts';
import { layout } from './public-pages.ts';
import { CSRF_COOKIE, LOGIN_COOKIE, STAFF_COOKIE, StaffAuthError, loginChallenge, readStaffCookie, requireAdmin, signIn, signOutBrowser,
  staffCookie, staffOrigin, staffSetup } from './staff-auth.ts';
import type { AuthDependencies } from './staff-auth.ts';

const html = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const page = (title: string, body: string, status = 200) => html(layout('/guide', title,
  `<section class="page-heading container"><p class="eyebrow">PRIVATE WORKSPACE</p><h1>${title}</h1>${body}</section>`), status);
const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location } });
function clearCookies(response: Response): Response {
  for (const name of [STAFF_COOKIE, CSRF_COOKIE, LOGIN_COOKIE]) response.headers.append('Set-Cookie', staffCookie(name, '', 0));
  return response;
}

export async function staffRoute(request: Request, env: RuntimeEnv, deps: AuthDependencies = {}): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (!['/guide', '/guide/login', '/guide/auth/google', '/guide/logout'].includes(path)) return null;
  const post = ['/guide/auth/google', '/guide/logout'].includes(path);
  if (post ? request.method !== 'POST' : !['GET', 'HEAD'].includes(request.method)) {
    const response = page('Method unavailable.', '<p>Return to the workspace sign-in page.</p>', 405);
    response.headers.set('Allow', post ? 'POST' : 'GET, HEAD'); return response;
  }
  let clearOnFailure = false;
  try {
    let fields: Record<string, string> = {};
    if (post) { try { fields = await boundedFields(request); } catch { throw new StaffAuthError(400); } }
    if (path === '/guide/logout') {
      clearOnFailure = staffOrigin(request) && !!readStaffCookie(request, STAFF_COOKIE)
        && !!readStaffCookie(request, CSRF_COOKIE) && fields.csrf === readStaffCookie(request, CSRF_COOKIE);
      await signOutBrowser(request, env, fields.csrf ?? '', deps);
      return clearCookies(redirect('/guide/login?signed-out=1'));
    }
    const setup = await staffSetup(env, deps);
    if (path === '/guide/login') {
      const { cookie, nonce, csrf } = await loginChallenge(request, setup.db, deps.now ?? Date.now());
      // Independent of authentication challenges: GIS copies its loader nonce onto injected styles.
      const styleNonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
      const notice = url.searchParams.has('expired') ? 'Your staff session expired. Sign in again to continue.'
        : url.searchParams.has('signed-out') ? 'You are signed out. This browser’s staff session has been revoked.'
          : url.searchParams.has('recent') ? 'Please sign in again before continuing with a sensitive action.' : 'Use your approved Google account to continue.';
      const response = page('Administrator sign-in.', `<p>${notice}</p><div id="staff-sign-in" data-style-nonce="${styleNonce}" data-client="${setup.client}" data-nonce="${nonce}" data-csrf="${csrf}"></div>
        <p id="staff-auth-status" role="status">Loading Google sign-in…</p><noscript><p>Google sign-in needs JavaScript. Public trip information and the phone number remain available.</p></noscript>
        <p>Only Tyson and Cooper’s approved accounts can open this workspace.</p><p><a href="/">Return home</a></p><script src="/assets/staff-auth.js" defer></script>`);
      response.headers.set('X-Internal-Google-Style-Nonce', styleNonce);
      response.headers.append('Set-Cookie', staffCookie(LOGIN_COOKIE, cookie, 600)); return response;
    }
    if (path === '/guide/auth/google') {
      const signed = await signIn(request, env, fields, deps); const response = redirect('/guide');
      response.headers.append('Set-Cookie', staffCookie(STAFF_COOKIE, signed.token, 28800));
      response.headers.append('Set-Cookie', staffCookie(CSRF_COOKIE, signed.csrf, 28800));
      response.headers.append('Set-Cookie', staffCookie(LOGIN_COOKIE, '', 0)); return response;
    }
    const actor = await requireAdmin(request, env, fields.csrf, deps);
    return page('Guide workspace.', `<p>Signed in as ${actor.role === 'tyson' ? 'Tyson' : 'Cooper'}.</p>
      <p>Your administrator session is active. Workspace tools are being prepared.</p><p>Sessions expire after 30 minutes of inactivity and at most eight hours. Sensitive actions require a sign-in within ten minutes.</p>
      <form method="post" action="/guide/logout"><input type="hidden" name="csrf" value="${actor.csrf}"><button class="button button-primary" type="submit">Sign out</button></form>
      <p><a href="/guide/login?recent=1">Sign in again</a> · <a href="/">Return home</a></p>`);
  } catch (error) {
    if (error instanceof StaffAuthError && error.status === 401 && path === '/guide') return clearCookies(redirect('/guide/login?expired=1'));
    if (error instanceof StaffAuthError && error.status !== 503) return page('Sign-in could not be verified.',
      '<p>No access was granted. Reload sign-in and use your approved Google account.</p><p><a href="/guide/login">Return to sign-in</a></p>', error.status);
    const cookieCsrf = readStaffCookie(request, CSRF_COOKIE);
    const logout = !clearOnFailure && cookieCsrf && readStaffCookie(request, STAFF_COOKIE)
      ? `<form method="post" action="/guide/logout"><input type="hidden" name="csrf" value="${cookieCsrf}"><button class="button button-primary" type="submit">Sign out of this browser</button></form>` : '';
    const unavailable = page('Sign-in unavailable.', (clearOnFailure
      ? '<p>This browser’s staff cookies have been cleared. Server revocation could not be confirmed; the session will expire automatically. Please try sign-in later.</p><p><a href="/">Return home</a></p>'
      : '<p>The protected workspace requires the approved administrator identities and sign-in configuration before it can open.</p><p><a href="/">Return home</a></p>') + logout, 503);
    return clearOnFailure ? clearCookies(unavailable) : unavailable;
  }
}
