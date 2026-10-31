import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { Stripe, StripeError, STRIPE_TIMEOUT, STRIPE_VERSION, stripeConfig, checkoutBody, sessionResult, refundResult } from '../src/stripe.ts';
import { StripeOperations } from '../src/stripe-operations.ts';
import { receiveStripeEvent, stripeWebhookRoute, verifyStripeSignature } from '../src/stripe-webhook.ts';
import worker from '../src/index.ts';
import type { RuntimeEnv } from '../src/env.ts';
import { STRIPE_NOW as now, STRIPE_ENV, STRIPE_CONFIG, EXPECTED, stripeSession, stripeEvent, signature, seedStripe, refundValue } from './stripe-fixture.ts';

test('sandbox accepts only bounded secret or restricted test keys under the same guarded configuration', () => {
  for (const prefix of ['sk_test_', 'rk_test_']) {
    for (const length of [16, 24, 200]) {
      const key = prefix + 'aB09'.repeat(50).slice(0, length);
      assert.deepEqual(stripeConfig({ ...STRIPE_ENV, STRIPE_SECRET_KEY: key }), {
        key, webhookSecret: STRIPE_ENV.STRIPE_WEBHOOK_SECRET, origin: STRIPE_ENV.STRIPE_RETURN_ORIGIN, environment: 'preview',
      });
    }
  }
});

test('both sandbox key types fail closed for disabled/missing/mixed configuration; disabled webhook retains private fallback', async () => {
  let calls = 0;
  for (const prefix of ['sk_test_', 'rk_test_']) {
    const base = { ...STRIPE_ENV, STRIPE_SECRET_KEY: `${prefix}${'a'.repeat(24)}` };
    const missing = (['STRIPE_SANDBOX_ENABLED', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'APP_ENV', 'PROVIDER_MODE', 'STRIPE_RETURN_ORIGIN'] as const)
      .map(name => { const env: RuntimeEnv = { ...base }; delete env[name]; return env; });
    const changes = [{ STRIPE_SANDBOX_ENABLED: 'false' }, { STRIPE_SANDBOX_ENABLED: 'TRUE' },
      { STRIPE_SECRET_KEY: '' }, { STRIPE_WEBHOOK_SECRET: '' },
      { STRIPE_WEBHOOK_SECRET: `whsec_${'b'.repeat(15)}` }, { STRIPE_WEBHOOK_SECRET: `whsec_${'b'.repeat(201)}` },
      { STRIPE_WEBHOOK_SECRET: `sk_test_${'b'.repeat(24)}` }, { APP_ENV: 'live' }, { APP_ENV: 'production' },
      { PROVIDER_MODE: 'sandbox' }, { PROVIDER_MODE: 'live' },
      { STRIPE_RETURN_ORIGIN: '' }, { STRIPE_RETURN_ORIGIN: 'not-a-url' },
      { STRIPE_RETURN_ORIGIN: 'https://preview.invalid/' }, { STRIPE_RETURN_ORIGIN: 'https://preview.invalid/other' },
      { STRIPE_RETURN_ORIGIN: 'http://preview.invalid' }, { STRIPE_RETURN_ORIGIN: 'https://user:pass@preview.invalid' },
      { STRIPE_RETURN_ORIGIN: 'https://preview.invalid?query' }, { STRIPE_RETURN_ORIGIN: 'https://preview.invalid#fragment' }];
    for (const env of [...missing, ...changes.map(change => ({ ...base, ...change }))]) {
      const config = stripeConfig(env);
      assert.equal(config, null);
      const stripe = new Stripe(config, async () => { calls++; throw new Error('Unexpected fixture transport'); });
      await assert.rejects(() => stripe.request('/v1/refunds'), (e: unknown) => e instanceof StripeError && e.code === 'unavailable');
    }
  }
  assert.equal(calls, 0);
  const response = await worker.fetch(new Request('https://preview.invalid/api/stripe/webhook', { method: 'POST', body: 'private' }),
    { ...STRIPE_ENV, STRIPE_SANDBOX_ENABLED: 'false' });
  assert.equal(response.status, 503); assert.match(await response.text(), /Call Tyson/);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
});

