import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { Capacity, DAY, HOUR, reserveCapacity, SubmissionQuota } from '../src/storage/capacity.ts';
import { Outbox } from '../src/storage/outbox.ts';
import { atomicDatabaseForD1, Repositories } from '../src/storage/repositories.ts';

test('actual isolated local D1 batch preserves capacity, finish CAS and quota/outbox atomicity under concurrency', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false';
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({
    configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), environment: 'preview',
    persist: false, remoteBindings: false, envFiles: [],
  });
  t.after(platform.dispose);
  const db = platform.env.DB;
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    await db.batch(splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)));
  }
  const port = atomicDatabaseForD1(db); const records = new Repositories(port); const capacity = new Capacity(port);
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
