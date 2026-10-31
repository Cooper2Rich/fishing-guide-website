import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffFixture, STAFF_NOW, staffEnv, staffRequest } from './staff-fixture.ts';
import { seedCustomerAccess, CUSTOMER_SECRET } from './customer-fixture.ts';
import { customerRoute, customerCookieName } from '../src/customer-http.ts';
import { issueCustomerLink, reconstructCustomerLink, revokeCustomerLinks, customerSession, FULL_AGE, exchangeCustomerLink } from '../src/customer-access.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { secureResponse } from '../src/http.ts';
import { STRIPE_ENV } from './stripe-fixture.ts';
import { hashToken } from '../src/staff-auth.ts';
import { Outbox, dispatchMail } from '../src/storage/outbox.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';

test('malformed capabilities fail before database access with a uniform private safe response', async () => {
  let databaseCalls = 0;
  const db: AtomicDatabase = {
    prepare() { databaseCalls++; throw new Error('Unexpected database access.'); },
    async batch() { databaseCalls++; throw new Error('Unexpected database access.'); },
  };
  const env = { ...staffEnv, CUSTOMER_ACCESS_SECRET: CUSTOMER_SECRET };
  const malformed = ['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64), '<script>private-marker</script>', '🔒'.repeat(32), 'a'.repeat(63) + '\0'];
  for (const scope of ['full', 'payment']) {
    for (const capability of malformed) {
      const bodies: string[] = [];
      for (const id of ['PAY-SAMPLE', 'DOES-NOT-EXIST']) {
        const request = new Request(`https://preview.invalid/private/${scope}/${id}/exchange`, {
          method: 'POST', headers: { Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ capability }),
        });
        const response = secureResponse((await customerRoute(request, env, db, STAFF_NOW))!, request);
        assert.equal(response.status, 404);
        assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
        assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
        assert.match(response.headers.get('X-Robots-Tag')!, /noindex/);
        assert.equal(response.headers.get('Set-Cookie'), null);
        const html = await response.text();
        assert.match(html, /Call Tyson/);
        assert.ok(!html.includes('private-marker'));
        bodies.push(html.replaceAll(id, 'ID'));
      }
      assert.equal(bodies[0], bodies[1]);
    }
  }
  assert.equal(databaseCalls, 0);
});

