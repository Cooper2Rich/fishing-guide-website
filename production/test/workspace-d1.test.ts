import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { test } from 'node:test';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { saveWorkspaceEdit, workspaceFilter, workspaceList } from '../src/workspace-store.ts';
import { seedWorkspace } from './workspace-fixture.ts';
import { STAFF_NOW } from './staff-fixture.ts';

test('real isolated D1 CAS race, changes() audit, idempotent retry, rollback and archived capacity/quote/payment/outbox integrity', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), environment: 'preview', persist: false, remoteBindings: false, envFiles: [] });
  t.after(platform.dispose); const db = platform.env.DB; const port = atomicDatabaseForD1(db);
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) await db.batch(splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)));
  for (const [id, role] of [['owner-fixture', 'tyson'], ['admin-fixture', 'cooper']]) await db.prepare('INSERT INTO administrators(id,google_subject,role,created_at) VALUES (?,?,?,?)').bind(id!, `synthetic-${role}`, role!, STAFF_NOW).run();
  await seedWorkspace(port, STAFF_NOW);
  const snapshot = async () => JSON.stringify(await Promise.all(['approvals', 'quotes', 'payments', 'calendar_allocations', 'outbox'].map(async table => (await db.prepare(`SELECT * FROM ${table}`).all()).results)));
  const original = await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind('TRIP-SAMPLE').first(); const before = await snapshot();
  const operations = [0, 1].map(() => ({ action: 'archive' as const, value: '', version: 1, operation: crypto.randomUUID() }));
  const race = await Promise.all(operations.map((edit, index) => saveWorkspaceEdit(port, 'TRIP-SAMPLE', index ? 'admin-fixture' : 'owner-fixture', edit, STAFF_NOW)));
  assert.deepEqual([...race].sort(), ['saved', 'stale']);
  const audits = (await db.prepare("SELECT * FROM audit_entries WHERE action = 'workspace.archive'").all()).results; assert.equal(audits.length, 1);
  const winner = race.indexOf('saved'); assert.equal(await saveWorkspaceEdit(port, 'TRIP-SAMPLE', winner ? 'admin-fixture' : 'owner-fixture', operations[winner]!, STAFF_NOW), 'saved');
  assert.equal((await db.prepare('SELECT count(*) n FROM audit_entries').first<{ n: number }>())!.n, 1);
  assert.equal(await snapshot(), before); assert.deepEqual(await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind('TRIP-SAMPLE').first(), { ...original, version: 2, archived: 1 });
  const archived = await workspaceList(port, workspaceFilter(new URLSearchParams('archive=archived&q=trip'))); assert.equal(archived.records[0]?.id, 'TRIP-SAMPLE');
  // Trigger fails after the CAS statement: real D1 must roll back the update too.
  await db.prepare("CREATE TRIGGER workspace_audit_failure BEFORE INSERT ON audit_entries WHEN NEW.action = 'workspace.follow-up' BEGIN SELECT RAISE(ABORT,'synthetic late failure'); END").run();
  await assert.rejects(() => saveWorkspaceEdit(port, 'TRIP-SAMPLE', 'owner-fixture', { action: 'follow-up', value: 'unsaved', version: 2, operation: crypto.randomUUID() }, STAFF_NOW));
  assert.deepEqual(await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind('TRIP-SAMPLE').first(), { ...original, version: 2, archived: 1 }); assert.equal(await snapshot(), before);
  assert.equal(await saveWorkspaceEdit(port, 'TRIP-SAMPLE', 'admin-fixture', { action: 'unarchive', value: '', version: 2, operation: crypto.randomUUID() }, STAFF_NOW), 'saved');
  assert.deepEqual(await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind('TRIP-SAMPLE').first(), { ...original, version: 3 }); assert.equal(await snapshot(), before);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
