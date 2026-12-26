import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JWTPayload } from 'jose';
import { fixture } from './sqlite-fixture.ts';
import { createGoogleVerifier } from '../src/google-identity.ts';
import type { RuntimeEnv } from '../src/env.ts';
import { CSRF_COOKIE, LOGIN_COOKIE, STAFF_COOKIE, loginChallenge, signIn } from '../src/staff-auth.ts';

export const STAFF_NOW = Date.UTC(2026, 9, 19, 12);
export const staffEnv: RuntimeEnv = { APP_ENV: 'preview', PROVIDER_MODE: 'disabled',
  GOOGLE_AUTH_ENABLED: 'true',
  GOOGLE_CLIENT_ID: 'offline-fixture.apps.googleusercontent.com', GOOGLE_TYSON_SUBJECT: 'synthetic-tyson', GOOGLE_COOPER_SUBJECT: 'synthetic-cooper',
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
let keyPair: ReturnType<typeof generateKeyPair> | undefined;

export async function staffFixture(now = STAFF_NOW) {
  const f = fixture();
  await f.repositories.records('administrators').insert({ id: 'owner-fixture', google_subject: staffEnv.GOOGLE_TYSON_SUBJECT!, role: 'tyson', enabled: 1, created_at: now, version: 1 });
  await f.repositories.records('administrators').insert({ id: 'admin-fixture', google_subject: staffEnv.GOOGLE_COOPER_SUBJECT!, role: 'cooper', enabled: 1, created_at: now, version: 1 });
  const pair = await (keyPair ??= generateKeyPair('RS256', { extractable: true }));
  const jwk = { ...await exportJWK(pair.publicKey), kid: 'fixture-key', alg: 'RS256', use: 'sig' };
  let calls = 0;
  const verify = createGoogleVerifier(async (input, options) => {
    if (String(input) !== 'https://www.googleapis.com/oauth2/v3/certs' || options?.redirect !== 'manual') throw new Error('Unexpected provider request.');
    calls++;
    return Response.json({ keys: [jwk] }, { headers: { 'Cache-Control': 'max-age=3600' } });
  }, () => now);
  const issue = (nonce: string, overrides: JWTPayload = {}, key = pair.privateKey) => new SignJWT({ nonce, ...overrides })
    .setProtectedHeader({ alg: 'RS256', kid: 'fixture-key' }).setSubject(typeof overrides.sub === 'string' ? overrides.sub : staffEnv.GOOGLE_TYSON_SUBJECT!)
    .setIssuer(typeof overrides.iss === 'string' ? overrides.iss : 'https://accounts.google.com')
    .setAudience(overrides.aud ?? staffEnv.GOOGLE_CLIENT_ID!).setIssuedAt(typeof overrides.iat === 'number' ? overrides.iat : Math.floor(now / 1000))
    .setExpirationTime(typeof overrides.exp === 'number' ? overrides.exp : Math.floor(now / 1000) + 3600).sign(key);
  const deps = { db: f.port, now, verify };
  const login = async (subject = staffEnv.GOOGLE_TYSON_SUBJECT!) => {
    const challenge = await loginChallenge(staffRequest('/guide/login'), f.port, now);
    const credential = await issue(challenge.nonce, { sub: subject });
    const request = staffRequest('/guide/auth/google', `${LOGIN_COOKIE}=${challenge.cookie}`, 'POST');
    const signed = await signIn(request, staffEnv, { ...challenge, credential }, deps);
    return { ...signed, cookie: `${STAFF_COOKIE}=${signed.token}; ${CSRF_COOKIE}=${signed.csrf}`, challenge, credential };
  };
  return { ...f, deps, issue, login, jwk, pair, calls: () => calls };
}
export function staffRequest(path = '/guide', cookie = '', method = 'GET', headers: Record<string, string> = {}) {
  return new Request(`https://preview.invalid${path}`, { method,
    headers: { Cookie: cookie, ...(method === 'POST' ? { Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers } });
}
