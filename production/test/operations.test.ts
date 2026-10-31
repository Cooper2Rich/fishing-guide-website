import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Capacity, capacityStatus, DAY, HOUR, privateIpHourDigest, reserveCapacity, SubmissionQuota } from '../src/storage/capacity.ts';
import { appendMail, dispatchMail, nextRetry, Outbox, ProviderRecovery } from '../src/storage/outbox.ts';
import type { BudgetRow, OutboxRow, ProviderEventRow } from '../src/storage/records.ts';
import { fixture, raceBatches } from './sqlite-fixture.ts';

const NOW = Date.UTC(2026, 9, 19, 12);
const HASH = 'a'.repeat(64);
function budget(id = 'request-budget', patch: Partial<BudgetRow> = {}): BudgetRow {
  return { id, resource: 'requests', window_start_at: NOW, window_end_at: NOW + DAY, measured_at: NOW,
    fresh_until_at: NOW + HOUR, used: 0, reserved: 0, limit_units: 100, backup_headroom: 10, state: 'fresh', version: 1, ...patch };
}
const intent = { id: 'mail-1', inquiryId: null, eventKey: 'request:1:received', recipientKey: 'tyson',
  template: 'staff-alert', payload: { reference: 'REF-1' } } as const;
async function message(f: ReturnType<typeof fixture>): Promise<OutboxRow> {
  await appendMail(f.port, intent, NOW);
  const row = await new Outbox(f.port).byEvent(intent.eventKey, 'tyson'); assert.ok(row); return row;
}
function fileFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'tyson-operations-'));
  const path = join(directory, 'race.sqlite'); const f = fixture(path);
  return { ...f, path, dispose: () => { f.close(); rmSync(directory, { recursive: true }); } };
}

test('event/recipient intent dedupe ignores changed templates and preserves original delivery payload', async t => {
  const f = fixture(); t.after(f.close); const row = await message(f);
  await appendMail(f.port, { ...intent, id: 'mail-2', template: 'changed', payload: { reference: 'REPLACEMENT' } }, NOW + 1);
  const actual = await new Outbox(f.port).byEvent(intent.eventKey, 'tyson');
  assert.deepEqual(actual, row);
  await appendMail(f.port, { ...intent, id: 'mail-3', recipientKey: 'approved-customer' }, NOW);
  assert.equal(f.db.prepare('SELECT count(*) n FROM outbox').get()?.n, 2);
});

test('outbox leases fence racing consumers, sent differs from delivered, and webhook retries are idempotent', async t => {
  const f = fixture(); t.after(f.close); const outbox = new Outbox(f.port); const row = await message(f);
  const claims = await Promise.all([outbox.claim(row, NOW), outbox.claim(row, NOW)]);
  assert.equal(claims.filter(Boolean).length, 1); const claim = claims.find(Boolean); assert.ok(claim);
  assert.equal(await outbox.complete(claim, NOW, { kind: 'sent', messageId: 'provider-fixture' }), true);
  assert.equal(await outbox.complete(claim, NOW, { kind: 'permanent' }), false);
  assert.equal((await outbox.byEvent(intent.eventKey, 'tyson'))?.state, 'sent');
  assert.equal(await outbox.delivery('provider-fixture', 'delivered', NOW + 1), true);
  assert.equal(await outbox.delivery('provider-fixture', 'bounced', NOW + 2), false);
  assert.equal((await outbox.byEvent(intent.eventKey, 'tyson'))?.state, 'delivered');
});

