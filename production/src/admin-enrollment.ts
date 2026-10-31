/** One-time, expiring identity verification deployment. No administrator writes,
 * sessions, customer routes, mail, payments or scheduled jobs exist here.
 * The owner separately provisions exact verified subjects using the CLI. */
import { decodeJwt } from 'jose';
import { verifyGoogleIdentity } from './google-identity.ts';
import { boundedFields } from './intake-http.ts';
import { hashToken, randomToken } from './staff-auth.ts';
import { secureResponse } from './http.ts';
import { preparationPage } from './admin-preview.ts';

export interface EnrollmentEnv {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  GOOGLE_CLIENT_ID: string;
  SETUP_TYSON_EMAIL: string;
  SETUP_COOPER_EMAIL: string;
  SETUP_EXPIRES_AT: string;
}
const COOKIE = '__Host-admin-setup';
const html = (body: string, status = 200) => new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Administrator setup | Tyson Rich Outdoors</title><link rel="stylesheet" href="/assets/site.css"><main class="container"><h1>Administrator identity verification</h1>' + body + '</main></html>', { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const redirect = (path: string) => new Response(null, { status: 303, headers: { Location: path } });
function denied(code: string, status: number) {
  const response = html('<p>Verification could not be completed. Reload setup and try again.</p><p>Reference: ' + code + '</p>',status);
  response.headers.set('X-Setup-Result',code); return response;
}
function browserCookie(request: Request) {
  const cookies = (request.headers.get('Cookie') ?? '').split(';').map(v => v.trim()).filter(v => v.startsWith(COOKIE + '='));
  const cookie = cookies.length === 1 ? cookies[0]!.slice(COOKIE.length + 1) : '';
  return /^[a-f0-9]{64}$/.test(cookie) ? cookie : '';
}
export function approvedIdentity(email: unknown, verified: unknown, subject: string, env: EnrollmentEnv) {
  if (verified !== true || typeof email !== 'string' || !email.endsWith('@gmail.com') || !/^[A-Za-z0-9_-]{1,255}$/.test(subject)) return null;
  if (env.SETUP_TYSON_EMAIL === env.SETUP_COOPER_EMAIL) return null;
  if (email === env.SETUP_TYSON_EMAIL) return 'tyson';
  if (email === env.SETUP_COOPER_EMAIL) return 'cooper';
  return null;
}
export async function enrollmentRoute(request: Request, env: EnrollmentEnv, verify = verifyGoogleIdentity): Promise<Response> {
  const url = new URL(request.url); const now = Date.now();
  if (url.protocol !== 'https:' || url.hostname !== 'tysonrichoutdoors.com') return html('<p>Use the approved website address.</p>', 400);
  if (url.pathname.startsWith('/assets/') && ['GET', 'HEAD'].includes(request.method)) return env.ASSETS.fetch(request);
  if (!Number.isSafeInteger(Number(env.SETUP_EXPIRES_AT)) || Number(env.SETUP_EXPIRES_AT) <= now) return html('<p>This setup window is closed. Contact the website administrator.</p>', 503);
  if (url.pathname === '/guide/login' && ['GET','HEAD'].includes(request.method)) return redirect('/guide/setup');
  if (url.pathname === '/guide' && ['GET','HEAD'].includes(request.method)) {
    const cookie = browserCookie(request);
    const verified = cookie && await env.DB.prepare('SELECT verified_role FROM administrator_setup_challenges WHERE cookie_hash=? AND consumed_at IS NOT NULL AND expires_at>?').bind(await hashToken(cookie),now).first<{ verified_role: string }>();
    if (!verified) return redirect('/guide/setup');
    return html('<p>Your Google account has been verified for ' + (verified.verified_role === 'tyson' ? 'Tyson' : 'Cooper') + '.</p><p>This records an identity proof; the website administrator will finish activating the two approved accounts.</p><p><a href="/guide/setup">Verify the other administrator account</a></p>');
  }
  if (url.pathname === '/guide/setup' && ['GET','HEAD'].includes(request.method)) {
    if (!/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID)) return html('<p>Setup is unavailable.</p>',503);
    if (request.method === 'HEAD') return html('');
    const previousCookie = browserCookie(request);
    const previous = previousCookie && await env.DB.prepare('SELECT verified_role FROM administrator_setup_challenges WHERE cookie_hash=? AND consumed_at IS NOT NULL AND expires_at>?').bind(await hashToken(previousCookie),now).first<{verified_role:string}>();
    // Only a browser that already verified an approved identity receives a hint
    // for its second account. Approved email addresses are never public HTML.
    const hint = previous ? previous.verified_role === 'tyson' ? env.SETUP_COOPER_EMAIL : env.SETUP_TYSON_EMAIL : '';
    const safeHint = /^[A-Za-z0-9.+_-]+@gmail\.com$/.test(hint) ? hint : '';
    await env.DB.prepare('DELETE FROM administrator_setup_challenges WHERE cookie_hash IN (SELECT cookie_hash FROM administrator_setup_challenges WHERE expires_at<=? ORDER BY expires_at LIMIT 100)').bind(now).run();
    const cookie = randomToken(); const nonce = randomToken(); const csrf = randomToken();
    const inserted = await env.DB.prepare('INSERT INTO administrator_setup_challenges(cookie_hash,nonce,csrf_hash,expires_at) SELECT ?,?,?,? WHERE (SELECT count(*) FROM administrator_setup_challenges)<100').bind(await hashToken(cookie),nonce,await hashToken(csrf),now+600000).run();
    if (inserted.meta.changes !== 1) return html('<p>Setup is temporarily busy. Please try again later.</p>',429);
    const response = html('<p>Sign in with one of the two approved Google accounts. Only Tyson and Cooper can be verified. This does not enable customer bookings or payments.</p><div id="staff-sign-in" data-client="' + env.GOOGLE_CLIENT_ID + '" data-login-hint="' + safeHint + '" data-nonce="' + nonce + '" data-csrf="' + csrf + '"></div><p id="staff-auth-status" role="status">Loading Google sign-in…</p><script src="/assets/admin-setup.js" defer></script>');
    response.headers.append('Set-Cookie', COOKIE + '=' + cookie + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=600');
    return response;
  }
  if (url.pathname === '/guide/auth/google' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') return denied('origin-invalid',403);
    const cookie = browserCookie(request); if (!cookie) return denied('browser-cookie-missing',403);
    const fields = await boundedFields(request);
    if (Object.keys(fields).some(k => !['credential','nonce','csrf'].includes(k)) || !/^[a-f0-9]{64}$/.test(fields.nonce ?? '') || !/^[a-f0-9]{64}$/.test(fields.csrf ?? '') || !fields.credential || fields.credential.length > 16384) return html('<p>Invalid verification.</p>',400);
    const cookieHash = await hashToken(cookie); const csrfHash = await hashToken(fields.csrf!);
    const challenge = await env.DB.prepare('SELECT nonce FROM administrator_setup_challenges WHERE cookie_hash=? AND csrf_hash=? AND nonce=? AND consumed_at IS NULL AND expires_at>?').bind(cookieHash,csrfHash,fields.nonce,now).first();
    if (!challenge) return denied('browser-challenge-invalid',403);
    let subject: string;
    try { subject = await verify(fields.credential,env.GOOGLE_CLIENT_ID,fields.nonce!,now); }
    catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
      const message = error instanceof Error ? error.message : '';
      const name = error && typeof error === 'object' && 'name' in error && typeof error.name === 'string' && /^[A-Za-z]{1,40}$/.test(error.name) ? error.name.toLowerCase() : 'unavailable';
      const known: Record<string,string> = {'Identity keys temporarily unavailable.':'google-key-cooldown','Identity keys unavailable.':'google-key-transport','Identity key response too large.':'google-key-size','Invalid identity keys.':'google-key-format','Invalid identity claims.':'google-identity-claims','Invalid identity token.':'google-token-size'};
      const reference = typeof code === 'string' && /^ERR_[A-Z_]{1,80}$/.test(code) ? code.toLowerCase() : known[message] ?? 'google-verification-' + name;
      return denied(reference,401);
    }
    // Payload fields are consumed only AFTER signature, issuer, audience, age and nonce verification.
    const claims = decodeJwt(fields.credential); const role = approvedIdentity(claims.email,claims.email_verified,subject,env);
    if (!role) return denied('unapproved-account',403);
    const verifiedAt = Date.now();
    if (Number(env.SETUP_EXPIRES_AT) <= verifiedAt) return html('<p>This setup window is closed.</p>',503);
    const results = await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO administrator_identity_proofs(role,google_subject,verified_email,verified_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM administrator_setup_challenges WHERE cookie_hash=? AND csrf_hash=? AND nonce=? AND consumed_at IS NULL AND expires_at>?)').bind(role,subject,claims.email,verifiedAt,cookieHash,csrfHash,fields.nonce,verifiedAt),
      env.DB.prepare('UPDATE administrator_setup_challenges SET consumed_at=?,verified_role=? WHERE cookie_hash=? AND consumed_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM administrator_identity_proofs WHERE role=? AND google_subject=? AND verified_email=?)').bind(verifiedAt,role,cookieHash,verifiedAt,role,subject,claims.email),
    ]);
    if (results[1]!.meta.changes !== 1) return html('<p>Identity could not be recorded. Contact the administrator.</p>',409);
    return redirect('/guide');
  }
  return preparationPage();
}
export default {
  async fetch(request: Request, env: EnrollmentEnv) {
    let response: Response;
    try { response = await enrollmentRoute(request,env); }
    catch { response = denied('setup-unavailable',503); }
    return secureResponse(response,request,{googleSignIn:new URL(request.url).pathname === '/guide/setup' && response.status===200});
  },
};
