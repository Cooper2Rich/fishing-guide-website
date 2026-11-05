import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { URL } from 'node:url';

const directory = new URL('../migrations/', import.meta.url);
const migrationName = '0022_admin_identity_setup.sql';
const intakeMigrationName = '0022_managed_intake.sql';
const oldName = '0020_admin_identity_setup.sql';
const migration = readFileSync(new URL(migrationName, directory), 'utf8');
const reconciliation = readFileSync(new URL('../scripts/reconcile-admin-migration.sql', import.meta.url), 'utf8');
function history() {
  const database = new DatabaseSync(':memory:');
  database.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)");
  return database;
}

test('migration prefixes are unique and administrator setup follows 0021', () => {
  const names = readdirSync(directory).filter(name => name.endsWith('.sql')).sort();
  // Live d1_migrations records 0022_managed_intake.sql by this exact name, so renaming it would re-run it. Only this pair may share a prefix.
  assert.deepEqual(names.filter(name => name.startsWith('0022_')), [migrationName, intakeMigrationName]);
  const others = names.filter(name => !name.startsWith('0022_'));
  assert.equal(new Set(others.map(name => name.split('_')[0])).size, others.length);
  assert.ok(names.includes('0020_private_recovery.sql'));
  assert.ok(names.includes('0021_operational_circuits.sql'));
  assert.equal(names.at(-1), intakeMigrationName);
  assert.ok(!names.includes(oldName));
});

test('renaming applied administrator history preserves its timestamp, identity proofs and pending recovery migrations', t => {
  const database = history(); t.after(() => database.close());
  database.exec(migration);
  database.prepare('INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)').run(oldName, '2026-10-19 12:00:00');
  database.exec("INSERT INTO administrator_identity_proofs VALUES ('cooper', 'synthetic-subject', 'fixture@example.invalid', 123)");
  const before = database.prepare('SELECT * FROM d1_migrations').get()!;
  database.exec(reconciliation);
  database.exec(reconciliation);
  assert.deepEqual({ ...database.prepare('SELECT * FROM d1_migrations').get() }, { ...before, name: migrationName });
  assert.equal(database.prepare('SELECT google_subject FROM administrator_identity_proofs').get()!.google_subject, 'synthetic-subject');
  const pending = readdirSync(directory).filter(name => name.endsWith('.sql') && !database.prepare('SELECT 1 FROM d1_migrations WHERE name = ?').get(name));
  assert.ok(!pending.includes(migrationName));
  assert.ok(pending.includes('0020_private_recovery.sql'));
  assert.ok(pending.includes('0021_operational_circuits.sql'));
});

test('fresh history still applies administrator setup exactly once', t => {
  const database = history(); t.after(() => database.close());
  database.exec(reconciliation);
  assert.equal(database.prepare('SELECT count(*) AS count FROM d1_migrations').get()!.count, 0);
  database.exec(migration);
  database.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(migrationName);
  database.exec(reconciliation);
  assert.equal(database.prepare('SELECT count(*) AS count FROM d1_migrations').get()!.count, 1);
});

test('ambiguous old and new history fails without deleting either record', t => {
  const database = history(); t.after(() => database.close());
  const insert = database.prepare('INSERT INTO d1_migrations (name) VALUES (?)');
  insert.run(oldName); insert.run(migrationName);
  assert.throws(() => database.exec(reconciliation), /UNIQUE/);
  assert.equal(database.prepare('SELECT count(*) AS count FROM d1_migrations').get()!.count, 2);
});