test('customer capability crypto, protected controls, read-only requests and retryable email intent without persisted bearers', async t => {
  const f = await staffFixture(); t.after(f.close); await seedCustomerAccess(f.port, STAFF_NOW);
  const env = { ...staffEnv, CUSTOMER_ACCESS_SECRET: CUSTOMER_SECRET }; const session = await f.login();
  const anonymous = await workspaceRoute(new Request('https://preview.invalid/guide/requests/PAY-SAMPLE/access', { method: 'POST', headers: { Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'csrf=wrong' }), env, f.deps); assert.equal(anonymous!.status, 401);
  const post = (id: string, fields: Record<string, string>, headers: Record<string, string> = {}, cookie = session.cookie) => workspaceRoute(new Request(`https://preview.invalid/guide/requests/${id}/access`, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ csrf: session.csrf, ...fields }) }), env, f.deps);
  const fields = { action: 'reissue', scope: 'full-record', operation: crypto.randomUUID() };
  assert.equal((await post('PAY-SAMPLE', fields, { Origin: 'https://evil.invalid' }))!.status, 403);
  assert.equal((await post('PAY-SAMPLE', { ...fields, csrf: 'wrong' }))!.status, 403);
  assert.equal((await post('PAGE-01', fields))!.status, 409);
  const get = await workspaceRoute(staffRequest('/guide/requests/PAY-SAMPLE/access', session.cookie), env, f.deps); assert.equal(get!.status, 405);
  const result = await post('PAY-SAMPLE', fields); assert.equal(result!.status, 200);
  const body = await result!.text(); const url = /https:\/\/preview.invalid\/private\/full\/PAY-SAMPLE#[a-f0-9]{64}/.exec(body)![0];
  const token = url.split('#')[1]!; const hash = await hashToken(token);
  const row = await f.port.prepare('SELECT l.* FROM customer_link_issuances l WHERE token_hash = ?').bind(hash).first<{ id: string; nonce: string }>(); assert.ok(row);
  assert.notEqual(row.nonce, token);
  assert.equal(await reconstructCustomerLink(f.port, CUSTOMER_SECRET, row.id, STAFF_NOW), new URL(url).pathname + '#' + token);
  assert.match(await (await post('PAY-SAMPLE', fields))!.text(), new RegExp(token));
  assert.equal((await post('TRIP-SAMPLE', fields))!.status, 409);
  await assert.rejects(() => reconstructCustomerLink(f.port, 'e'.repeat(64), row.id, STAFF_NOW));
  const path = new URL(url).pathname;
  const req = (suffix = '', body?: string, cookie = '', extra: Record<string, string> = {}) => new Request(`https://preview.invalid${path}${suffix}`, { method: body === undefined ? 'GET' : 'POST', headers: { Cookie: cookie, ...(body === undefined ? {} : { Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' }), ...extra }, ...(body === undefined ? {} : { body }) });
  const before = JSON.stringify(f.db.prepare('SELECT * FROM private_access').all());
  for (const suffix of ['', '/exchange', '?token=' + token]) await customerRoute(req(suffix), env, f.port, STAFF_NOW);
  assert.equal(JSON.stringify(f.db.prepare('SELECT * FROM private_access').all()), before);
  assert.equal(f.db.prepare('SELECT count(*) n FROM customer_sessions').get()!.n, 0);
  const exchanged = await customerRoute(req('/exchange', new URLSearchParams({ capability: token }).toString(), '', { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), env, f.port, STAFF_NOW);
  assert.equal(exchanged!.status, 303); assert.equal(exchanged!.headers.get('Location'), path);
  const cookie = exchanged!.headers.get('Set-Cookie')!; assert.match(cookie, /Secure; HttpOnly; SameSite=Lax/); assert.match(cookie, /Path=\/private\/full\//); assert.ok(!cookie.includes(token));
  const page = secureResponse((await customerRoute(req('', undefined, cookie), env, f.port, STAFF_NOW))!, req());
  assert.equal(page.headers.get('Cache-Control'), 'private, no-store'); assert.equal(page.headers.get('Referrer-Policy'), 'no-referrer'); assert.match(page.headers.get('X-Robots-Tag')!, /noindex/);
  const full = await page.text(); assert.match(full, /private-contact@example.invalid/); assert.match(full, /CUSTOMER-NOTES-SECRET/); assert.ok(!full.includes('STAFF-ONLY-SECRET') && !full.includes('NOT-FOR-GUEST') && !full.includes(token));
  assert.equal((await customerRoute(req('/close', 'csrf=wrong', cookie), env, f.port, STAFF_NOW))!.status, 404);
  assert.equal((await customerRoute(req('/exchange', 'capability=' + token, '', { Origin: 'https://evil.invalid' }), env, f.port, STAFF_NOW))!.status, 404);
  const csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(full)![1]!;
  assert.equal((await customerRoute(req('/close', 'csrf=' + csrf, cookie), env, f.port, STAFF_NOW))!.status, 303);
  assert.ok(!(await (await customerRoute(req('', undefined, cookie), env, f.port, STAFF_NOW))!.text()).includes('private-contact'));
  // Retry same provider key after a lost response: the body is identical while
  // DB/outbox store only opaque issuance IDs and hashes, not URLs or tokens.
  const outbox = new Outbox(f.port); const mail = { id: 'future-approval-mail', inquiryId: 'PAY-SAMPLE', eventKey: 'future-approval', recipientKey: 'customer:PAY-SAMPLE', template: 'future-approval', payload: { fullIssuance: row.id } };
  await f.port.batch([outbox.enqueueStatement(mail, STAFF_NOW)]);
  const sent: { key: string; link: string }[] = [];
  for (const now of [STAFF_NOW, STAFF_NOW + 60000]) {
    const pending = (await outbox.byEvent(mail.eventKey, mail.recipientKey))!;
    await dispatchMail(outbox, pending, now, async () => true, { available: true, send: async (message, options) => {
      const metadata: { fullIssuance: string } = JSON.parse(message.payload_json);
      sent.push({ key: options.idempotencyKey, link: await reconstructCustomerLink(f.port, CUSTOMER_SECRET, metadata.fullIssuance, now) }); return { kind: 'transient', code: 'provider-timeout' };
    } }, () => now);
  }
  assert.equal(sent.length, 2); assert.deepEqual(sent[0], sent[1]);
  const stored = JSON.stringify(f.db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table'").all().map(item => f.db.prepare(`SELECT * FROM ${item.name}`).all()));
  assert.ok(!stored.includes(token) && !stored.includes(url) && !stored.includes(sent[0]!.link));
  assert.equal((await post('PAY-SAMPLE', { action: 'revoke', scope: 'full-record', operation: crypto.randomUUID() }))!.status, 200);
  await assert.rejects(() => reconstructCustomerLink(f.port, CUSTOMER_SECRET, row.id, STAFF_NOW));
  const cooper = await f.login(staffEnv.GOOGLE_COOPER_SUBJECT);
  const cooperRequest = new Request('https://preview.invalid/guide/requests/TRIP-SAMPLE/access', { method: 'POST', headers: { Cookie: cooper.cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: cooper.csrf, action: 'reissue', scope: 'full-record', operation: crypto.randomUUID() }) });
  assert.equal((await workspaceRoute(cooperRequest, env, f.deps))!.status, 200);
  const removedKey = { ...env, CUSTOMER_ACCESS_SECRET: '' };
  const controls = await workspaceRoute(staffRequest('/guide/requests/PAY-SAMPLE', cooper.cookie), removedKey, f.deps);
  const controlsBody = await controls!.text(); assert.match(controlsBody, /Revoke full-record access/); assert.ok(!controlsBody.includes('Reissue full-record link'));
  const revokeNoKey = new Request('https://preview.invalid/guide/requests/TRIP-SAMPLE/access', { method: 'POST', headers: { Cookie: cooper.cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: cooper.csrf, action: 'revoke', scope: 'full-record', operation: crypto.randomUUID() }) });
  assert.equal((await workspaceRoute(revokeNoKey, removedKey, f.deps))!.status, 200);
});

test('separate full/payment cookies, deadline boundaries, reissue and state revocation', async t => {
  const f = await staffFixture(); t.after(f.close); await seedCustomerAccess(f.port, STAFF_NOW);
  const issue = (scope: 'full-record' | 'payment-only', now = STAFF_NOW) => issueCustomerLink(f.port, CUSTOMER_SECRET, 'PAY-SAMPLE', scope, crypto.randomUUID(), now, 'owner-fixture');
  const full = await issue('full-record'); const payment = await issue('payment-only');
  const ft = full.split('#')[1]!; const pt = payment.split('#')[1]!; assert.notEqual(ft, pt);
  await assert.rejects(() => exchangeCustomerLink(f.port, ft, 'PAY-SAMPLE', 'payment-only', STAFF_NOW));
  await assert.rejects(() => exchangeCustomerLink(f.port, pt, 'TRIP-SAMPLE', 'payment-only', STAFF_NOW));
  const fs = await exchangeCustomerLink(f.port, ft, 'PAY-SAMPLE', 'full-record', STAFF_NOW);
  const ps = await exchangeCustomerLink(f.port, pt, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + FULL_AGE + 1);
  assert.equal(await customerSession(f.port, fs.token, 'PAY-SAMPLE', 'full-record', STAFF_NOW + FULL_AGE), null);
  assert.ok(await customerSession(f.port, ps.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + FULL_AGE + 2));
  const renewed = await issue('full-record', STAFF_NOW + 2 * FULL_AGE);
  const rs = await exchangeCustomerLink(f.port, renewed.split('#')[1]!, 'PAY-SAMPLE', 'full-record', STAFF_NOW + 2 * FULL_AGE);
  assert.ok(await customerSession(f.port, rs.token, 'PAY-SAMPLE', 'full-record', STAFF_NOW + 3 * FULL_AGE - 1));
  assert.equal(await customerSession(f.port, rs.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 3 * FULL_AGE - 1), null);
  await assert.rejects(() => exchangeCustomerLink(f.port, pt, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 3 * FULL_AGE));
  await assert.rejects(() => issue('payment-only', STAFF_NOW + 3 * FULL_AGE));
  const env = { ...staffEnv, CUSTOMER_ACCESS_SECRET: CUSTOMER_SECRET };
  const paymentPage = await customerRoute(new Request('https://preview.invalid/private/payment/PAY-SAMPLE', { headers: { Cookie: `${customerCookieName('payment-only')}=${ps.token}` } }), env, f.port, STAFF_NOW + FULL_AGE + 2);
  const html = await paymentPage!.text(); assert.match(html, /Your deposit summary/); assert.match(html, /\$500.00/);
  for (const hidden of ['private-contact', 'CUSTOMER-NOTES', 'STAFF-ONLY', 'NOT-FOR-GUEST', 'Sample Angler', '903-555', 'sample-payment', 'pay-request']) assert.ok(!html.includes(hidden), hidden);
  for (const state of ['confirmed', 'cancelled', 'expired-unpaid', 'requested', 'preparing-approval']) {
    await f.port.prepare('UPDATE inquiries SET business_state = ? WHERE id = ?').bind(state, 'PAY-SAMPLE').run();
    assert.equal(await customerSession(f.port, ps.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + FULL_AGE + 2), null);
  }
  await f.port.prepare("UPDATE inquiries SET business_state = 'awaiting-deposit' WHERE id = 'PAY-SAMPLE'").run();
  const reissued = await issue('payment-only', STAFF_NOW + 2 * FULL_AGE);
  await assert.rejects(() => exchangeCustomerLink(f.port, pt, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 2 * FULL_AGE));
  const next = await exchangeCustomerLink(f.port, reissued.split('#')[1]!, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 2 * FULL_AGE);
  assert.equal(next.expires, STAFF_NOW + 3 * FULL_AGE);
  await revokeCustomerLinks(f.port, 'PAY-SAMPLE', 'payment-only', 'owner-fixture', STAFF_NOW + 2 * FULL_AGE, crypto.randomUUID());
  assert.equal(await customerSession(f.port, next.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 2 * FULL_AGE), null);
});


test('only authenticated payment forms allow the exact Stripe checkout destination; other routes and errors stay self-only', async t => {
  const f = await staffFixture(); t.after(f.close); await seedCustomerAccess(f.port, STAFF_NOW);
  const env = { ...STRIPE_ENV, CUSTOMER_ACCESS_SECRET: CUSTOMER_SECRET };
  const csp = (response: Response) => response.headers.get('Content-Security-Policy') ?? '';
  for (const scope of ['payment-only', 'full-record'] as const) {
    const path = '/private/' + (scope === 'payment-only' ? 'payment' : 'full') + '/PAY-SAMPLE';
    const issued = await issueCustomerLink(f.port, CUSTOMER_SECRET, 'PAY-SAMPLE', scope, crypto.randomUUID(), STAFF_NOW, 'owner-fixture');
    const session = await exchangeCustomerLink(f.port, issued.split('#')[1]!, 'PAY-SAMPLE', scope, STAFF_NOW);
    const request = new Request('https://preview.invalid' + path, { headers: { Cookie: customerCookieName(scope) + '=' + session.token } });
    const page = secureResponse((await customerRoute(request, env, f.port, STAFF_NOW))!, request);
    assert.equal(csp(page).includes("form-action 'self' https://checkout.stripe.com"), scope === 'payment-only');
    assert.equal(page.headers.get('X-Internal-Stripe-Checkout'), null);
    assert.equal(csp(page).includes('*'), false);
    const disabled = secureResponse((await customerRoute(request, { ...env, STRIPE_SANDBOX_ENABLED: 'false' }, f.port, STAFF_NOW))!, request);
    assert.ok(csp(disabled).endsWith("form-action 'self'"));
  }
  for (const path of ['/private/payment/DOES-NOT-EXIST', '/private/payment/PAY-SAMPLE', '/private/full/PAY-SAMPLE']) {
    const request = new Request('https://preview.invalid' + path);
    const page = secureResponse((await customerRoute(request, env, f.port, STAFF_NOW))!, request);
    assert.ok(csp(page).endsWith("form-action 'self'"));
  }
  for (const path of ['/', '/guide', '/private/full/PAY-SAMPLE', '/missing', '/private/payment/PAY-SAMPLE/unknown']) {
    const request = new Request('https://preview.invalid' + path);
    for (const status of [200, 404, 503]) {
      const response = secureResponse(new Response('fixture', { status, headers: { 'X-Internal-Stripe-Checkout': 'allowed' } }), request);
      assert.ok(csp(response).endsWith("form-action 'self'"));
      assert.equal(response.headers.get('X-Internal-Stripe-Checkout'), null);
    }
  }
  const payRequest = new Request('https://preview.invalid/private/payment/PAY-SAMPLE/pay', { method: 'POST' });
  for (const location of ['https://checkout.stripe.com/c/pay/synthetic', 'https://evil.invalid/', 'https://checkout.stripe.com.evil.invalid/',
    'https://user:pass@checkout.stripe.com/c/pay/synthetic']) {
    const response = secureResponse(new Response(null, { status: 303,
      headers: { 'X-Internal-Stripe-Checkout': 'allowed', Location: location } }), payRequest);
    assert.equal(csp(response).endsWith("form-action 'self' https://checkout.stripe.com"), location === 'https://checkout.stripe.com/c/pay/synthetic');
    assert.equal(response.headers.get('X-Internal-Stripe-Checkout'), null);
  }
  const paymentRequest = new Request('https://preview.invalid/private/payment/PAY-SAMPLE');
  for (const status of [400, 404, 409, 503]) assert.ok(csp(secureResponse(new Response(null, { status,
    headers: { 'X-Internal-Stripe-Checkout': 'allowed' } }), paymentRequest)).endsWith("form-action 'self'"));
});
