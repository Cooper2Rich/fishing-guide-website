import { createLocalJWKSet, errors, jwtVerify } from 'jose';
import type { JSONWebKeySet } from 'jose';

const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const COOLDOWN = 30_000;
type KeySet = ReturnType<typeof createLocalJWKSet>;

/** Trusted endpoint only. Dependency injection is internal to offline tests;
 * no environment, request, token header or browser can select keys or URLs. */
export function createGoogleVerifier(fetcher: typeof fetch = fetch, clock = Date.now) {
  let keys: KeySet | undefined; let expires = 0; let nextFetch = 0;
  let pending: Promise<void> | undefined;
  async function refresh(): Promise<void> {
    if (pending) return pending;
    if (clock() < nextFetch) throw new Error('Identity keys temporarily unavailable.');
    nextFetch = clock() + COOLDOWN;
    pending = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        // Workers does not implement redirect:error. Manual returns 3xx without
        // following it; the non-OK check below still rejects every redirect.
        const response = await fetcher(CERTS, { redirect: 'manual', signal: controller.signal, headers: { Accept: 'application/json' } });
        if (!response.ok || !response.body || Number(response.headers.get('Content-Length') ?? 0) > 32768) throw new Error('Identity keys unavailable.');
        const reader = response.body.getReader(); const parts: Uint8Array[] = []; let size = 0;
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > 32768) { await reader.cancel(); throw new Error('Identity key response too large.'); }
          parts.push(value);
        }
        const bytes = new Uint8Array(size); let offset = 0;
        for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
        const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
        if (!parsed || typeof parsed !== 'object' || !('keys' in parsed) || !Array.isArray(parsed.keys)
          || parsed.keys.length < 1 || parsed.keys.length > 10
          || parsed.keys.some(key => !key || key.kty !== 'RSA' || key.alg !== 'RS256' || key.d || typeof key.kid !== 'string')) throw new Error('Invalid identity keys.');
        keys = createLocalJWKSet(parsed as JSONWebKeySet);
        // Respect the provider's maximum age, conservatively capped at one hour.
        const seconds = Number(/(?:^|,)\s*max-age=(\d+)/i.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 300);
        expires = clock() + Math.min(seconds * 1000, 3_600_000);
      } finally { clearTimeout(timer); }
    })();
    try { await pending; } finally { pending = undefined; }
  }
  return async (token: string, audience: string, expectedNonce: string, now = clock()): Promise<string> => {
    if (token.length > 16384) throw new Error('Invalid identity token.');
    if (!keys || clock() >= expires) await refresh();
    const verify = () => jwtVerify(token, keys!, { algorithms: ['RS256'], issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience, requiredClaims: ['sub', 'exp', 'iat', 'nonce'], maxTokenAge: '10m', currentDate: new Date(now), clockTolerance: 0 });
    let result;
    try { result = await verify(); }
    catch (error) {
      if (!(error instanceof errors.JWKSNoMatchingKey) || clock() < nextFetch) throw error;
      await refresh(); result = await verify();
    }
    const p = result.payload;
    if (p.nonce !== expectedNonce || typeof p.sub !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(p.sub)
      || p.azp !== undefined && p.azp !== audience || Array.isArray(p.aud) && p.aud.length !== 1) throw new Error('Invalid identity claims.');
    return p.sub;
  };
}

// One bounded cache per Worker isolate; no tokeninfo call or per-request discovery.
export const verifyGoogleIdentity = createGoogleVerifier();
