import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { test } from 'node:test';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { allocateBookingInterval, blockEdit, calendarList, calendarRange, calendarRecord, saveBlock } from '../src/calendar-store.ts';
import { chicagoTime } from '../src/calendar-time.ts';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { seedWorkspace } from './workspace-fixture.ts';
import { saveWorkspaceEdit } from '../src/workspace-store.ts';
import { STAFF_NOW } from './staff-fixture.ts';

test('isolated D1 atomic calendar races, adjacency, explicit buffers, manual/archive protection, expired unknown outcomes, DST and audit rollback', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), environment: 'preview', persist: false, remoteBindings: false, envFiles: [] });
  t.after(platform.dispose); const db = platform.env.DB; const port = atomicDatabaseForD1(db);
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) await db.batch(splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)));
  for (const [id, role] of [['owner-fixture', 'tyson'], ['admin-fixture', 'cooper']]) await db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES (?,?,?,?)').bind(id!, `synthetic-${role}`, role!, STAFF_NOW).run();
  await seedWorkspace(port, STAFF_NOW);
  const fields = (patch: Record<string, string> = {}) => blockEdit({ action: 'create', purpose: 'travel', label: 'Synthetic travel', notes: '', start: '2026-11-01T08:00', end: '2026-11-01T09:00', version: '1', operation: crypto.randomUUID(), ...patch });
  const snapshot = async () => JSON.stringify(await Promise.all(['inquiries', 'quotes', 'approvals', 'payments', 'checkout_attempts', 'outbox'].map(async table => (await db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results)));
  const before = await snapshot(); const edits = [fields(), fields()];
  const race = await Promise.allSettled(edits.map((edit, index) => saveBlock(port, edit.operation, ['owner-fixture', 'admin-fixture'][index]!, edit, STAFF_NOW)));
  assert.equal(race.filter(result => result.status === 'fulfilled' && result.value === 'saved').length, 1);
  assert.equal(race.filter(result => result.status === 'rejected' && String(result.reason).includes('overlaps')).length, 1);
  const winner = race.findIndex(result => result.status === 'fulfilled'); const edit = edits[winner]!; const actor = ['owner-fixture', 'admin-fixture'][winner]!;
  assert.equal(await saveBlock(port, edit.operation, actor, edit, STAFF_NOW), 'saved');
  assert.equal(await saveBlock(port, edit.operation, actor === 'owner-fixture' ? 'admin-fixture' : 'owner-fixture', edit, STAFF_NOW), 'conflict');
  assert.equal((await db.prepare("SELECT count(*) n FROM audit_entries WHERE action = 'calendar.block.create'").first<{ n: number }>())?.n, 1);
  const adjacent = fields({ start: '2026-11-01T09:00', end: '2026-11-01T09:10', purpose: 'buffer' });
  assert.equal(await saveBlock(port, adjacent.operation, 'admin-fixture', adjacent, STAFF_NOW), 'saved');
  const blocked = fields({ start: '2026-11-01T09:05', end: '2026-11-01T10:00' });
  await assert.rejects(() => saveBlock(port, blocked.operation, 'owner-fixture', blocked, STAFF_NOW), /overlaps/);
  const afterBuffer = fields({ start: '2026-11-01T09:10', end: '2026-11-01T10:00', purpose: 'preparation' });
  assert.equal(await saveBlock(port, afterBuffer.operation, 'owner-fixture', afterBuffer, STAFF_NOW), 'saved');
  const update = { ...edit, action: 'edit' as const, label: 'Edited travel', operation: crypto.randomUUID() };
  const cas = await Promise.all([saveBlock(port, edit.operation, 'owner-fixture', update, STAFF_NOW), saveBlock(port, edit.operation, 'admin-fixture', { ...update, operation: crypto.randomUUID() }, STAFF_NOW)]);
  assert.deepEqual([...cas].sort(), ['saved', 'stale']);
  assert.equal(await saveBlock(port, edit.operation, 'admin-fixture', { ...edit, action: 'release', version: 2, operation: crypto.randomUUID(), start: edit.start + 1, label: 'Do not overwrite released history' }, STAFF_NOW), 'saved');
  const released = (await calendarRecord(port, edit.operation))!; assert.equal(released.state, 'released'); assert.equal(released.start_at, edit.start); assert.equal(released.label, 'Edited travel');
  assert.equal(await snapshot(), before);

  // Existing manual phone booking remains protected after inbox archive.
  const original = (await calendarRecord(port, 'sample-calendar'))!;
  assert.equal(original.mode, 'phone');
  assert.equal(await saveWorkspaceEdit(port, 'TRIP-SAMPLE', 'admin-fixture', { action: 'archive', value: '', version: 1, operation: crypto.randomUUID() }, STAFF_NOW), 'saved');
  const archived = (await calendarRecord(port, 'sample-calendar'))!; assert.equal(archived.archived, 1); assert.equal(archived.state, 'active');
  const overlap = { ...fields(), start: original.start_at, end: original.end_at };
  await assert.rejects(() => saveBlock(port, overlap.operation, 'admin-fixture', overlap, STAFF_NOW), /overlaps/);
  assert.equal(await saveBlock(port, original.id, 'admin-fixture', { ...overlap, action: 'release' }, STAFF_NOW), 'stale');
  assert.equal((await calendarList(port, calendarRange(new URLSearchParams('from=2026-10-19&to=2026-11-02'), STAFF_NOW))).records.find(row => row.id === original.id)?.archived, 1);
  assert.equal((await db.prepare("SELECT count(*) n FROM calendar_allocations WHERE inquiry_id IN (SELECT id FROM inquiries WHERE business_state='requested')").first<{ n: number }>())?.n, 0);

  const start = chicagoTime('2026-11-02T08:00'); const end = chicagoTime('2026-11-02T10:15');
  const provisional = { id: crypto.randomUUID(), inquiryId: 'TRIP-SAMPLE', approvalId: null, kind: 'provisional' as const, start, end, expiresAt: STAFF_NOW + 300000, operation: crypto.randomUUID() };
  await assert.rejects(() => allocateBookingInterval(port, 'admin-fixture', provisional, STAFF_NOW), /Staff access unavailable/);
  await assert.rejects(() => allocateBookingInterval(port, 'owner-fixture', { ...provisional, expiresAt: STAFF_NOW + 300001 }, STAFF_NOW), /five minutes/);
  const bookingRace = await Promise.allSettled([allocateBookingInterval(port, 'owner-fixture', provisional, STAFF_NOW), allocateBookingInterval(port, 'owner-fixture', { ...provisional, id: crypto.randomUUID(), operation: crypto.randomUUID() }, STAFF_NOW)]);
  assert.equal(bookingRace.filter(result => result.status === 'fulfilled' && result.value === 'saved').length, 1);
  assert.equal(bookingRace.filter(result => result.status === 'rejected').length, 1);
  const expiredOverlap = { ...fields(), start, end };
  await assert.rejects(() => saveBlock(port, expiredOverlap.operation, 'owner-fixture', expiredOverlap, STAFF_NOW + 300001), /needs provider reconciliation/);

  // An elapsed online hold with an unknown provider attempt cannot be reused.
  const holdStart = chicagoTime('2026-11-03T11:17'); const holdEnd = chicagoTime('2026-11-03T12:42'); const deadline = STAFF_NOW + 1800000;
  await db.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at) VALUES ('hold-approval','TRIP-SAMPLE','sample-approval-quote',2,'owner-fixture','hold-approval',?,?,?,'{}','online',?)`).bind(holdStart, holdEnd, deadline, STAFF_NOW).run();
  const hold = { id: 'hold-allocation', inquiryId: 'TRIP-SAMPLE', approvalId: 'hold-approval', kind: 'hold' as const, start: holdStart, end: holdEnd, expiresAt: deadline, operation: crypto.randomUUID() };
  assert.equal(await allocateBookingInterval(port, 'owner-fixture', hold, STAFF_NOW), 'saved');
  assert.equal(await allocateBookingInterval(port, 'owner-fixture', hold, STAFF_NOW), 'saved');
  await db.prepare(`INSERT INTO checkout_attempts(id,inquiry_id,approval_id,generation,environment,replacement_operation_key,state,native_expires_at,created_at) VALUES ('unknown-attempt','TRIP-SAMPLE','hold-approval',1,'preview','unknown-attempt','unknown',?,?)`).bind(deadline, STAFF_NOW).run();
  await assert.rejects(() => saveBlock(port, crypto.randomUUID(), 'owner-fixture', { ...fields(), start: holdStart, end: holdEnd }, deadline + 1), /needs provider reconciliation/);
  assert.equal((await calendarRecord(port, hold.id))?.state, 'active');
  assert.equal((await db.prepare("SELECT state FROM checkout_attempts WHERE id='unknown-attempt'").first<{ state: string }>())?.state, 'unknown');
  const reservation = { id: 'manual-duplicate', inquiryId: 'TRIP-SAMPLE', approvalId: 'sample-approval', kind: 'reservation' as const, start: original.start_at, end: original.end_at, expiresAt: null, operation: crypto.randomUUID() };
  await assert.rejects(() => allocateBookingInterval(port, 'owner-fixture', reservation, STAFF_NOW), /overlaps/);
  assert.equal(await allocateBookingInterval(port, 'owner-fixture', { ...reservation, start: original.start_at + 1 }, STAFF_NOW), 'stale');

  const fold = fields({ start: '2026-11-01T01:15', end: '2026-11-01T01:45', startOffset: '-05:00', endOffset: '-06:00', purpose: 'time-off' });
  assert.equal(await saveBlock(port, fold.operation, 'admin-fixture', fold, STAFF_NOW), 'saved');
  assert.equal((await calendarRecord(port, fold.operation))!.end_at - (await calendarRecord(port, fold.operation))!.start_at, 90 * 60000);
  await db.prepare("CREATE TRIGGER calendar_audit_failure BEFORE INSERT ON audit_entries WHEN NEW.action LIKE 'calendar.%' BEGIN SELECT RAISE(ABORT,'synthetic late audit failure'); END").run();
  const failed = fields({ start: '2026-11-05T11:10', end: '2026-11-05T11:53' });
  await assert.rejects(() => saveBlock(port, failed.operation, 'admin-fixture', failed, STAFF_NOW), /synthetic late audit failure/);
  assert.equal(await calendarRecord(port, failed.operation), null);
  await db.prepare('DROP TRIGGER calendar_audit_failure').run();
  // Native keyset paging includes intervals beginning before the selected range.
  const pageStart = chicagoTime('2026-12-01T08:00');
  await db.batch(Array.from({ length: 101 }, (_, index) => db.prepare(`INSERT INTO calendar_allocations(id,resource,kind,state,start_at,end_at,operation_key,created_by,created_at) VALUES (?,'tyson','block','active',?,?,?,'owner-fixture',?)`).bind(`page-${String(index).padStart(3, '0')}`, pageStart + index * 60000, pageStart + (index + 1) * 60000, `page-operation-${index}`, STAFF_NOW)));
  const range = calendarRange(new URLSearchParams('from=2026-12-01&to=2026-12-02'), STAFF_NOW);
  const first = await calendarList(port, range); assert.equal(first.records.length, 100); assert.equal(first.more, true);
  const plan = await db.prepare("EXPLAIN QUERY PLAN SELECT * FROM calendar_allocations WHERE resource = 'tyson' AND start_at < ? AND end_at > ? ORDER BY start_at,id LIMIT 101").bind(range.end, range.start).all();
  assert.match(JSON.stringify(plan.results), /USING INDEX allocation_calendar_range/);
  const last = first.records.at(-1)!; const second = await calendarList(port, { ...range, after: { start: last.start_at, id: last.id } });
  assert.equal(second.records.length, 1); assert.equal(second.more, false); assert.equal(new Set([...first.records, ...second.records].map(row => row.id)).size, 101);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
