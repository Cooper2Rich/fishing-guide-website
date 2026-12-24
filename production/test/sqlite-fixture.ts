import { DatabaseSync } from 'node:sqlite';
import { applySqliteMigrations, sqliteDatabase } from '../scripts/sqlite.ts';
import { Repositories } from '../src/storage/repositories.ts';

export function fixture(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('CREATE TABLE IF NOT EXISTS fixture_migrations (name TEXT PRIMARY KEY)');
  const applied = db.prepare('SELECT name FROM fixture_migrations WHERE name = ?');
  const mark = db.prepare('INSERT INTO fixture_migrations(name) VALUES (?)');
  applySqliteMigrations(db, name => Boolean(applied.get(name)), name => { mark.run(name); });
  const port = sqliteDatabase(db);
  return { db, port, repositories: new Repositories(port), close: () => db.close() };
}
