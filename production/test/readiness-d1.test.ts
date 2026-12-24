import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localD1 } from './d1-fixture.ts';
import { unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { currentReadiness, readinessEdit, saveReadiness } from '../src/readiness.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { bookingRoute } from '../src/booking-http.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import { seasonalDraft } from './readiness-fixture.ts';
import { STAFF_NOW, staffEnv } from './staff-fixture.ts';

test('actual D1 readiness CAS, direct role denial, immutable versions, late rollback and close between validation and acceptance', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await localD1(t); const db = platform.env.DB; const port = atomicDatabaseForD1(db);

  for (const [id, role] of [['owner-fixture', 'tyson'], ['admin-fixture', 'cooper']]) await db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES (?,?,?,?)').bind(id!, `synthetic-${role}`, role!, STAFF_NOW).run();
  await db.batch(splitSqlQuery(localBudgetSql(STAFF_NOW, 0)).map(sql => db.prepare(sql)));
  const denied = readinessEdit(seasonalDraft()); assert.equal(await saveReadiness(port, 'admin-fixture', denied, STAFF_NOW), 'stale'); assert.equal((await currentReadiness(port)).id, 'unconfigured');
  const edits = [readinessEdit(seasonalDraft()), readinessEdit(seasonalDraft())];
  const results = await Promise.all(edits.map(edit => saveReadiness(port, 'owner-fixture', edit, STAFF_NOW - 1))); assert.deepEqual([...results].sort(), ['saved', 'stale']);
  const winner = edits[results.indexOf('saved')]!;
  assert.equal(await saveReadiness(port, 'owner-fixture', winner, STAFF_NOW), 'saved'); assert.equal(await saveReadiness(port, 'admin-fixture', winner, STAFF_NOW), 'conflict');
  assert.equal((await currentReadiness(port)).id, winner.readiness.id);
  await assert.rejects(() => db.prepare('UPDATE service_readiness_versions SET configuration_json = ? WHERE id = ?').bind('[]', winner.readiness.id).run());
  await db.prepare("CREATE TRIGGER readiness_audit_failure BEFORE INSERT ON audit_entries WHEN NEW.action='service-readiness.update' BEGIN SELECT RAISE(ABORT,'synthetic late failure'); END").run();
  const failed = readinessEdit(seasonalDraft(winner.readiness.id)); await assert.rejects(() => saveReadiness(port, 'owner-fixture', failed, STAFF_NOW));
  assert.equal((await currentReadiness(port)).id, winner.readiness.id); assert.equal(await db.prepare('SELECT id FROM service_readiness_versions WHERE id = ?').bind(failed.readiness.id).first(), null);
  await db.prepare('DROP TRIGGER readiness_audit_failure').run();
  const env = { ...staffEnv, INTAKE_SECRET: 'c'.repeat(64) }; const path = 'https://preview.invalid/book-a-trip/half-day';
  const hidden = (html: string) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(m => [m[1]!, m[2]!]));
  const get = (await bookingRoute(new Request(path + '?type=crappie&lake=lake-athens'), env, port, STAFF_NOW))!; let fields = hidden(await get.text());
  const valid = { kind: 'fishing', species: 'crappie', lake: 'lake-athens', duration: 'half-day', partySize: '2', date: '2026-11-01', name: 'D1 Season Fixture', email: 'd1-season@example.invalid', phone: '9035550123', equipment: 'provided', notes: 'Preserved D1 note' };
  const cookie = get.headers.get('Set-Cookie')!.split(';')[0]!;
  const post = async (target = port) => (await bookingRoute(new Request(path, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': '192.0.2.30' }, body: new URLSearchParams({ ...fields, ...valid, action: 'submit' }) }), env, target, STAFF_NOW))!;
  const review = await post(); assert.equal(review.status, 409); fields = hidden(await review.text());
  const race: AtomicDatabase = { ...port, batch: async queries => {
    // This executes only after route validation AND saveBooking's current-policy reread.
    await saveReadiness(port, 'owner-fixture', readinessEdit(seasonalDraft(winner.readiness.id, { 'crappie-athens-open': 'closed' })), STAFF_NOW);
    return port.batch(queries);
  } };
  const rejected = await post(race); assert.equal(rejected.status, 409); const html = await rejected.text(); assert.match(html, /Seasonal readiness changed/); assert.match(html, /D1 Season Fixture/); assert.match(html, /Preserved D1 note/); assert.match(html, /value="2026-11-01"/); assert.doesNotMatch(html, /value="submit" disabled/);
  for (const table of ['inquiries', 'quotes', 'submission_receipts', 'submission_counters', 'outbox', 'budget_reservations', 'private_access']) assert.equal((await db.prepare(`SELECT count(*) n FROM ${table}`).first<{ n: number }>())?.n, 0, table);
  const current = await currentReadiness(port); await saveReadiness(port, 'owner-fixture', readinessEdit(seasonalDraft(current.id)), STAFF_NOW);
  const newReview = await post(); assert.equal(newReview.status, 409); fields = hidden(await newReview.text()); assert.equal((await post()).status, 303);
  assert.equal((await db.prepare('SELECT count(*) n FROM inquiries').first<{ n: number }>())?.n, 1);
  assert.equal((await db.prepare('SELECT count(*) n FROM calendar_allocations').first<{ n: number }>())?.n, 0);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
