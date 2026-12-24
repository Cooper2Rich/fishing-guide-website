import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { customerIssueStatements, issueCustomerLink, reconstructCustomerLink, revokeCustomerLinks, exchangeCustomerLink, customerSession, FULL_AGE, approvedAccess } from '../src/customer-access.ts';
import { customerRoute, customerCookieName } from '../src/customer-http.ts';
import { seedCustomerAccess, CUSTOMER_SECRET } from './customer-fixture.ts';
import { STAFF_NOW, staffEnv } from './staff-fixture.ts';

test('real isolated D1 scope binding, hash-only durable retry, expiry/revoke/reissue races and immutable business data', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await localD1(t); const db = platform.env.DB; const port = atomicDatabaseForD1(db);

  for (const [id, role] of [['owner-fixture', 'tyson'], ['admin-fixture', 'cooper']]) await db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES (?,?,?,?)').bind(id!, `synthetic-${role}`, role!, STAFF_NOW).run();
  await seedCustomerAccess(port, STAFF_NOW);
  const env = { ...staffEnv, CUSTOMER_ACCESS_SECRET: CUSTOMER_SECRET };
  const snapshot = async () => JSON.stringify(await Promise.all(['inquiries', 'approvals', 'quotes', 'payments', 'calendar_allocations', 'checkout_attempts', 'outbox'].map(async table => (await db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results)));
  const businessBefore = await snapshot();
  const issue = (id: string, scope: 'full-record' | 'payment-only', now = STAFF_NOW, operation = crypto.randomUUID()) => issueCustomerLink(port, CUSTOMER_SECRET, id, scope, operation, now, 'owner-fixture');
  // Even a revoke made before the first issuance must remain a durable no-op
  // on replay; otherwise a delayed retry could revoke newly issued access.
  const emptyRevoke = crypto.randomUUID(); const firstOperation = crypto.randomUUID();
  await revokeCustomerLinks(port, 'TRIP-SAMPLE', 'full-record', 'owner-fixture', STAFF_NOW, emptyRevoke);
  const firstAfterRevoke = await issue('TRIP-SAMPLE', 'full-record', STAFF_NOW, firstOperation);
  await revokeCustomerLinks(port, 'TRIP-SAMPLE', 'full-record', 'owner-fixture', STAFF_NOW, emptyRevoke);
  assert.equal(await issue('TRIP-SAMPLE', 'full-record', STAFF_NOW, firstOperation), firstAfterRevoke);
  const operation = crypto.randomUUID(); const full = await issue('PAY-SAMPLE', 'full-record', STAFF_NOW, operation); const pay = await issue('PAY-SAMPLE', 'payment-only');
  assert.equal(await issue('PAY-SAMPLE', 'full-record', STAFF_NOW, operation), full);
  assert.match(full.split('#')[1]!, /^[a-f0-9]{64}$/); assert.notEqual(full.split('#')[1], pay.split('#')[1]);
  const stored = (await db.prepare('SELECT p.*,l.nonce,l.id FROM private_access p JOIN customer_link_issuances l ON p.token_hash = l.token_hash').all()).results;
  assert.ok(!JSON.stringify(stored).includes(full.split('#')[1]!) && !JSON.stringify(stored).includes(pay.split('#')[1]!));
  for (const id of ['PAGE-01', 'REC-SAMPLE', 'DOES-NOT-EXIST']) await assert.rejects(() => issue(id, 'full-record'));
  await assert.rejects(() => issue('TRIP-SAMPLE', 'payment-only'));
  await assert.rejects(() => exchangeCustomerLink(port, full.split('#')[1]!, 'PAY-SAMPLE', 'payment-only', STAFF_NOW));
  await assert.rejects(() => exchangeCustomerLink(port, pay.split('#')[1]!, 'DOES-NOT-EXIST', 'payment-only', STAFF_NOW));
  const post = (id: string, token: string) => customerRoute(new Request(`https://preview.invalid/private/payment/${id}/exchange`, { method: 'POST', headers: { Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ capability: token }) }), env, port, STAFF_NOW);
  const absent = (await post('DOES-NOT-EXIST', pay.split('#')[1]!))!; const mismatch = (await post('TRIP-SAMPLE', pay.split('#')[1]!))!;
  assert.equal(absent.status, mismatch.status);
  assert.equal((await absent.text()).replaceAll('DOES-NOT-EXIST', 'ID'), (await mismatch.text()).replaceAll('TRIP-SAMPLE', 'ID'));
  const fs = await exchangeCustomerLink(port, full.split('#')[1]!, 'PAY-SAMPLE', 'full-record', STAFF_NOW);
  for (let index = 0; index < 12; index++) await exchangeCustomerLink(port, full.split('#')[1]!, 'PAY-SAMPLE', 'full-record', STAFF_NOW + index);
  assert.equal((await db.prepare('SELECT count(*) n FROM customer_sessions').first<{ n: number }>())!.n, 5);
  await db.prepare('UPDATE customer_sessions SET revoked_at = ?').bind(STAFF_NOW + 20).run();
  await exchangeCustomerLink(port, full.split('#')[1]!, 'PAY-SAMPLE', 'full-record', STAFF_NOW + 21);
  assert.equal((await db.prepare('SELECT count(*) n FROM customer_sessions').first<{ n: number }>())!.n, 1);
  const ps = await exchangeCustomerLink(port, pay.split('#')[1]!, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + FULL_AGE);
  assert.equal(await customerSession(port, fs.token, 'PAY-SAMPLE', 'full-record', STAFF_NOW + FULL_AGE), null);
  assert.ok(await customerSession(port, ps.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + FULL_AGE + 1));
  const beforeGets = JSON.stringify(await Promise.all(['private_access', 'customer_sessions', 'audit_entries'].map(async table => (await db.prepare(`SELECT * FROM ${table}`).all()).results)));
  const request = new Request('https://preview.invalid/private/payment/PAY-SAMPLE', { headers: { Cookie: `${customerCookieName('payment-only')}=${ps.token}` } });
  const html = await (await customerRoute(request, env, port, STAFF_NOW + FULL_AGE + 1))!.text();
  assert.match(html, /Your deposit summary/); for (const privateValue of ['private-contact', 'CUSTOMER-NOTES', 'STAFF-ONLY', 'NOT-FOR-GUEST', 'Sample Angler', 'pay-request']) assert.ok(!html.includes(privateValue), privateValue);
  for (const path of ['/private/full/PAY-SAMPLE', '/private/payment/PAY-SAMPLE/exchange', '/private/payment/PAY-SAMPLE/close']) await customerRoute(new Request('https://preview.invalid' + path), env, port, STAFF_NOW);
  assert.equal(JSON.stringify(await Promise.all(['private_access', 'customer_sessions', 'audit_entries'].map(async table => (await db.prepare(`SELECT * FROM ${table}`).all()).results))), beforeGets);
  const reissued = await issue('PAY-SAMPLE', 'payment-only', STAFF_NOW + 2 * FULL_AGE);
  assert.equal(await customerSession(port, ps.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 2 * FULL_AGE), null);
  const renewed = await exchangeCustomerLink(port, reissued.split('#')[1]!, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 2 * FULL_AGE);
  assert.equal(renewed.expires, STAFF_NOW + 3 * FULL_AGE);
  await assert.rejects(() => exchangeCustomerLink(port, reissued.split('#')[1]!, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 3 * FULL_AGE));
  await assert.rejects(() => issue('PAY-SAMPLE', 'payment-only', STAFF_NOW + 3 * FULL_AGE));
  await revokeCustomerLinks(port, 'PAY-SAMPLE', 'payment-only', 'admin-fixture', STAFF_NOW + 2 * FULL_AGE, crypto.randomUUID());
  assert.equal(await customerSession(port, renewed.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW + 2 * FULL_AGE), null);
  const active = await issue('PAY-SAMPLE', 'payment-only'); const activeSession = await exchangeCustomerLink(port, active.split('#')[1]!, 'PAY-SAMPLE', 'payment-only', STAFF_NOW);
  assert.equal(await snapshot(), businessBefore);
  const revokeOperation = crypto.randomUUID();
  await revokeCustomerLinks(port, 'PAY-SAMPLE', 'full-record', 'owner-fixture', STAFF_NOW, revokeOperation);
  const newerFull = await issue('PAY-SAMPLE', 'full-record');
  await revokeCustomerLinks(port, 'PAY-SAMPLE', 'full-record', 'owner-fixture', STAFF_NOW, revokeOperation);
  const newerSession = await exchangeCustomerLink(port, newerFull.split('#')[1]!, 'PAY-SAMPLE', 'full-record', STAFF_NOW);
  assert.ok(await customerSession(port, newerSession.token, 'PAY-SAMPLE', 'full-record', STAFF_NOW));
  await assert.rejects(() => revokeCustomerLinks(port, 'PAY-SAMPLE', 'payment-only', 'owner-fixture', STAFF_NOW, revokeOperation));
  await assert.rejects(() => revokeCustomerLinks(port, 'PAY-SAMPLE', 'full-record', 'admin-fixture', STAFF_NOW, revokeOperation));
  await assert.rejects(() => issue('PAY-SAMPLE', 'full-record', STAFF_NOW, revokeOperation));
  await assert.rejects(() => issueCustomerLink(port, CUSTOMER_SECRET, 'PAY-SAMPLE', 'full-record', operation, STAFF_NOW, 'admin-fixture'));
  const enabledApproval = (await approvedAccess(port, 'PAY-SAMPLE'))!;
  const disabledIssue = await customerIssueStatements(port, CUSTOMER_SECRET, enabledApproval.approval, 'full-record', crypto.randomUUID(), STAFF_NOW, 'admin-fixture');
  await db.prepare("UPDATE administrators SET enabled = 0 WHERE id = 'admin-fixture'").run();
  await port.batch(disabledIssue.statements);
  await assert.rejects(() => reconstructCustomerLink(port, CUSTOMER_SECRET, disabledIssue.id, STAFF_NOW));
  await db.prepare("UPDATE administrators SET enabled = 1 WHERE id = 'admin-fixture'").run();
  for (const state of ['cancelled', 'confirmed', 'expired-unpaid', 'requested']) {
    await db.prepare('UPDATE inquiries SET business_state = ? WHERE id = ?').bind(state, 'PAY-SAMPLE').run();
    assert.equal(await customerSession(port, activeSession.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW), null);
    await assert.rejects(() => issue('PAY-SAMPLE', 'payment-only'));
    if (state === 'requested') await assert.rejects(() => issue('PAY-SAMPLE', 'full-record'));
    else assert.ok(await issue('PAY-SAMPLE', 'full-record'));
  }
  await db.prepare("UPDATE inquiries SET business_state = 'preparing-approval' WHERE id = 'PAY-SAMPLE'").run();
  await assert.rejects(() => issue('PAY-SAMPLE', 'full-record'));
  await db.prepare("UPDATE inquiries SET business_state = 'awaiting-deposit' WHERE id = 'PAY-SAMPLE'").run();
  // A stale prepared issuance after a payment/state transition cannot mutate
  // capabilities or revoke the last legitimate link.
  const approved = (await approvedAccess(port, 'PAY-SAMPLE'))!;
  const prepared = await customerIssueStatements(port, CUSTOMER_SECRET, approved.approval, 'payment-only', crypto.randomUUID(), STAFF_NOW, 'owner-fixture');
  await db.prepare("UPDATE inquiries SET business_state = 'cancelled' WHERE id = 'PAY-SAMPLE'").run();
  const count = await db.prepare('SELECT count(*) n FROM private_access').first(); await port.batch(prepared.statements);
  assert.deepEqual(await db.prepare('SELECT count(*) n FROM private_access').first(), count);
  await assert.rejects(() => reconstructCustomerLink(port, CUSTOMER_SECRET, prepared.id, STAFF_NOW));
  await db.prepare("UPDATE inquiries SET business_state = 'awaiting-deposit' WHERE id = 'PAY-SAMPLE'").run();
  await db.prepare("INSERT INTO payments(id,inquiry_id,provider,environment,operation_key,kind,amount_cents,currency,state,occurred_at,received_at) VALUES ('paid','PAY-SAMPLE','manual','preview','paid','deposit',7500,'USD','succeeded',?,?)").bind(STAFF_NOW, STAFF_NOW).run();
  assert.equal(await customerSession(port, activeSession.token, 'PAY-SAMPLE', 'payment-only', STAFF_NOW), null);
  await assert.rejects(() => issue('PAY-SAMPLE', 'payment-only'));
  // A late audit failure must roll back issuance AND revocation in real D1.
  await db.prepare("CREATE TRIGGER access_audit_failure BEFORE INSERT ON audit_entries WHEN NEW.action = 'customer-access.reissue' BEGIN SELECT RAISE(ABORT,'synthetic access audit failure'); END").run();
  const fullBefore = JSON.stringify((await db.prepare("SELECT * FROM private_access WHERE scope = 'full-record'").all()).results);
  await assert.rejects(() => issue('PAY-SAMPLE', 'full-record'));
  assert.equal(JSON.stringify((await db.prepare("SELECT * FROM private_access WHERE scope = 'full-record'").all()).results), fullBefore);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
