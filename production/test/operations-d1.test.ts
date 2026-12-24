import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { Capacity, DAY, HOUR, reserveCapacity, SubmissionQuota } from '../src/storage/capacity.ts';
import { Outbox } from '../src/storage/outbox.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { FixtureRecords } from './record-fixture.ts';

test('actual isolated local D1 batch preserves capacity, finish CAS and quota/outbox atomicity under concurrency', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false';
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await localD1(t);
  const db = platform.env.DB;

  const port = atomicDatabaseForD1(db); const records = new FixtureRecords(port); const capacity = new Capacity(port);
  const now = Date.UTC(2026, 9, 19, 12);
  await records.records('usage_budgets').insert({ id: 'requests', resource: 'requests', used: 63, reserved: 0,
    limit_units: 100, backup_headroom: 0, window_start_at: now, window_end_at: now + DAY,
    measured_at: now, fresh_until_at: now + HOUR, state: 'fresh', version: 1 });
  const reservations = await Promise.allSettled(['left', 'right'].map(operation => reserveCapacity(port, operation,
    'new-work', [{ budgetId: 'requests', units: 10 }], now, now + HOUR)));
  assert.equal(reservations.filter(result => result.status === 'fulfilled').length, 1);
  const winner = await db.prepare("SELECT operation_key FROM budget_reservations WHERE state = 'reserved'").first<{ operation_key: string }>();
  assert.ok(winner);
  await Promise.all(['settled', 'released'].map(state => port.batch([
    capacity.finishStatement(winner.operation_key, 'requests', state as 'settled' | 'released'),
  ])));
  const finished = await records.records('usage_budgets').get({ id: 'requests' });
  assert.equal(finished?.reserved, 0); assert.ok(finished?.used === 63 || finished?.used === 73);
  await Promise.all(Array.from({ length: 3 }, () => reserveCapacity(port, 'duplicate', 'existing-work',
    [{ budgetId: 'requests', units: 2 }], now, now + HOUR)));
  assert.equal((await records.records('usage_budgets').get({ id: 'requests' }))?.reserved, 2);

  const quota = new SubmissionQuota(port); const outbox = new Outbox(port); const ip = 'a'.repeat(64);
  const batch = (number: number) => [quota.acceptStatement(number.toString(16).padStart(64, '0'), `REF-${number}`, ip, now),
    outbox.enqueueStatement({ id: `mail-${number}`, inquiryId: null, eventKey: `request-${number}`, recipientKey: 'tyson',
      template: 'staff-alert', payload: { reference: `REF-${number}` } }, now)];
  for (let index = 1; index <= 9; index++) await port.batch(batch(index));
  const admissions = await Promise.allSettled([port.batch(batch(10)), port.batch(batch(11))]);
  assert.equal(admissions.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await db.prepare('SELECT count(*) n FROM outbox').first<{ n: number }>())?.n, 10);
  assert.equal((await db.prepare('SELECT count(*) n FROM submission_receipts').first<{ n: number }>())?.n, 10);
  await Promise.all([port.batch(batch(1)), port.batch(batch(1))]);
  assert.equal((await db.prepare("SELECT count FROM submission_counters WHERE scope = 'ip-hour'").first<{ count: number }>())?.count, 10);
  assert.equal((await db.prepare('SELECT count(*) n FROM outbox').first<{ n: number }>())?.n, 10);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
