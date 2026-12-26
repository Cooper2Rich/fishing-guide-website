import { DatabaseSync } from 'node:sqlite';
import { applySqliteMigrations, sqliteDatabase } from '../scripts/sqlite.ts';
import { FixtureRecords } from './record-fixture.ts';

let migrated: Uint8Array | undefined;

function migrate(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS fixture_migrations (name TEXT PRIMARY KEY)');
  const applied = db.prepare('SELECT name FROM fixture_migrations WHERE name = ?');
  const mark = db.prepare('INSERT INTO fixture_migrations(name) VALUES (?)');
  applySqliteMigrations(db, name => Boolean(applied.get(name)), name => { mark.run(name); });
}

export function fixture(path = ':memory:') {
  const db = new DatabaseSync(path);
  if (path === ':memory:' && migrated) db.deserialize(migrated);
  db.exec('PRAGMA foreign_keys = ON');
  if (path !== ':memory:' || !migrated) migrate(db);
  if (path === ':memory:') migrated ??= db.serialize();
  const port = sqliteDatabase(db);
  return { db, port, repositories: new FixtureRecords(port), close: () => db.close() };
}
