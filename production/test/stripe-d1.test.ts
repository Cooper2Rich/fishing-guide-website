import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { test } from 'node:test';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { StripeOperations } from '../src/stripe-operations.ts';
import { Stripe, checkoutBody } from '../src/stripe.ts';
import { receiveStripeEvent, stripeWebhookRoute } from '../src/stripe-webhook.ts';
import { STRIPE_NOW as now, STRIPE_CONFIG, STRIPE_ENV, EXPECTED, seedStripe, stripeSession, stripeEvent, signature, refundValue } from './stripe-fixture.ts';

test('actual isolated D1 journal serializes provider dispatch/events and rolls back failures; empty/repeat migration ledger', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)),
    environment: 'preview', persist: false, remoteBindings: false, envFiles: [] });
  t.after(platform.dispose); const db = platform.env.DB; const port = atomicDatabaseForD1(db);
  await db.prepare('CREATE TABLE fixture_migrations(name TEXT PRIMARY KEY)').run();
  const directory = new URL('../migrations/', import.meta.url); let applied = 0;
  const migrationNames = readdirSync(directory).filter(name => name.endsWith('.sql')).sort();
  const migrate = async () => {
    for (const name of migrationNames) {
      if (await db.prepare('SELECT name FROM fixture_migrations WHERE name=?').bind(name).first()) continue;
      await db.batch([...splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)),
        db.prepare('INSERT INTO fixture_migrations(name) VALUES (?)').bind(name)]); applied++;
    }
  };
  await migrate(); assert.equal(applied, migrationNames.length); await migrate(); assert.equal(applied, migrationNames.length);
  await seedStripe(port);
  let requests = 0; const keys: string[] = []; let release: (() => void) | undefined;
  const responseGate = new Promise<void>(resolve => { release = resolve; });
  const operations: StripeOperations = new StripeOperations(port, new Stripe(STRIPE_CONFIG, async (_, init): Promise<Response> => {
    requests++; keys.push((init?.headers as Record<string,string>)['Idempotency-Key']!);
    assert.equal((await operations.get('pay-checkout'))?.state, 'sending');
    await responseGate; return Response.json(stripeSession());
  }));
  // All callers may read before any inserts; uniqueness + CAS must still fence
  // the side effect. Hold provider response until the other calls can observe it.
  const contenders = Array.from({ length: 6 }, () => operations.createCheckout('pay-checkout', now));
  const checkpoint = await Promise.race(contenders); assert.equal(checkpoint.state, 'sending');
  release!(); const outcomes = await Promise.all(contenders);
  assert.equal(requests, 1); assert.deepEqual(keys, ['pay-checkout']); assert.ok(outcomes.some(o => o.state === 'succeeded'));
  assert.equal((await db.prepare('SELECT count(*) n FROM stripe_operations').first<{ n: number }>())!.n, 1);
  assert.equal((await operations.get('pay-checkout'))!.attempts, 1);
  assert.doesNotMatch((await operations.get('pay-checkout'))!.result_json!, /https:|private-contact|CARD/);
  // Distinct operation key cannot dispatch a second create for the same target.
  const recipe = { path: '/v1/checkout/sessions', body: checkoutBody(EXPECTED, now + 72 * 3_600_000, now, STRIPE_CONFIG.origin),
    expected: EXPECTED, deadline: now + 72 * 3_600_000 };
  await assert.rejects(() => port.batch([operations.insertStatement('different-key', 'checkout-create', 'pay-checkout', recipe, now)]));
  // Deliberately fail the final statement: the journal insert must roll back.
  await assert.rejects(() => port.batch([operations.insertStatement('rollback-key', 'checkout-create', 'rollback-attempt', recipe, now),
    port.prepare("INSERT INTO stripe_event_details(event_id,verified_json) VALUES ('missing-event','{}')")]));
  assert.equal(await operations.get('rollback-key'), null);
  // Completion may be appended to a larger authorizing business batch: a later
  // failure rolls the completion back rather than claiming provider success.
  await db.prepare("UPDATE stripe_operations SET state='sending',version=version+1 WHERE operation_key='pay-checkout'").run();
  const sending = (await operations.get('pay-checkout'))!;
  await assert.rejects(() => port.batch([operations.finishStatement('pay-checkout', sending.version, 'succeeded', '{}', null, null, now),
    port.prepare("INSERT INTO stripe_event_details(event_id,verified_json) VALUES ('missing-event','{}')")]));
  assert.equal((await operations.get('pay-checkout'))!.state, 'sending');
  assert.equal((await operations.get('pay-checkout'))!.version, sending.version);

  await db.prepare("UPDATE checkout_attempts SET provider_session_id='cs_test_synthetic',state='open'").run();
  const before = JSON.stringify(await Promise.all(['inquiries','approvals','refunds','outbox','calendar_allocations'].map(async name => (await db.prepare(`SELECT * FROM ${name} ORDER BY id`).all()).results)));
  const raw = JSON.stringify(stripeEvent());
  const eventOutcomes = await Promise.all(Array.from({ length: 6 }, () => receiveStripeEvent(port, raw, now + 120_000)));
  assert.ok(eventOutcomes.every(o => o === 'failed')); // Preparation lacks the original approved active hold.
  assert.equal((await db.prepare('SELECT count(*) n FROM provider_events').first<{ n: number }>())!.n, 1);
  assert.equal((await db.prepare('SELECT count(*) n FROM stripe_event_details').first<{ n: number }>())!.n, 1);
  const fact = (await db.prepare('SELECT occurred_at,received_at FROM provider_events').first<{ occurred_at: number; received_at: number }>())!;
  assert.deepEqual(fact, { occurred_at: now, received_at: now + 120_000 });
  assert.equal(JSON.stringify(await Promise.all(['inquiries','approvals','refunds','outbox','calendar_allocations'].map(async name => (await db.prepare(`SELECT * FROM ${name} ORDER BY id`).all()).results))), before);
  assert.equal((await db.prepare("SELECT count(*) n FROM payments WHERE inquiry_id='PAY-SAMPLE'").first<{n:number}>())!.n,1);
  assert.equal((await db.prepare('SELECT count(*) n FROM deposit_confirmations').first<{n:number}>())!.n,0);
  // Fail event detail persistence. The event insert must roll back too so Stripe
  // receives non-2xx and retries instead of losing an acknowledged event.
  await db.prepare("CREATE TRIGGER fixture_intake_failure BEFORE INSERT ON stripe_event_details WHEN NEW.event_id='stripe-evt_rollback' BEGIN SELECT RAISE(ABORT,'fixture storage failure'); END").run();
  const failingRaw = JSON.stringify(stripeEvent('evt_rollback'));
  const response = await stripeWebhookRoute(new Request('https://preview.invalid/api/stripe/webhook', { method: 'POST',
    body: failingRaw, headers: { 'Stripe-Signature': await signature(failingRaw) } }), { ...STRIPE_ENV, DB: db }, now);
  assert.equal(response?.status, 503);
  assert.equal(await db.prepare("SELECT id FROM provider_events WHERE id='stripe-evt_rollback'").first(), null);
  await db.prepare('DROP TRIGGER fixture_intake_failure').run();
  assert.equal(await receiveStripeEvent(port, failingRaw, now), 'failed');
  await assert.rejects(() => receiveStripeEvent(port, failingRaw + ' ', now));
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});

