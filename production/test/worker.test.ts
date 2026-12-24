import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.ts';
import type { RuntimeEnv } from '../src/env.ts';

function env(overrides: Partial<RuntimeEnv> = {}): RuntimeEnv {
  return {
    APP_ENV: 'preview', PROVIDER_MODE: 'disabled',
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
    ...overrides,
  };
}

function request(path = '/api/health', method = 'GET'): Request {
  return new Request(`https://preview.invalid${path}`, { method });
}

const privacyHeaders = {
  'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000', 'X-Robots-Tag': 'noindex, nofollow',
  'Access-Control-Allow-Origin': null,
};
function assertPrivate(response: Response) {
  for (const [header, value] of Object.entries(privacyHeaders)) assert.equal(response.headers.get(header), value, header);
  assert.match(response.headers.get('Content-Security-Policy') ?? '', /frame-ancestors 'none'/);
}

test('only public intake HTML allows same-origin referrers for native POST Origin checks; receipts keep no-referrer', async () => {
  for (const path of ['/book-a-trip/half-day', '/book-a-trip/full-day', '/book-a-trip/electronics-setup']) {
    assert.equal((await worker.fetch(request(path), env())).headers.get('Referrer-Policy'), 'same-origin');
  }
  assert.equal((await worker.fetch(request('/request-received'), env())).headers.get('Referrer-Policy'), 'no-referrer');
});

test('health returns liveness and explicit unavailable provider/sender state', async () => {
  const response = await worker.fetch(request(), env());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type') ?? '', /application\/json/);
  assert.deepEqual(await response.json(), {
    status: 'ok', environment: 'preview', sender: 'unavailable',
    providers: { google: 'unavailable', stripe: 'unavailable', resend: 'unavailable', square: 'unavailable', printful: 'unavailable' },
  });
  assertPrivate(response);
});

test('unknown public and API routes return a useful 404 without reflecting private input', async () => {
  for (const path of ['/missing-secret-reference?token=private', '/api/missing']) {
    const response = await worker.fetch(request(path), env());
    assert.equal(response.status, 404);
    const text = await response.text();
    assert.match(text, /903.*286-3878/);
    assert.doesNotMatch(text, /missing-secret-reference|token|private/);
    assertPrivate(response);
  }
});

test('health is read-only and HEAD is bodyless', async () => {
  const request = (method: string) => worker.fetch(new Request('https://preview.invalid/api/health', { method }), env());
  const post = await request('POST');
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET, HEAD');
  assert.equal(await (await request('HEAD')).text(), '');
});

test('missing and invalid provider configuration fail closed before asset access', async () => {
  for (const overrides of [
    { APP_ENV: 'unconfigured' }, { APP_ENV: '' },
    { PROVIDER_MODE: 'live' }, { PROVIDER_MODE: 'sandbox' }, { PROVIDER_MODE: '' },
  ]) {
    const response = await worker.fetch(request('/robots.txt'), env({
      ...overrides,
      ASSETS: { fetch: async () => { throw new Error('Must not reach assets'); } },
    }));
    assert.equal(response.status, 503);
    assertPrivate(response);
    assert.deepEqual(await response.json(), { error: 'unavailable', message: 'This environment is unavailable. Call Tyson at (903) 286-3878.' });
  }
});

test('assets and their sanitized failures receive the same security headers', async () => {
  const upstream = (fetch: RuntimeEnv['ASSETS']['fetch']) => worker.fetch(request('/robots.txt?token=secret'), env({ ASSETS: { fetch } }));
  const asset = await upstream(async () => new Response('User-agent: *'));
  const failure = await upstream(async () => { throw new Error('private customer record, SQL, token=secret'); });
  assert.equal(asset.status, 200); assert.equal(await asset.text(), 'User-agent: *');
  assert.equal(failure.status, 500); assert.deepEqual(await failure.json(), {
    error: 'internal_error', message: 'Something went wrong. Please try again or call Tyson at (903) 286-3878.',
  });
  for (const response of [asset, failure]) assertPrivate(response);
});

test('API paths cannot be shadowed by static assets; writes never reach asset binding', async () => {
  for (const [path, method] of [['/api/not-implemented', 'GET'], ['/robots.txt', 'POST']]) {
    const response = await worker.fetch(request(path, method), env({
      ASSETS: { fetch: async () => { throw new Error('Must not reach assets'); } },
    }));
    assert.equal(response.status, 404);
    assertPrivate(response);
  }
});
