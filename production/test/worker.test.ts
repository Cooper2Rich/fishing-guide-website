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

function assertPrivate(response: Response) {
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  assert.match(response.headers.get('Content-Security-Policy') ?? '', /frame-ancestors 'none'/);
  assert.equal(response.headers.get('Strict-Transport-Security'), 'max-age=31536000');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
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

test('health rejects writes and HEAD returns no body', async () => {
  const post = await worker.fetch(request('/api/health', 'POST'), env());
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET, HEAD');
  assertPrivate(post);
  const head = await worker.fetch(request('/api/health', 'HEAD'), env());
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assertPrivate(head);
});

test('live, missing, and invalid provider configuration fail closed before asset access', async () => {
  for (const overrides of [
    { APP_ENV: 'live' }, { APP_ENV: 'unconfigured' }, { APP_ENV: '' },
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

test('configured-looking credential values cannot enable providers or leak into health', async () => {
  const environment = { ...env(), STRIPE_SECRET_KEY: 'fictional-secret', RESEND_FROM: 'person@example.invalid' };
  const response = await worker.fetch(request(), environment);
  const text = await response.text();
  assert.equal(response.status, 200);
  assert.doesNotMatch(text, /fictional-secret|example.invalid/);
  assert.equal(JSON.parse(text).providers.stripe, 'unavailable');
  assert.equal(JSON.parse(text).sender, 'unavailable');
});

test('asset success is secured and upstream errors never expose details', async () => {
  const asset = await worker.fetch(request('/robots.txt'), env({
    ASSETS: { fetch: async () => new Response('User-agent: *', { headers: { 'Cache-Control': 'public, max-age=86400' } }) },
  }));
  assert.equal(asset.status, 200);
  assert.equal(await asset.text(), 'User-agent: *');
  assertPrivate(asset);
  const response = await worker.fetch(request('/robots.txt?token=secret'), env({
    ASSETS: { fetch: async () => { throw new Error('private customer record, SQL, token=secret'); } },
  }));
  assert.equal(response.status, 500);
  assertPrivate(response);
  assert.deepEqual(await response.json(), {
    error: 'internal_error', message: 'Something went wrong. Please try again or call Tyson at (903) 286-3878.',
  });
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