test('actual isolated D1 full refund operations recover one key and reject a second refund for the same payment', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)),
    environment: 'preview', persist: false, remoteBindings: false, envFiles: [] });
  t.after(platform.dispose); const db = platform.env.DB; const port = atomicDatabaseForD1(db);
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) await db.batch(splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)));
  await seedStripe(port);
  await db.prepare(`INSERT INTO payments(id,inquiry_id,checkout_id,provider,environment,provider_payment_id,operation_key,kind,amount_cents,currency,state,occurred_at,received_at)
    VALUES ('payment-synthetic','PAY-SAMPLE','pay-checkout','stripe','preview','pi_synthetic','payment-key','deposit',7500,'USD','succeeded',?,?)`).bind(now,now).run();
  for (const id of ['refund-synthetic']) await db.prepare(`INSERT INTO refunds(id,payment_id,operation_key,amount_cents,currency,state,requested_by,received_at)
    VALUES (?,'payment-synthetic',?,7500,'USD','pending','owner-fixture',?)`).bind(id,`key-${id}`,now).run();
  await assert.rejects(()=>db.prepare("INSERT INTO refunds(id,payment_id,operation_key,amount_cents,currency,state,requested_by,received_at) VALUES('refund-other','payment-synthetic','key-refund-other',7500,'USD','pending','owner-fixture',?)" ).bind(now).run());
  let requests = 0; const bodies: string[] = [];
  const operations = new StripeOperations(port, new Stripe(STRIPE_CONFIG, async (_, init) => {
    requests++; bodies.push(String(init?.body));
    if (requests === 1) throw new Error('Lost refund response'); return Response.json(refundValue());
  }));
  assert.equal((await operations.createRefund('refund-synthetic', now)).state, 'unknown');
  assert.equal((await operations.createRefund('refund-synthetic', now + 60_000)).state, 'succeeded');
  assert.equal(requests, 2); assert.equal(bodies[0], bodies[1]); assert.match(bodies[0]!, /amount=7500/);
  assert.equal((await operations.createRefund('refund-synthetic', now + 60_001)).state, 'succeeded');
  await assert.rejects(() => operations.createRefund('refund-other', now + 60_000)); assert.equal(requests, 2);
  // Provider pending result does not mutate the domain refund to succeeded.
  assert.equal((await db.prepare("SELECT state FROM refunds WHERE id='refund-synthetic'").first<{ state: string }>())!.state, 'pending');
  await db.prepare("UPDATE refunds SET provider_refund_id='re_synthetic' WHERE id='refund-synthetic'").run();
  const raw = JSON.stringify(stripeEvent('evt_refund', refundValue(), { type: 'refund.updated' }));
  assert.equal(await receiveStripeEvent(port, raw, now), 'processed');
  const invalid = JSON.stringify(stripeEvent('evt_wrong_refund', refundValue({ amount: 7499 }), { type: 'refund.updated' }));
  assert.equal(await receiveStripeEvent(port, invalid, now), 'failed');
  assert.equal((await db.prepare("SELECT state FROM refunds WHERE id='refund-synthetic'").first<{ state: string }>())!.state, 'pending');
  await assert.rejects(()=>db.prepare("UPDATE payments SET kind='balance' WHERE id='payment-synthetic'").run(),/immutable/);
  await assert.rejects(() => operations.createRefund('refund-other', now + 120_000)); assert.equal(requests, 2);
});
