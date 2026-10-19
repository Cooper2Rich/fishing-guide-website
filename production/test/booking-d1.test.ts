import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { saveBooking } from '../src/booking-store.ts';
import { saveRecommendation } from '../src/recommendation-store.ts';
import { createRequestQuote, INITIAL_PRICES } from '../src/domain/quotes.ts';
import { validateBooking, validateRecommendation } from '../src/domain/validation.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { NOW } from './booking-fixture.ts';

test('actual isolated D1 intake commits one concurrent winner and rolls back late failures and stale-price races', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)),
    environment: 'preview', persist: false, remoteBindings: false, envFiles: [] });
  t.after(platform.dispose); const db = platform.env.DB; const port = atomicDatabaseForD1(db);
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    await db.batch(splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)));
  }
  await db.batch(splitSqlQuery(localBudgetSql(NOW, 0)).map(sql => db.prepare(sql)));
  const validated = validateBooking({ kind: 'fishing', species: 'bass', lake: 'lake-athens', duration: 'half-day', partySize: '4',
    date: '2026-11-01', name: 'D1 fixture', email: 'd1@example.invalid', phone: '9035550123', equipment: 'provided' }, { today: '2026-10-19' });
  assert.ok(validated.ok);
  const make = (id: string) => {
    const result = createRequestQuote(id, 1, validated.value.selection, INITIAL_PRICES, INITIAL_PRICES.id, { date: validated.value.preferredDate });
    assert.ok(result.ok); return result.quote;
  };
  const results = await Promise.all(Array.from({ length: 3 }, (_, index) => saveBooking(port, validated.value, make(`D1-${index}`),
    'a'.repeat(64), 'b'.repeat(64), String(index).repeat(64), NOW)));
  assert.equal(new Set(results.map(result => result.reference)).size, 1);
  assert.ok(results.every(result => result.quote.breakdown.totalCents === 50000));
  const counts = async () => {
    const values = await Promise.all(['inquiries', 'quotes', 'outbox', 'submission_receipts', 'budget_reservations', 'private_access'].map(async table =>
      (await db.prepare(`SELECT count(*) n FROM ${table}`).first<{ n: number }>())?.n));
    return values;
  };
  const before = await counts(); assert.deepEqual(before.slice(0, 4), [1, 1, 1, 1]);
  await db.prepare("CREATE TRIGGER fixture_fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fixture late failure'); END").run();
  await assert.rejects(() => saveBooking(port, validated.value, make('D1-failed'), 'c'.repeat(64), 'b'.repeat(64), 'd'.repeat(64), NOW));
  assert.deepEqual(await counts(), before);
  await db.prepare('DROP TRIGGER fixture_fail').run();
  await db.prepare("INSERT INTO price_versions(id,currency,rates_json,created_by,created_at) VALUES ('revised','USD',?,NULL,?)")
    .bind(JSON.stringify(INITIAL_PRICES.rates), NOW + 1).run();
  await db.prepare("UPDATE current_prices SET price_version_id = 'revised' WHERE singleton = 1").run();
  await assert.rejects(() => saveBooking(port, validated.value, make('D1-stale'), 'e'.repeat(64), 'b'.repeat(64), 'f'.repeat(64), NOW + 2));
  assert.deepEqual(await counts(), before);
  assert.equal((await db.prepare('SELECT count(*) n FROM calendar_allocations').first<{ n: number }>())?.n, 0);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
  const recommendation = validateRecommendation({ water: 'other', otherWater: 'Fixture lake near Tyler', name: 'D1 Recommendation', email: 'recommendation@example.invalid' });
  assert.ok(recommendation.ok);
  const recommendations = await Promise.all(Array.from({ length: 3 }, (_, index) => saveRecommendation(port, recommendation.value,
    '1'.repeat(64), '2'.repeat(64), String(index + 3).repeat(64), `REC-${index}`, NOW)));
  assert.equal(new Set(recommendations.map(result => result.reference)).size, 1);
  assert.ok(recommendations.every(result => result.kind === 'recommendation' && result.otherWater === 'Fixture lake near Tyler'));
  const acceptedCounts = await counts(); assert.deepEqual(acceptedCounts.slice(0, 4), [2, 1, 2, 2]);
  await db.prepare("CREATE TRIGGER fixture_rec_fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fixture recommendation fault'); END").run();
  await assert.rejects(() => saveRecommendation(port, recommendation.value, '7'.repeat(64), '2'.repeat(64), '8'.repeat(64), 'REC-failed', NOW));
  assert.deepEqual(await counts(), acceptedCounts);
  assert.equal((await db.prepare("SELECT count(*) n FROM outbox WHERE recipient_key <> 'tyson'").first<{ n: number }>())?.n, 0);
  assert.equal((await db.prepare('SELECT count(*) n FROM calendar_allocations').first<{ n: number }>())?.n, 0);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