test('transient schedule is 1/5/15/60 then hourly, unavailable transport sends nothing, and exceptions survive 24h', async t => {
  const f = fixture(); t.after(f.close); const outbox = new Outbox(f.port); let row = await message(f); let now = NOW;
  let sends = 0; let validations = 0;
  const unavailable = { available: false, send: async () => { sends++; return { kind: 'sent' as const, messageId: 'never' }; } };
  for (const minutes of [1, 5, 15, 60, 60, 60]) {
    assert.equal(await dispatchMail(outbox, row, now, async () => { validations++; return true; }, unavailable, () => 0), true);
    const next = await outbox.byEvent(intent.eventKey, 'tyson'); assert.ok(next);
    assert.equal(next.next_attempt_at, now + minutes * 60000); assert.equal(next.state, 'pending');
    assert.equal(next.exception_code, 'provider-unavailable'); assert.equal(next.provider_message_id, null);
    now = next.next_attempt_at; row = next;
  }
  assert.equal(sends, 0); assert.equal(validations, 6);
  assert.equal(nextRetry(1, NOW, NOW + 60000), NOW + 60000);
  assert.equal(nextRetry(1, NOW + DAY, NOW + DAY), null);
  await outbox.exhaustStatement(NOW + DAY + 1).run();
  assert.equal((await outbox.exceptions())[0]?.exception_code, 'retry-exhausted');
  assert.equal((await outbox.due(NOW + 2 * DAY)).length, 0);
  const event: ProviderEventRow = { id: 'financial-event', provider: 'stripe', environment: 'preview', provider_event_id: 'evt-1',
    event_type: 'payment.succeeded', payload_hash: HASH, state: 'processing', occurred_at: NOW, received_at: NOW,
    processed_at: null, attempts: 10, next_attempt_at: NOW, exception_code: null };
  await f.repositories.records('provider_events').insert(event);
  const recovery = new ProviderRecovery(f.port);
  assert.equal(await recovery.fail(event, NOW + DAY), true);
  assert.equal(await recovery.fail(event, NOW + DAY), false);
  assert.equal((await recovery.exceptions())[0]?.exception_code, 'reconcile-required');
  assert.equal((await recovery.exceptions())[0]?.next_attempt_at, null);
  assert.equal((await recovery.exceptions())[0]?.state, 'failed');
});

test('every retry revalidates business state; permanent errors, bounces and lost-lease outcomes remain explicit', async t => {
  const f = fixture(); t.after(f.close); const outbox = new Outbox(f.port); const row = await message(f);
  let sends = 0;
  await dispatchMail(outbox, row, NOW, async () => false,
    { available: true, send: async () => { sends++; return { kind: 'permanent' }; } }, () => 0);
  assert.equal(sends, 0); assert.equal((await outbox.byEvent(intent.eventKey, 'tyson'))?.state, 'suppressed');
  await appendMail(f.port, { ...intent, id: 'permanent', eventKey: 'permanent' }, NOW);
  const permanent = await outbox.byEvent('permanent', 'tyson'); assert.ok(permanent);
  await dispatchMail(outbox, permanent, NOW, async () => true,
    { available: true, send: async () => ({ kind: 'permanent' }) }, () => 0);
  assert.equal((await outbox.exceptions())[0]?.exception_code, 'provider-permanent');
  await appendMail(f.port, { ...intent, id: 'lost', eventKey: 'lost' }, NOW);
  const lost = await outbox.byEvent('lost', 'tyson'); assert.ok(lost);
  const oldClaim = await outbox.claim(lost, NOW); assert.ok(oldClaim);
  assert.equal(await outbox.complete(oldClaim, NOW + 60000, { kind: 'sent', messageId: 'late' }), false);
  const abandoned = await outbox.byEvent('lost', 'tyson'); assert.ok(abandoned);
  const recovered = await outbox.claim(abandoned, NOW + 60000); assert.ok(recovered);
  assert.equal(recovered.attempts, 2);
  assert.equal(await outbox.complete(recovered, NOW + 60000, { kind: 'sent', messageId: 'recovered' }), true);
  assert.equal(await outbox.delivery('recovered', 'bounced', NOW + 60001), true);
  assert.ok((await outbox.exceptions()).some(row => row.exception_code === 'delivery-bounced'));
});