test('malformed, mixed, live and unrelated credentials never reach even the fixture transport', async () => {
  let calls = 0;
  const suffix = 'a'.repeat(24);
  const invalid = [`sk_live_${suffix}`, `rk_live_${suffix}`, `sk_${suffix}`, `rk_${suffix}`, `pk_test_${suffix}`,
    `access_token_${suffix}`, `refresh_token_${suffix}`, `oauth_${suffix}`, `Bearer rk_test_${suffix}`,
    `rk_test_sk_live_${suffix}`, `sk_test_rk_test_${suffix}`, `RK_test_${suffix}`, `rk_TEST_${suffix}`];
  for (const prefix of ['sk_test_', 'rk_test_']) {
    const key = prefix + suffix;
    invalid.push(prefix, prefix + 'a'.repeat(15), prefix + 'a'.repeat(201), ` ${key}`, `${key} `,
      `${key}\n`, `${key}\r`, `${key}\r\n`, `${key}\u2028`, `${key}\0`, `${key}_`, `${prefix}a-b${suffix}`);
  }
  for (const key of invalid) {
    const config = stripeConfig({ ...STRIPE_ENV, STRIPE_SECRET_KEY: key });
    assert.equal(config, null);
    const stripe = new Stripe(config, async () => { calls++; throw new Error('Unexpected fixture transport'); });
    await assert.rejects(() => stripe.request('/v1/refunds'), (e: unknown) => e instanceof StripeError && e.code === 'unavailable');
  }
  assert.equal(calls, 0);
});

test('secret and restricted test keys propagate unchanged as bearer authorization through the isolated adapter', async () => {
  for (const prefix of ['sk_test_', 'rk_test_']) {
    const key = prefix + 'aB09'.repeat(6);
    const config = stripeConfig({ ...STRIPE_ENV, STRIPE_SECRET_KEY: key });
    assert.ok(config);
    const body = checkoutBody(EXPECTED, now + 72 * 3_600_000, now, config.origin);
    let calls = 0;
    const stripe = new Stripe(config, async (url, init) => {
      calls++;
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('Authorization'), `Bearer ${key}`);
      assert.equal(headers.get('Stripe-Version'), STRIPE_VERSION);
      assert.equal(init?.redirect, 'manual');
      assert.equal(init?.signal?.aborted, false);
      if (calls === 1) {
        assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions/cs_test_synthetic');
        assert.equal(init?.method, 'GET'); assert.equal(init?.body, undefined);
        assert.equal(headers.get('Idempotency-Key'), null);
      } else {
        assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
        assert.equal(init?.method, 'POST'); assert.equal(init?.body, body);
        assert.equal(headers.get('Content-Type'), 'application/x-www-form-urlencoded');
        assert.equal(headers.get('Idempotency-Key'), 'synthetic-checkout-key');
      }
      return Response.json(stripeSession());
    });
    assert.equal((await stripe.session('cs_test_synthetic', EXPECTED)).id, 'cs_test_synthetic');
    assert.equal(sessionResult(await stripe.request('/v1/checkout/sessions', body, 'synthetic-checkout-key'), EXPECTED).id, 'cs_test_synthetic');
    assert.equal(calls, 2);
  }
});

