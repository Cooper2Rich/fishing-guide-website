import { readFileSync, readdirSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { URL } from 'node:url';
import type { AtomicDatabase, PreparedQuery, SqlValue } from '../src/storage/repositories.ts';

export class SqliteQuery implements PreparedQuery {
  readonly db: DatabaseSync;
  readonly sql: string;
  readonly values: SqlValue[];
  constructor(db: DatabaseSync, sql: string, values: SqlValue[] = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values: SqlValue[]): SqliteQuery { return new SqliteQuery(this.db, this.sql, values); }
  first<T>(): Promise<T | null> { return Promise.resolve(this.db.prepare(this.sql).get(...this.values) as T | undefined ?? null); }
  all<T>(): Promise<{ results: T[] }> { return Promise.resolve({ results: this.db.prepare(this.sql).all(...this.values) as T[] }); }
  run(): Promise<{ meta: { changes: number } }> {
    return Promise.resolve({ meta: { changes: Number(this.db.prepare(this.sql).run(...this.values).changes) } });
  }
  execute() { const statement=this.db.prepare(this.sql); return statement.columns().length ? { results: statement.all(...this.values) } : statement.run(...this.values); }
}
export function sqliteDatabase(db: DatabaseSync): AtomicDatabase {
  return { prepare: sql => new SqliteQuery(db, sql), batch: queries => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = queries.map(query => {
        if (!(query instanceof SqliteQuery) || query.db !== db) throw new Error('Wrong transaction connection.');
        return query.execute();
      });
      db.exec('COMMIT'); return Promise.resolve(result);
    } catch (error) { db.exec('ROLLBACK'); return Promise.reject(error); }
  } };
}

export function applySqliteMigrations(db: DatabaseSync, applied: (name: string) => boolean = () => false, mark: (name: string) => void = () => {}): void {
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    if (applied(name)) continue;
    db.exec(readFileSync(new URL(name, directory), 'utf8'));
    mark(name);
  }
}