test('policies and SQL agree at warn/pause boundaries for requests, D1, Resend daily/monthly, storage and Class A', async t => {
  const f = fixture(); t.after(f.close);
  const cases: { row: BudgetRow; warning: number; pause: number }[] = [
    ...(['requests', 'd1-reads', 'd1-writes'] as const).map(resource => ({ row: budget(resource, { resource, backup_headroom: 0 }), warning: 50, pause: 75 })),
    { row: budget('daily-mail', { resource: 'resend', backup_headroom: 0, limit_units: 200 }), warning: 50, pause: 75 },
    { row: budget('monthly-mail', { resource: 'resend', backup_headroom: 0, limit_units: 3000, window_start_at: NOW - DAY,
      window_end_at: NOW + 29 * DAY }), warning: 1500, pause: 2250 },
    { row: budget('storage', { resource: 'd1-storage', backup_headroom: 0, limit_units: 500000000 }), warning: 150000000, pause: 200000000 },
    { row: budget('r2', { resource: 'r2-storage', backup_headroom: 1, limit_units: 10000000000 }), warning: 3000000000, pause: 6000000000 },
    { row: budget('class-a', { resource: 'r2-class-a', backup_headroom: 0, limit_units: 1000 }), warning: 50, pause: 101 },
  ];
  const capacity = new Capacity(f.port);
  for (const { row, warning, pause } of cases) {
    const headroom = Math.max(row.backup_headroom,row.resource==='r2-storage'?2097152:row.resource==='r2-class-a'?2:0);
    assert.equal(capacityStatus({ ...row, used: warning - headroom - 1 }, NOW).level, 'ready', row.id);
    assert.equal(capacityStatus({ ...row, used: warning - headroom }, NOW).level, 'warning', row.id);
    assert.equal(capacityStatus({ ...row, used: pause - headroom }, NOW).level, 'paused', row.id);
    await f.repositories.records('usage_budgets').insert({ ...row, used: pause - headroom - 2 });
    await f.port.batch(capacity.reserveStatements(`allowed-${row.id}`, 'new-work', [{ budgetId: row.id, units: 1 }], NOW, NOW + HOUR));
    await assert.rejects(() => f.port.batch(capacity.reserveStatements(`paused-${row.id}`, 'new-work', [{ budgetId: row.id, units: 1 }], NOW, NOW + HOUR)), /capacity/);
  }
});

test('unknown/stale/expired/paused usage fails affected work, with fallback; existing work uses protected headroom', async t => {
  const f = fixture(); t.after(f.close); const capacity = new Capacity(f.port);
  const patches: Partial<BudgetRow>[] = [{ state: 'unknown' }, { state: 'stale' }, { state: 'paused' },
    { fresh_until_at: NOW - 1 }, { measured_at: NOW + 1 }, { window_end_at: NOW }, { measured_at: NOW - 300001 }];
  assert.equal(capacityStatus(null, NOW).phone.href, 'tel:+19032863878');
  for (let index = 0; index < patches.length; index++) {
    const row = budget(`unavailable-${index}`, { ...patches[index], window_start_at: NOW - index - 1 });
    await f.repositories.records('usage_budgets').insert(row);
    assert.equal(capacityStatus(row, NOW).level, 'unavailable');
    for (const purpose of ['new-work', 'existing-work'] as const) {
      await assert.rejects(() => f.port.batch(capacity.reserveStatements(`${purpose}-${index}`, purpose,
        [{ budgetId: row.id, units: 1 }], NOW, NOW + HOUR)), /capacity/);
    }
  }
  await f.repositories.records('usage_budgets').insert(budget('priority', { used: 65 }));
  await assert.rejects(() => reserveCapacity(f.port, 'new', 'new-work', [{ budgetId: 'priority', units: 1 }], NOW, NOW + HOUR), /capacity/);
  await reserveCapacity(f.port, 'existing', 'existing-work', [{ budgetId: 'priority', units: 35 }], NOW, NOW + HOUR);
  await assert.rejects(() => reserveCapacity(f.port, 'overflow', 'existing-work', [{ budgetId: 'priority', units: 1 }], NOW, NOW + HOUR), /capacity/);
  // An unavailable email budget does not pause unrelated measured request work.
  await f.repositories.records('usage_budgets').insert(budget('unaffected', { window_start_at: NOW - 20 }));
  await reserveCapacity(f.port, 'unaffected', 'new-work', [{ budgetId: 'unaffected', units: 1 }], NOW, NOW + HOUR);
  await f.repositories.records('usage_budgets').insert(budget('reset', { window_start_at: NOW - 30, used: 74, backup_headroom: 0 }));
  await assert.rejects(() => reserveCapacity(f.port, 'reset-denied', 'new-work', [{ budgetId: 'reset', units: 1 }], NOW, NOW + HOUR), /capacity/);
  assert.equal((await capacity.measurementStatement('reset', 1, 0, NOW, NOW + 300000).run()).meta.changes, 1);
  await reserveCapacity(f.port, 'reset-accepted', 'new-work', [{ budgetId: 'reset', units: 1 }], NOW, NOW + HOUR);
  assert.equal((await capacity.measurementStatement('reset', 2, 99, NOW, NOW + 300000).run()).meta.changes, 0);
  assert.equal((await f.repositories.records('usage_budgets').get({ id: 'reset' }))?.reserved, 1);
  await f.repositories.records('usage_budgets').insert(budget('existing-storage', { resource: 'd1-storage', used: 200000000,
    limit_units: 500000000, backup_headroom: 0 }));
  await reserveCapacity(f.port, 'existing-growth', 'existing-work', [{ budgetId: 'existing-storage', units: 1 }], NOW, NOW + HOUR);
});