test('checkout contract is one $75 USD card session with immutable booking metadata and canonical private return', () => {
  const body = new URLSearchParams(checkoutBody(EXPECTED, now + 72 * 3_600_000, now, STRIPE_CONFIG.origin));
  assert.equal(body.get('line_items[0][price_data][unit_amount]'), '7500');
  assert.equal(body.get('line_items[0][price_data][currency]'), 'usd');
  assert.equal(body.get('line_items[0][quantity]'), '1'); assert.equal(body.getAll('allowed_payment_method_types[0]').join(','), 'card');
  assert.deepEqual([...body.keys()].filter(key => key.startsWith('allowed_payment_method_types')), ['allowed_payment_method_types[0]']);
  assert.ok(![...body.keys()].some(key => key.startsWith('payment_method_types')));
  assert.equal(body.get('wallet_options[link][display]'), 'never');
  assert.ok(![...body.keys()].some(key => key.startsWith('saved_payment_method_options')));
  assert.equal(body.get('customer'), null); assert.equal(body.get('customer_creation'), null);
  assert.equal(body.get('after_expiration[recovery][enabled]'), 'false');
  assert.equal(body.get('success_url'), 'https://preview.invalid/private/payment/PAY-SAMPLE');
  assert.equal(body.get('cancel_url'), body.get('success_url'));
  assert.equal(body.get('payment_intent_data[metadata][attempt]'), EXPECTED.attempt);
  assert.ok(!body.toString().includes('setup_future_usage'));
  for (const expiry of [now + 1_799_000, now + 86_401_000, now + 1_800_001]) {
    assert.throws(() => checkoutBody({ ...EXPECTED, expires: expiry }, expiry, now, STRIPE_CONFIG.origin));
  }
  // Exact 30m is not silently changed; actual Stripe creation latency is checked.
  assert.ok(checkoutBody({ ...EXPECTED, expires: now + 1_800_000 }, now + 1_800_000, now, STRIPE_CONFIG.origin));
  assert.ok(checkoutBody({ ...EXPECTED, expires: now + 86_400_000 }, now + 86_400_000, now, STRIPE_CONFIG.origin));
  assert.throws(() => checkoutBody(EXPECTED, EXPECTED.expires - 1, now, STRIPE_CONFIG.origin));
  assert.throws(() => checkoutBody({ ...EXPECTED, expires: now + 1_800_000 }, now + 1_800_000, now + 1, STRIPE_CONFIG.origin));
  assert.throws(() => sessionResult(stripeSession({ created: now / 1000 + 1, expires_at: now / 1000 + 1800 }),
    { ...EXPECTED, expires: now + 1_800_000 }));
  for (const override of [{ amount_total: 7501 }, { currency: 'cad' }, { livemode: true }, { payment_method_types: ['card', 'us_bank_account'] },
    { recovered_from: 'cs_test_other' }, { after_expiration: { recovery: { enabled: true } } }, { payment_link: 'plink_generic' },
    { url: 'https://evil.invalid/' }, { payment_status: 'paid' }, { created: now / 1000 - 90_000 }]) {
    assert.throws(() => sessionResult(stripeSession(override), EXPECTED));
  }
});

test('fixed bounded adapter redacts provider errors, blocks redirects/paths and validates queried identities', async () => {
  const stripe = new Stripe(STRIPE_CONFIG, async (url, init) => {
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions/cs_test_synthetic'); assert.equal(init?.redirect, 'manual');
    assert.equal((init?.headers as Record<string,string>)['Stripe-Version'], STRIPE_VERSION);
    return Response.json(stripeSession());
  });
  assert.equal((await stripe.session('cs_test_synthetic', EXPECTED)).id, 'cs_test_synthetic');
  await assert.rejects(() => stripe.request('https://evil.invalid'), StripeError);
  await assert.rejects(() => stripe.session('cs_live_other', EXPECTED), StripeError);
  for (const status of [400, 401, 403, 408, 409, 429, 500]) {
    const client = new Stripe(STRIPE_CONFIG, async () => new Response('SECRET-CARD-RAW-PROVIDER', { status }));
    await assert.rejects(() => client.request('/v1/refunds', '', 'op-key'), (error: unknown) => error instanceof StripeError
      && error.code === ([408,409,429,500].includes(status) ? 'unknown' : 'permanent') && !error.message.includes('SECRET'));
  }
  for (const response of [() => new Response('x'.repeat(65_537)), () => new Response('{invalid')]) {
    await assert.rejects(() => new Stripe(STRIPE_CONFIG, async () => response()).request('/v1/refunds'), StripeError);
  }
  assert.equal(refundResult(refundValue(), 'pi_synthetic', 'PAY-SAMPLE', 'refund-synthetic').status, 'pending');
  assert.throws(() => refundResult(refundValue({ amount: 7499 }), 'pi_synthetic', 'PAY-SAMPLE', 'refund-synthetic'));
  const refundClient = new Stripe(STRIPE_CONFIG, async () => Response.json(refundValue()));
  assert.equal((await refundClient.refund('re_synthetic', 'pi_synthetic', 'PAY-SAMPLE', 'refund-synthetic')).id, 're_synthetic');
});

test('hard provider timeout aborts a stalled request without waiting on its transport', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); let signal: AbortSignal | null | undefined;
  const client = new Stripe(STRIPE_CONFIG, async (_, init) => { signal = init?.signal; return new Promise<Response>(() => {}); });
  const outcome = client.request('/v1/refunds', '', 'key'); const rejection = assert.rejects(outcome, StripeError);
  t.mock.timers.tick(STRIPE_TIMEOUT); await rejection; assert.equal(signal?.aborted, true);
});

