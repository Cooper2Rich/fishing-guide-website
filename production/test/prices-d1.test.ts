import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { test } from 'node:test';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { currentPrices, priceEdit, savePrices } from '../src/prices.ts';
import { INITIAL_PRICES, createRequestQuote } from '../src/domain/quotes.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { saveBooking } from '../src/booking-store.ts';
import { validateBooking } from '../src/domain/validation.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { seedWorkspace } from './workspace-fixture.ts';
import { STAFF_NOW } from './staff-fixture.ts';

test('real D1 price CAS race, idempotency, late rollback, request race and immutable request/approval/paid references', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), environment: 'preview', persist: false, remoteBindings: false, envFiles: [] });
  t.after(platform.dispose); const db = platform.env.DB; const port = atomicDatabaseForD1(db);
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) await db.batch(splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)));
  for (const [id, role] of [['owner-fixture', 'tyson'], ['admin-fixture', 'cooper']]) await db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES (?,?,?,?)').bind(id!, `synthetic-${role}`, role!, STAFF_NOW).run();
  await seedWorkspace(port, STAFF_NOW);
  await db.batch(splitSqlQuery(localBudgetSql(STAFF_NOW, 0)).map(sql => db.prepare(sql)));
  const snapshot = async () => JSON.stringify(await Promise.all(['inquiries', 'quotes', 'approvals', 'payments', 'calendar_allocations', 'outbox'].map(async table => (await db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results)));
  const original = await snapshot();
  const draft = (version = INITIAL_PRICES.id) => priceEdit({ version, operation: crypto.randomUUID(), bassHalf: '321.45', bassFull: '678.90', crappieHalf: '345.67', crappieFull: '789.01', hybridsHalf: '456.78', electronics: '234.56', extraOne: '80.12', extraTwo: '210.34' });
  const edits = [draft(), draft()]; const actors = ['owner-fixture', 'admin-fixture'];
  // Deliberately backdated timestamps: the pointer, never latest-created order,
  // determines the winner and every later quote.
  const race = await Promise.all(edits.map((edit, index) => savePrices(port, actors[index]!, edit, STAFF_NOW - 100)));
  assert.deepEqual([...race].sort(), ['saved', 'stale']); const winner = race.indexOf('saved'); const winning = edits[winner]!;
  assert.equal((await currentPrices(port)).id, winning.prices.id);
  assert.equal(await savePrices(port, actors[winner]!, winning, STAFF_NOW), 'saved');
  assert.equal(await savePrices(port, actors[1 - winner]!, winning, STAFF_NOW), 'conflict');
  assert.equal(await savePrices(port, actors[winner]!, { ...winning, prices: { ...winning.prices, rates: { ...winning.prices.rates, extraOne: 9999 } } }, STAFF_NOW), 'conflict');
  assert.equal((await db.prepare("SELECT count(*) n FROM audit_entries WHERE action = 'prices.update'").first<{ n: number }>())?.n, 1);
  assert.equal((await db.prepare('SELECT count(*) n FROM price_versions').first<{ n: number }>())?.n, 2);
  assert.equal(await snapshot(), original);
  await db.prepare("CREATE TRIGGER price_audit_failure BEFORE INSERT ON audit_entries WHEN NEW.action = 'prices.update' BEGIN SELECT RAISE(ABORT,'synthetic late failure'); END").run();
  const failed = draft(winning.prices.id);
  await assert.rejects(() => savePrices(port, 'admin-fixture', failed, STAFF_NOW));
  assert.equal((await currentPrices(port)).id, winning.prices.id); assert.equal(await db.prepare('SELECT id FROM price_versions WHERE id = ?').bind(failed.prices.id).first(), null); assert.equal(await snapshot(), original);
  await db.prepare('DROP TRIGGER price_audit_failure').run();
  const input = validateBooking({ kind: 'fishing', species: 'bass', lake: 'lake-athens', duration: 'half-day', partySize: '3', date: '2026-11-01', name: 'Price fixture', email: 'price@example.invalid', phone: '9035550123', equipment: 'provided' }, { today: '2026-10-19' }); assert.ok(input.ok);
  const quote = (id: string, prices = winning.prices) => { const result = createRequestQuote(id, 1, input.value.selection, prices, prices.id, { date: input.value.preferredDate }); assert.ok(result.ok); return result.quote; };
  // A rate changes after the customer has rendered/validated an old estimate.
  const next = draft(winning.prices.id); assert.equal(await savePrices(port, 'owner-fixture', next, STAFF_NOW - 200), 'saved');
  await assert.rejects(() => saveBooking(port, input.value, quote('STALE-CUSTOMER'), 'a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64), STAFF_NOW));
  assert.equal(await snapshot(), original);
  const accepted = await saveBooking(port, input.value, quote('NEW-CUSTOMER', next.prices), 'd'.repeat(64), 'b'.repeat(64), 'e'.repeat(64), STAFF_NOW);
  assert.equal(accepted.quote.breakdown.totalCents, 40157); assert.equal(accepted.quote.breakdown.priceVersion.id, next.prices.id);
  const history = (await db.prepare("SELECT snapshot_json FROM quotes WHERE inquiry_id = 'TRIP-SAMPLE' ORDER BY id").all<{ snapshot_json: string }>()).results;
  assert.equal(history.length, 2); for (const row of history) assert.equal(JSON.parse(row.snapshot_json).breakdown.totalCents, 37500);
  assert.equal((await db.prepare("SELECT quote_id FROM approvals WHERE id = 'sample-approval'").first<{ quote_id: string }>())?.quote_id, 'sample-approval-quote');
  assert.equal((await db.prepare("SELECT amount_cents FROM payments WHERE id = 'sample-payment'").first<{ amount_cents: number }>())?.amount_cents, 7500);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
