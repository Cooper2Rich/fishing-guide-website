import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { URL } from 'node:url';
import type { AtomicDatabase, PreparedQuery, SqlValue } from '../src/storage/repositories.ts';
import { Repositories } from '../src/storage/repositories.ts';

/** Exact production SQL, not a mock which can hide transaction/constraint bugs. */
class FixtureQuery implements PreparedQuery {
  readonly db: DatabaseSync;
  readonly sql: string;
  readonly values: SqlValue[];
  constructor(db: DatabaseSync, sql: string, values: SqlValue[] = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values: SqlValue[]): FixtureQuery { return new FixtureQuery(this.db, this.sql, values); }
  first<T>(): Promise<T | null> { return Promise.resolve(this.db.prepare(this.sql).get(...this.values) as T | undefined ?? null); }
  all<T>(): Promise<{ results: T[] }> { return Promise.resolve({ results: this.db.prepare(this.sql).all(...this.values) as T[] }); }
  run(): Promise<{ meta: { changes: number } }> {
    return Promise.resolve({ meta: { changes: Number(this.db.prepare(this.sql).run(...this.values).changes) } });
  }
  execute() { const statement=this.db.prepare(this.sql); return statement.columns().length ? { results: statement.all(...this.values) } : statement.run(...this.values); }
}
export function fixture(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('CREATE TABLE IF NOT EXISTS fixture_migrations (name TEXT PRIMARY KEY)');
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    if (db.prepare('SELECT name FROM fixture_migrations WHERE name = ?').get(name)) continue;
    db.exec(readFileSync(new URL(name, directory), 'utf8'));
    db.prepare('INSERT INTO fixture_migrations(name) VALUES (?)').run(name);
  }
  const port: AtomicDatabase = { prepare: sql => new FixtureQuery(db, sql), batch: queries => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = queries.map(query => {
        if (!(query instanceof FixtureQuery) || query.db !== db) throw new Error('Wrong transaction connection.');
        return query.execute();
      });
      db.exec('COMMIT'); return Promise.resolve(result);
    } catch (error) { db.exec('ROLLBACK'); return Promise.reject(error); }
  } };
  return { db, port, repositories: new Repositories(port), close: () => db.close() };
}

/** Independent SQLite connections start their transactions at the same barrier.
 * This catches read/check/write races that Promise.all on one JS thread cannot. */
export async function raceBatches(path: string, batches: PreparedQuery[][]): Promise<{ ok: boolean; error?: string }[]> {
  const barrier = new SharedArrayBuffer(4);
  const workers = batches.map(queries => {
    const statements = queries.map(query => {
      if (!(query instanceof FixtureQuery)) throw new Error('Expected exact production fixture statement.');
      return { sql: query.sql, values: query.values };
    });
    const worker = new Worker(`const { parentPort, workerData } = require('node:worker_threads');
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(workerData.path);
      db.exec('PRAGMA foreign_keys = ON'); db.exec('PRAGMA busy_timeout = 5000');
      const gate = new Int32Array(workerData.barrier);
      parentPort.postMessage('ready');
      Atomics.wait(gate, 0, 0);
      try { db.exec('BEGIN IMMEDIATE');
        for (const q of workerData.statements) db.prepare(q.sql).run(...q.values);
        db.exec('COMMIT'); parentPort.postMessage({ ok: true });
      } catch (error) { try { db.exec('ROLLBACK'); } catch {}
        parentPort.postMessage({ ok: false, error: error.message });
      } finally { db.close(); }`, { eval: true, workerData: { path, statements, barrier } });
    let readyResolve: () => void;
    const ready = new Promise<void>(resolve => { readyResolve = resolve; });
    const result = new Promise<{ ok: boolean; error?: string }>((resolve, reject) => {
      worker.on('message', message => { if (message === 'ready') readyResolve(); else resolve(message); });
      worker.on('error', reject);
      worker.on('exit', code => { if (code !== 0) reject(new Error(`Race worker exited ${code}`)); });
    });
    return { ready, result };
  });
  await Promise.all(workers.map(worker => worker.ready));
  Atomics.store(new Int32Array(barrier), 0, 1); Atomics.notify(new Int32Array(barrier), 0);
  return Promise.all(workers.map(worker => worker.result));
}