test('raw-body HMAC rejects forged/altered/stale/malformed signatures including duplicates and supports rotated v1', async () => {
  const raw = JSON.stringify(stripeEvent()); const signed = await signature(raw);
  await verifyStripeSignature(raw, signed, STRIPE_CONFIG.webhookSecret, now);
  await verifyStripeSignature(raw, `${signed},v1=${'0'.repeat(64)}`, STRIPE_CONFIG.webhookSecret, now);
  for (const header of ['', signed.replace('v1=', 'v0='), `${signed},t=${now/1000}`, `t=${now/1000},v1=${'0'.repeat(64)}`,
    await signature(raw, now - 301_000), await signature(raw, now + 301_000)]) {
    await assert.rejects(() => verifyStripeSignature(raw, header, STRIPE_CONFIG.webhookSecret, now));
  }
  await assert.rejects(() => verifyStripeSignature(raw + ' ', signed, STRIPE_CONFIG.webhookSecret, now));
});

test('webhook malformed/forged/oversized/slow bodies fail before DB; stalled reader is canceled', async t => {
  let reads = 0; const env = { ...STRIPE_ENV, DB: { prepare() { reads++; throw new Error('Unexpected SQL'); } } as unknown as D1Database };
  for (const raw of ['{broken', JSON.stringify(stripeEvent('evt_live', stripeSession(), { livemode: true })),
    JSON.stringify(stripeEvent('evt_context', stripeSession(), { context: 'acct_external' })),
    JSON.stringify(stripeEvent('evt_account', stripeSession(), { account: 'acct_external' })),
    JSON.stringify(stripeEvent('evt_version', stripeSession(), { api_version: 'old' })), 'x'.repeat(65_537)]) {
    const response = await stripeWebhookRoute(new Request('https://preview.invalid/api/stripe/webhook', {
      method: 'POST', body: raw, headers: { 'Stripe-Signature': await signature(raw) } }), env, now);
    assert.equal(response?.status, 400);
  }
  const forged = await stripeWebhookRoute(new Request('https://preview.invalid/api/stripe/webhook', { method: 'POST', body: '{}', headers: { 'Stripe-Signature': 'forged' } }), env, now);
  assert.equal(forged?.status, 400);
  t.mock.timers.enable({ apis: ['setTimeout'] }); let canceled = false;
  const stream = new ReadableStream<Uint8Array>({ cancel() { canceled = true; } });
  const request = new Request('https://preview.invalid/api/stripe/webhook', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
  const pending = stripeWebhookRoute(request, env, now); t.mock.timers.tick(10_000);
  assert.equal((await pending)?.status, 400); assert.equal(canceled, true); assert.equal(reads, 0);
});

test('unknown create recovers original request/key after expiry; no duplicate, changed recipe or pruned-key retry', async () => {
  const f = fixture(); try {
    await seedStripe(f.port); let calls = 0; const requests: string[] = [];
    const operations: StripeOperations = new StripeOperations(f.port, new Stripe(STRIPE_CONFIG, async (_, init): Promise<Response> => {
      assert.equal((await operations.get('pay-checkout'))?.state, 'sending');
      requests.push(`${(init?.headers as Record<string,string>)['Idempotency-Key']}:${init?.body}`);
      if (++calls === 1) throw new Error('Response lost'); return Response.json(stripeSession());
    }));
    assert.equal((await operations.createCheckout('pay-checkout', now)).state, 'unknown');
    assert.equal((await operations.createCheckout('pay-checkout', now + 1)).state, 'unknown'); assert.equal(calls, 1);
    assert.equal((await operations.createCheckout('pay-checkout', now + 2 * 3_600_000)).state, 'succeeded');
    assert.equal(calls, 2); assert.equal(requests[0], requests[1]);
    assert.equal((await operations.createCheckout('pay-checkout', now + 3 * 3_600_000)).state, 'succeeded'); assert.equal(calls, 2);
    assert.doesNotMatch((await operations.get('pay-checkout'))!.result_json!, /checkout\.stripe\.com/);
    await assert.rejects(async () => f.port.prepare("UPDATE stripe_operations SET request_json='{}'").run());
    await f.port.prepare("UPDATE stripe_operations SET state='unknown',result_json=NULL,next_attempt_at=?,lease_until_at=NULL").bind(now).run();
    assert.equal((await operations.execute('pay-checkout', now + 86_400_000)).state, 'reconcile'); assert.equal(calls, 2);
    assert.equal((await operations.exceptions()).length, 1);
  } finally { f.close(); }
});

test('first provider rejection stays visible, crash lease recovers same key, and expiry verifies terminal original session', async () => {
  const f = fixture(); try {
    await seedStripe(f.port);
    const permanent = new StripeOperations(f.port, new Stripe(STRIPE_CONFIG, async () => new Response('private error', { status: 400 })));
    assert.equal((await permanent.createCheckout('pay-checkout', now)).state, 'failed');
    assert.equal((await permanent.exceptions())[0]?.exception_code, 'provider-permanent');
    await f.port.prepare("UPDATE stripe_operations SET state='sending',attempts=1,lease_until_at=?,next_attempt_at=? WHERE operation_key='pay-checkout'").bind(now + 30_000,now).run();
    let calls = 0;
    const recovery = new StripeOperations(f.port, new Stripe(STRIPE_CONFIG, async (_, init) => {
      calls++; assert.equal((init?.headers as Record<string,string>)['Idempotency-Key'], 'pay-checkout'); return Response.json(stripeSession());
    }));
    assert.equal((await recovery.execute('pay-checkout', now + 29_999)).state, 'sending'); assert.equal(calls, 0);
    assert.equal((await recovery.execute('pay-checkout', now + 30_000)).state, 'succeeded'); assert.equal(calls, 1);
    await f.port.prepare("UPDATE checkout_attempts SET state='open',provider_session_id='cs_test_synthetic'").run();
    const expiry = new StripeOperations(f.port, new Stripe(STRIPE_CONFIG, async (url, init) => {
      assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions/cs_test_synthetic/expire'); assert.equal(init?.body, '');
      return Response.json(stripeSession({ status: 'expired', url: null }));
    }));
    assert.equal((await expiry.expireCheckout('pay-checkout', 'expire-key', now + 30_001)).state, 'succeeded');
    assert.equal(f.db.prepare("SELECT business_state FROM inquiries WHERE id='PAY-SAMPLE'").get()!.business_state, 'preparing-approval');
  } finally { f.close(); }
});

test('webhook match/replay retains dated money without confirming an unapproved preparation; unmatched facts remain reconcilable', async () => {
  const f = fixture(); try {
    await seedStripe(f.port); await f.port.prepare("UPDATE checkout_attempts SET provider_session_id='cs_test_synthetic'").run();
    const before = JSON.stringify(f.db.prepare('SELECT * FROM inquiries').all());
    const outboxBefore = f.db.prepare('SELECT count(*) n FROM outbox').get()!.n;
    const paymentsBefore = f.db.prepare('SELECT count(*) n FROM payments').get()!.n;
    const raw = JSON.stringify(stripeEvent());
    assert.equal(await receiveStripeEvent(f.port, raw, now + 60_000), 'failed');
    assert.equal(await receiveStripeEvent(f.port, raw, now + 120_000), 'failed');
    assert.equal(f.db.prepare('SELECT count(*) n FROM provider_events').get()!.n, 1);
    const stored = f.db.prepare('SELECT * FROM provider_events').get()!;
    assert.equal(stored.occurred_at, now); assert.equal(stored.received_at, now + 60_000);
    await assert.rejects(() => receiveStripeEvent(f.port, raw + ' ', now + 60_000));
    for (const [index, override] of [{ amount_total: 7499 }, { currency: 'cad' }, { id: 'cs_test_other' },
      { metadata: { ...stripeSession().metadata, booking: 'OTHER' } }, { metadata: { ...stripeSession().metadata, environment: 'live' } }].entries()) {
      assert.equal(await receiveStripeEvent(f.port, JSON.stringify(stripeEvent(`evt_bad_${index}`, stripeSession({ status: 'complete', payment_status: 'paid', payment_intent: 'pi_synthetic', ...override }))), now), 'failed');
    }
    await assert.rejects(async()=>f.port.prepare('UPDATE checkout_attempts SET provider_session_id=NULL').run(),/checkout identity is immutable/);
    const early=fixture(); try {
      await seedStripe(early.port);
      assert.equal(await receiveStripeEvent(early.port, JSON.stringify(stripeEvent('evt_early')), now), 'failed');
      assert.match(String(early.db.prepare("SELECT verified_json FROM stripe_event_details WHERE event_id='stripe-evt_early'").get()!.verified_json), /unmatched.*cs_test_synthetic/);
    } finally { early.close(); }
    assert.equal(JSON.stringify(f.db.prepare('SELECT * FROM inquiries').all()), before);
    assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()!.n, Number(paymentsBefore)+1);
    assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()!.n, 0);
    assert.equal(f.db.prepare('SELECT count(*) n FROM outbox').get()!.n, outboxBefore);
  } finally { f.close(); }
});