test('multi-resource admission rolls back entirely, reserve retries dedupe, finish CAS settles/releases only once', async t => {
  const f = fixture(); t.after(f.close); const capacity = new Capacity(f.port);
  await f.repositories.records('usage_budgets').insert(budget('requests'));
  await f.repositories.records('usage_budgets').insert(budget('email', { resource: 'resend', used: 74, backup_headroom: 0 }));
  await assert.rejects(() => reserveCapacity(f.port, 'atomic', 'new-work', [{ budgetId: 'requests', units: 5 },
    { budgetId: 'email', units: 1 }], NOW, NOW + HOUR), /capacity/);
  assert.equal((await f.repositories.records('usage_budgets').get({ id: 'requests' }))?.reserved, 0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM budget_reservations').get()?.n, 0);
  await Promise.all(Array.from({ length: 4 }, () => reserveCapacity(f.port, 'same', 'new-work', [{ budgetId: 'requests', units: 5 }], NOW, NOW + HOUR)));
  assert.equal((await f.repositories.records('usage_budgets').get({ id: 'requests' }))?.reserved, 5);
  await Promise.all([capacity.finishStatement('same', 'requests', 'settled').run(), capacity.finishStatement('same', 'requests', 'released').run()]);
  const row = await f.repositories.records('usage_budgets').get({ id: 'requests' });
  assert.equal(row?.used, 5); assert.equal(row?.reserved, 0);
  await reserveCapacity(f.port, 'release', 'existing-work', [{ budgetId: 'requests', units: 3 }], NOW, NOW + HOUR);
  assert.equal((await capacity.expired(NOW + HOUR))[0]?.operation_key, 'release');
  await capacity.finishStatement('release', 'requests', 'released').run();
  assert.equal((await f.repositories.records('usage_budgets').get({ id: 'requests' }))?.used, 5);
});

test('independent simultaneous SQLite transactions cannot oversubscribe or double-settle/release', async t => {
  const f = fileFixture(); t.after(f.dispose); const capacity = new Capacity(f.port);
  await f.repositories.records('usage_budgets').insert(budget('race', { used: 63, backup_headroom: 0 }));
  const results = await raceBatches(f.path, ['left', 'right'].map(operation => capacity.reserveStatements(operation, 'new-work',
    [{ budgetId: 'race', units: 10 }], NOW, NOW + HOUR)));
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.match(results.find(result => !result.ok)?.error ?? '', /capacity/);
  const reserved = f.db.prepare("SELECT operation_key FROM budget_reservations WHERE state = 'reserved'").get()?.operation_key;
  assert.equal(typeof reserved, 'string');
  const finishes = await raceBatches(f.path, ['settled', 'released'].map(state => [capacity.finishStatement(String(reserved), 'race', state as 'settled' | 'released')]));
  assert.ok(finishes.every(result => result.ok));
  const row = await f.repositories.records('usage_budgets').get({ id: 'race' }); assert.equal(row?.reserved, 0);
  const state = f.db.prepare('SELECT state FROM budget_reservations').get()?.state;
  assert.equal(row?.used, state === 'settled' ? 73 : 63);
  // Simultaneous duplicate intent reservations account exactly once.
  f.db.prepare('UPDATE usage_budgets SET used = 0 WHERE id = ?').run('race');
  const duplicate = capacity.reserveStatements('duplicate', 'new-work', [{ budgetId: 'race', units: 3 }], NOW, NOW + HOUR);
  assert.ok((await raceBatches(f.path, [duplicate, duplicate])).every(result => result.ok));
  assert.equal((await f.repositories.records('usage_budgets').get({ id: 'race' }))?.reserved, 3);
});

test('R2 total includes measured storage, backup headroom and media reservations; 2GB media/6GB total/Class A limits hold', async t => {
  const f = fixture(); t.after(f.close);
  await f.repositories.records('usage_budgets').insert(budget('r2', { resource: 'r2-storage', limit_units: 10000000000,
    used: 3000000000, backup_headroom: 1000000000 }));
  await reserveCapacity(f.port, 'media', 'new-work', [{ budgetId: 'r2', units: 1999999999, mediaUnits: 1999999999 }], NOW, NOW + HOUR);
  await assert.rejects(() => reserveCapacity(f.port, 'total-edge', 'new-work', [{ budgetId: 'r2', units: 1 }], NOW, NOW + HOUR), /capacity/);
  const capacity = new Capacity(f.port); await capacity.finishStatement('media', 'r2', 'released').run();
  f.db.prepare('UPDATE usage_budgets SET used = 0 WHERE id = ?').run('r2');
  await reserveCapacity(f.port, 'media-full', 'new-work', [{ budgetId: 'r2', units: 2000000000, mediaUnits: 2000000000 }], NOW, NOW + HOUR);
  await assert.rejects(() => reserveCapacity(f.port, 'media-over', 'new-work', [{ budgetId: 'r2', units: 1, mediaUnits: 1 }], NOW, NOW + HOUR), /media/);
  await reserveCapacity(f.port, 'backup', 'backup', [{ budgetId: 'r2', units: 1000000000 }], NOW, NOW + HOUR);
  await f.repositories.records('usage_budgets').insert(budget('no-backup', { resource: 'r2-storage', window_start_at: NOW - 1,
    limit_units: 6000000000, backup_headroom: 0 }));
  await assert.rejects(() => reserveCapacity(f.port, 'no-backup', 'new-work', [{ budgetId: 'no-backup', units: 1 }], NOW, NOW + HOUR), /capacity/);
});

test('distinct submission intents enforce IP10/hour/site50/day; accepted retries do not spend quota or duplicate mail', async t => {
  const f = fixture(); t.after(f.close); const quota = new SubmissionQuota(f.port); const outbox = new Outbox(f.port);
  const hash = (number: number) => number.toString(16).padStart(64, '0');
  const accept = async (number: number, ip = HASH) => f.port.batch([
    quota.acceptStatement(hash(number), `REF-${number}`, ip, NOW),
    outbox.enqueueStatement({ ...intent, id: `mail-${number}`, eventKey: `request:${hash(number)}` }, NOW),
  ]);
  for (let index = 1; index <= 10; index++) await accept(index);
  await accept(1); // Different retry data cannot rewrite accepted receipt or payload.
  assert.equal((await quota.accepted(hash(1)))?.reference, 'REF-1');
  assert.equal(f.db.prepare('SELECT count(*) n FROM outbox').get()?.n, 10);
  await assert.rejects(() => accept(11), /IP submission limit/);
  assert.equal(await quota.accepted(hash(11)), null);
  assert.equal(f.db.prepare('SELECT count(*) n FROM outbox').get()?.n, 10);
  for (let index = 11; index <= 50; index++) await accept(index, hash(1000 + Math.floor((index - 11) / 10)));
  await assert.rejects(() => accept(51, hash(9999)), /site submission limit/);
  assert.equal(f.db.prepare("SELECT count FROM submission_counters WHERE scope = 'site-day'").get()?.count, 50);
  await f.port.batch(quota.cleanupStatements(NOW + DAY));
  assert.equal(f.db.prepare('SELECT count(*) n FROM submission_counters').get()?.n, 0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM submission_receipts WHERE ip_hour_hash IS NOT NULL').get()?.n, 0);
  await f.port.batch([quota.acceptStatement(hash(1), 'SHOULD-NOT-CHANGE', hash(9999), NOW + DAY)]);
  assert.equal((await quota.accepted(hash(1)))?.reference, 'REF-1');
  assert.equal(f.db.prepare('SELECT count(*) n FROM submission_counters').get()?.n, 0);
  await f.port.batch([quota.acceptStatement(hash(51), 'NEXT-DAY', hash(9999), NOW + DAY)]);
  assert.equal(f.db.prepare("SELECT count FROM submission_counters WHERE scope = 'site-day'").get()?.count, 1);
});

test('simultaneous admission at IP boundary accepts only one and rolls back the losing receipt and outbox', async t => {
  const f = fileFixture(); t.after(f.dispose); const quota = new SubmissionQuota(f.port); const outbox = new Outbox(f.port);
  for (let index = 1; index <= 9; index++) await f.port.batch([quota.acceptStatement(index.toString(16).padStart(64, '0'), `REF-${index}`, HASH, NOW)]);
  const results = await raceBatches(f.path, [10, 11].map(index => [
    quota.acceptStatement(index.toString(16).padStart(64, '0'), `REF-${index}`, HASH, NOW),
    outbox.enqueueStatement({ ...intent, id: `mail-${index}`, eventKey: `request:${index}` }, NOW),
  ]));
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(f.db.prepare('SELECT count(*) n FROM submission_receipts').get()?.n, 10);
  assert.equal(f.db.prepare('SELECT count(*) n FROM outbox').get()?.n, 1);
  assert.equal(f.db.prepare("SELECT count FROM submission_counters WHERE scope = 'ip-hour'").get()?.count, 10);
});

test('private IP keys are deterministic within an hour and unlinkable across hours or secrets; bounded APIs reject malformed plans', async () => {
  const secret = new Uint8Array(32).fill(9);
  const first = await privateIpHourDigest('192.0.2.1', secret, NOW);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(first, await privateIpHourDigest('192.0.2.1', secret, NOW + 1));
  assert.notEqual(first, await privateIpHourDigest('192.0.2.1', secret, NOW + HOUR));
  assert.notEqual(first, await privateIpHourDigest('192.0.2.1', new Uint8Array(32).fill(10), NOW));
  await assert.rejects(() => privateIpHourDigest('192.0.2.1', new Uint8Array(1), NOW), /private abuse key/);
  assert.throws(() => nextRetry(0, NOW, NOW + DAY), /attempt/);
  const f = fixture(); try {
    const capacity = new Capacity(f.port);
    assert.throws(() => capacity.reserveStatements('op', 'new-work', [], NOW, NOW + HOUR), /bounded/);
    assert.throws(() => capacity.reserveStatements('op', 'new-work', [{ budgetId: 'b', units: 0 }], NOW, NOW + HOUR), /units/);
    await assert.rejects(() => new Outbox(f.port).due(NOW, 101), /Bounded/);
    await assert.rejects(() => capacity.expired(NOW, 101), /Bounded/);
  } finally { f.close(); }
});
