import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createGoogleVerifier } from '../src/google-identity.ts';
import { CSRF_COOKIE, IDLE_AGE, LOGIN_COOKIE, RECENT_AGE, SESSION_AGE, STAFF_COOKIE, StaffAuthError, hashToken,
  loginChallenge, requireAdmin, requireRecent, requireTyson, signIn, signOut, staffCookie, staffSetup } from '../src/staff-auth.ts';
import { staffRoute } from '../src/staff-http.ts';
import { secureResponse } from '../src/http.ts';
import worker from '../src/index.ts';
import { STAFF_NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';

const rejected = (status: number) => (e: unknown) => e instanceof StaffAuthError && e.status === status;
test('Cloudflare signing-key fetch uses supported manual redirects and rejects redirect responses', async () => {
  const verify = createGoogleVerifier(async (_input, options) => {
    if (options?.redirect !== 'manual') throw new TypeError('Invalid redirect value: Cloudflare Workers does not support redirect:error.');
    return new Response(null, { status: 302, headers: { Location: 'https://untrusted.invalid/keys' } });
  });
  await assert.rejects(() => verify('not-a-token', 'fixture.apps.googleusercontent.com', 'nonce'), /Identity keys unavailable/);
});
test('offline RSA verification rejects forgery, issuer, audience, nonce, expired, stale/future issue, unrelated subjects and unsigned tokens', async t => {
  const f = await staffFixture(); t.after(f.close);
  const other = await generateKeyPair('RS256');
  for (const [changes, key, status] of [
    [{}, other.privateKey, 401], [{ iss: 'https://evil.invalid' }, f.pair.privateKey, 401],
    [{ aud: 'other.apps.googleusercontent.com' }, f.pair.privateKey, 401], [{ nonce: 'wrong' }, f.pair.privateKey, 401],
    [{ exp: STAFF_NOW / 1000 }, f.pair.privateKey, 401], [{ iat: STAFF_NOW / 1000 - 601 }, f.pair.privateKey, 401],
    [{ iat: STAFF_NOW / 1000 + 1 }, f.pair.privateKey, 401], [{ sub: 'unrelated', email: 'tyson@example.invalid', hd: 'business.invalid', role: 'tyson' }, f.pair.privateKey, 403],
    [{ azp: 'another-client' }, f.pair.privateKey, 401],
  ] as const) {
    const c = await loginChallenge(staffRequest(), f.port, STAFF_NOW);
    const credential = await f.issue(c.nonce, changes, key);
    await assert.rejects(() => signIn(staffRequest('/guide/auth/google', `${LOGIN_COOKIE}=${c.cookie}`, 'POST'), staffEnv, { ...c, credential }, f.deps), rejected(status));
  }
  const c = await loginChallenge(staffRequest(), f.port, STAFF_NOW);
  const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: staffEnv.GOOGLE_TYSON_SUBJECT })).toString('base64url')}.`;
  await assert.rejects(() => signIn(staffRequest('/guide/auth/google', `${LOGIN_COOKIE}=${c.cookie}`, 'POST'), staffEnv, { ...c, credential: unsigned }, f.deps), rejected(401));
  assert.equal(f.db.prepare('SELECT count(*) n FROM sessions').get()!.n, 0);
  assert.equal(f.calls(), 1);
});

test('single-use browser challenge, durable hashed sessions, direct role matrix, CSRF/origin, revocation and actor audit', async t => {
  const f = await staffFixture(); t.after(f.close);
  const signed = await f.login(); const request = staffRequest('/guide', signed.cookie);
  const actor = await requireAdmin(request, staffEnv, '', f.deps);
  assert.equal(actor.role, 'tyson'); assert.equal((await requireTyson(request, staffEnv, '', f.deps)).id, 'owner-fixture');
  assert.equal((await requireRecent(request, staffEnv, '', f.deps)).id, actor.id);
  const stored = f.db.prepare('SELECT * FROM sessions').get()!;
  assert.equal(stored.token_hash, await hashToken(signed.token)); assert.equal(stored.csrf_hash, await hashToken(signed.csrf));
  assert.equal(stored.expires_at, STAFF_NOW + SESSION_AGE);
  assert.ok(!JSON.stringify(stored).includes(signed.token) && !JSON.stringify(stored).includes(signed.csrf));
  await assert.rejects(() => signIn(staffRequest('/guide/auth/google', `${LOGIN_COOKIE}=${signed.challenge.cookie}`, 'POST'), staffEnv,
    { ...signed.challenge, credential: signed.credential }, f.deps), rejected(403));
  const cooper = await f.login(staffEnv.GOOGLE_COOPER_SUBJECT);
  assert.equal((await requireAdmin(staffRequest('/guide', cooper.cookie), staffEnv, '', f.deps)).role, 'cooper');
  await assert.rejects(() => requireTyson(staffRequest('/api/approve?role=tyson', cooper.cookie, 'POST'), staffEnv, cooper.csrf, f.deps), rejected(403));
  await assert.rejects(() => requireAdmin(staffRequest('/api/approve', '', 'POST'), staffEnv, signed.csrf, f.deps), rejected(401));
  for (const headers of [{ Origin: 'https://evil.invalid' }, { Origin: 'null' }, { Origin: 'https://preview.invalid', 'Sec-Fetch-Site': 'cross-site' }]) {
    await assert.rejects(() => requireAdmin(staffRequest('/guide/logout', signed.cookie, 'POST', headers), staffEnv, signed.csrf, f.deps), rejected(403));
  }
  await assert.rejects(() => requireAdmin(staffRequest('/guide/logout', signed.cookie, 'POST'), staffEnv, 'bad', f.deps), rejected(403));
  // Native forms on private no-referrer pages have opaque Origin in Chromium.
  await requireAdmin(staffRequest('/guide/logout', signed.cookie, 'POST', { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), staffEnv, signed.csrf, f.deps);
  await signOut(actor, staffEnv, f.deps);
  await assert.rejects(() => requireAdmin(request, staffEnv, '', f.deps), rejected(401));
  const audit = f.db.prepare('SELECT actor_id, action, detail_json FROM audit_entries ORDER BY created_at, rowid').all();
  assert.deepEqual(audit.map(a => [a.actor_id, a.action]), [['owner-fixture', 'staff.sign-in'], ['admin-fixture', 'staff.sign-in'], ['owner-fixture', 'staff.sign-out']]);
  assert.ok(audit.every(a => a.detail_json === '{}'));
  assert.match(staffCookie(STAFF_COOKIE, signed.token, 28800), /Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800/);
});

test('idle/absolute/recent boundaries, changed config and disabled identity deny existing sessions', async t => {
  const f = await staffFixture(); t.after(f.close); const s = await f.login(); const r = staffRequest('/guide', s.cookie);
  await requireRecent(r, staffEnv, '', { ...f.deps, now: STAFF_NOW + RECENT_AGE - 1 });
  await assert.rejects(() => requireRecent(r, staffEnv, '', { ...f.deps, now: STAFF_NOW + RECENT_AGE }), rejected(428));
  f.db.prepare('UPDATE sessions SET last_seen_at = ?').run(STAFF_NOW);
  await assert.rejects(() => requireAdmin(r, staffEnv, '', { ...f.deps, now: STAFF_NOW + IDLE_AGE }), rejected(401));
  f.db.prepare('UPDATE sessions SET last_seen_at = ?').run(STAFF_NOW + SESSION_AGE - 1);
  await assert.rejects(() => requireAdmin(r, staffEnv, '', { ...f.deps, now: STAFF_NOW + SESSION_AGE }), rejected(401));
  await assert.rejects(() => requireAdmin(r, { ...staffEnv, GOOGLE_TYSON_SUBJECT: 'changed' }, '', f.deps), rejected(503));
  f.db.prepare("UPDATE administrators SET enabled = 0 WHERE role = 'tyson'").run();
  await assert.rejects(() => requireAdmin(r, staffEnv, '', f.deps), rejected(503));
});

test('login challenge fails before provider work for wrong browser/CSRF/origin, expiry; atomic late failure creates no session', async t => {
  const f = await staffFixture(); t.after(f.close); const c = await loginChallenge(staffRequest(), f.port, STAFF_NOW);
  const credential = await f.issue(c.nonce); const request = staffRequest('/guide/auth/google', `${LOGIN_COOKIE}=${c.cookie}`, 'POST');
  await assert.rejects(() => signIn(request, staffEnv, { ...c, csrf: 'b'.repeat(64), credential }, f.deps), rejected(403));
  await assert.rejects(() => signIn(staffRequest('/guide/auth/google', '', 'POST'), staffEnv, { ...c, credential }, f.deps), rejected(403));
  await assert.rejects(() => signIn(staffRequest('/guide/auth/google', `${LOGIN_COOKIE}=${c.cookie}`, 'POST', { Origin: 'null' }), staffEnv, { ...c, credential }, f.deps), rejected(403));
  await assert.rejects(() => signIn(request, staffEnv, { ...c, credential }, { ...f.deps, now: STAFF_NOW + RECENT_AGE }), rejected(403));
  assert.equal(f.calls(), 0);
  f.db.exec("CREATE TRIGGER fixture_auth_fail BEFORE INSERT ON audit_entries BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  await assert.rejects(() => signIn(request, staffEnv, { ...c, credential }, f.deps));
  assert.equal(f.db.prepare('SELECT count(*) n FROM sessions').get()!.n, 0);
  assert.equal(f.db.prepare('SELECT consumed_at FROM staff_login_challenges').get()!.consumed_at, null);
});

test('trusted JWKS cache uses bounded fixed fetch, cooldown, cache expiry and signing-key rotation', async () => {
  let now = STAFF_NOW; let calls = 0;
  const a = await generateKeyPair('RS256', { extractable: true }); const b = await generateKeyPair('RS256', { extractable: true });
  const jwkA = { ...await exportJWK(a.publicKey), kid: 'a', alg: 'RS256' }; const jwkB = { ...await exportJWK(b.publicKey), kid: 'b', alg: 'RS256' };
  let keys = [jwkA];
  const verify = createGoogleVerifier(async (url, options) => {
    assert.equal(String(url), 'https://www.googleapis.com/oauth2/v3/certs'); assert.equal(options?.redirect, 'manual'); assert.ok(options?.signal);
    calls++; return Response.json({ keys }, { headers: { 'Cache-Control': 'max-age=60' } });
  }, () => now);
  const jwt = async (kid: string, key: CryptoKey) => new SignJWT({ nonce: 'nonce' }).setProtectedHeader({ alg: 'RS256', kid, jku: 'https://evil.invalid' })
    .setSubject('synthetic-tyson').setIssuer('accounts.google.com').setAudience(staffEnv.GOOGLE_CLIENT_ID!).setIssuedAt(STAFF_NOW / 1000).setExpirationTime(STAFF_NOW / 1000 + 3600).sign(key);
  const first = await jwt('a', a.privateKey); const second = await jwt('b', b.privateKey);
  await verify(first, staffEnv.GOOGLE_CLIENT_ID!, 'nonce'); await verify(first, staffEnv.GOOGLE_CLIENT_ID!, 'nonce'); assert.equal(calls, 1);
  keys = [jwkB]; await assert.rejects(() => verify(second, staffEnv.GOOGLE_CLIENT_ID!, 'nonce')); assert.equal(calls, 1);
  now += 30000; await verify(second, staffEnv.GOOGLE_CLIENT_ID!, 'nonce'); assert.equal(calls, 2);
  now += 60000; await verify(second, staffEnv.GOOGLE_CLIENT_ID!, 'nonce'); assert.equal(calls, 3);
  const excessive = createGoogleVerifier(async () => new Response('x'.repeat(32769)), () => now);
  await assert.rejects(() => excessive(first, staffEnv.GOOGLE_CLIENT_ID!, 'nonce'));
  let failures = 0;
  const unavailable = createGoogleVerifier(async () => { failures++; throw new Error('offline'); }, () => now);
  await assert.rejects(() => unavailable(first, staffEnv.GOOGLE_CLIENT_ID!, 'nonce'));
  await assert.rejects(() => unavailable(first, staffEnv.GOOGLE_CLIENT_ID!, 'nonce')); assert.equal(failures, 1);
});

test('HTTP missing-config, login, logout and expired states remain private and fail safely without leaking configuration', async t => {
  const f = await staffFixture(); t.after(f.close);
  for (const env of [{ ...staffEnv, GOOGLE_CLIENT_ID: '' }, { ...staffEnv, GOOGLE_COOPER_SUBJECT: '' }, { ...staffEnv, GOOGLE_COOPER_SUBJECT: staffEnv.GOOGLE_TYSON_SUBJECT! }]) {
    await assert.rejects(() => staffSetup(env, f.deps), rejected(503));
  }
  const disabled = await staffRoute(staffRequest('/guide/login'), { ...staffEnv, GOOGLE_AUTH_ENABLED: 'false' }, f.deps);
  assert.equal(disabled?.status, 503); assert.doesNotMatch(await disabled!.text(), /data-client|staff-auth.js|accounts.google/); assert.equal(f.calls(), 0);
  await assert.rejects(() => staffSetup({ ...staffEnv, APP_ENV: 'live' }, f.deps), rejected(503));
  const missing = await worker.fetch(staffRequest('/guide/login'), { ...staffEnv, GOOGLE_CLIENT_ID: '' });
  assert.equal(missing.status, 503); assert.equal(missing.headers.get('Referrer-Policy'), 'no-referrer');
  assert.doesNotMatch(missing.headers.get('Content-Security-Policy')!, /accounts.google/);
  assert.doesNotMatch(await missing.text(), /offline-fixture|synthetic|data-client|gsi\/client/);
  const login = (await staffRoute(staffRequest('/guide/login'), staffEnv, f.deps))!;
  const privateLogin = secureResponse(login, staffRequest('/guide/login'), { googleSignIn: true });
  assert.equal(privateLogin.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin'); assert.match(privateLogin.headers.get('Content-Security-Policy')!, /accounts.google.com\/gsi\/client/);
  assert.match(await privateLogin.text(), /Administrator sign-in/);
  const expired = (await staffRoute(staffRequest('/guide'), staffEnv, f.deps))!;
  assert.equal(expired.status, 303); assert.equal(expired.headers.get('Location'), '/guide/login?expired=1');
  const s = await f.login();
  const logout = await staffRoute(new Request('https://preview.invalid/guide/logout', { method: 'POST', headers: {
    Cookie: s.cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: s.csrf }) }), staffEnv, f.deps);
  assert.equal(logout?.status, 303); assert.equal(logout?.headers.get('Location'), '/guide/login?signed-out=1');
  assert.equal(logout?.headers.getSetCookie().length, 3);
  await assert.rejects(() => requireAdmin(staffRequest('/guide', s.cookie), staffEnv, '', f.deps), rejected(401));
  const duplicate = `${STAFF_COOKIE}=${s.token}; ${STAFF_COOKIE}=${s.token}; ${CSRF_COOKIE}=${s.csrf}`;
  await assert.rejects(() => requireAdmin(staffRequest('/guide', duplicate), staffEnv, '', f.deps), rejected(401));
  const another = await f.login();
  const unavailableWorkspace = await staffRoute(staffRequest('/guide', another.cookie), { ...staffEnv, GOOGLE_AUTH_ENABLED: 'false' }, f.deps);
  assert.match(await unavailableWorkspace!.text(), /Sign out of this browser/);
  const failedStorageLogout = await staffRoute(new Request('https://preview.invalid/guide/logout', { method: 'POST', headers: {
    Cookie: another.cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: another.csrf }) }), staffEnv);
  assert.equal(failedStorageLogout?.status, 503); assert.equal(failedStorageLogout?.headers.getSetCookie().length, 3);
  assert.match(await failedStorageLogout!.text(), /revocation could not be confirmed/);
});

test('key request aborts at its finite deadline, with failed requests throttled', async () => {
  let calls = 0;
  const verify = createGoogleVerifier((_input, options) => new Promise((_resolve, reject) => {
    calls++; options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  const start = Date.now();
  await assert.rejects(() => verify('synthetic-token', 'client', 'nonce'));
  assert.ok(Date.now() - start < 5000);
  await assert.rejects(() => verify('synthetic-token', 'client', 'nonce')); assert.equal(calls, 1);
});


test('GIS style nonce is fresh, reaches only a successful login CSP, and is removed as an internal header', async t => {
  const f = await staffFixture(); t.after(f.close);
  const nonces: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const request = staffRequest('/guide/login');
    const response = (await staffRoute(request, staffEnv, f.deps))!;
    const secured = secureResponse(response, request, { googleSignIn: true });
    const body = await secured.text();
    const styleNonce = /data-style-nonce="([a-f0-9]{32})"/.exec(body)?.[1];
    assert.ok(styleNonce); nonces.push(styleNonce);
    assert.notEqual(styleNonce, /data-nonce="([a-f0-9]+)"/.exec(body)![1]);
    assert.equal(secured.headers.has('X-Internal-Google-Style-Nonce'), false);
    const policy = secured.headers.get('Content-Security-Policy')!;
    assert.ok(policy.includes(`style-src 'self' 'nonce-${styleNonce}' https://accounts.google.com/gsi/style`));
    assert.match(policy, /style-src-attr 'unsafe-inline'/);
    assert.match(policy, /script-src 'self' https:\/\/accounts.google.com\/gsi\/client;/);
    assert.doesNotMatch(policy, /unsafe-eval|style-src-elem|script-src[^;]*unsafe-inline/);
  }
  assert.notEqual(nonces[0], nonces[1]);
  for (const [path, method, status] of [
    ['/guide/requests', 'GET', 200], ['/guide/login', 'POST', 200], ['/guide/login', 'GET', 503],
  ] as const) {
    const response = new Response('<p>Restricted</p>', { status, headers: {
      'Content-Type': 'text/html', 'X-Internal-Google-Style-Nonce': nonces[0]!,
    } });
    const secured = secureResponse(response, new Request('https://preview.invalid' + path, { method }), { googleSignIn: true });
    assert.equal(secured.headers.has('X-Internal-Google-Style-Nonce'), false);
    assert.doesNotMatch(secured.headers.get('Content-Security-Policy')!, /accounts.google|nonce-|unsafe-inline/);
  }
});
