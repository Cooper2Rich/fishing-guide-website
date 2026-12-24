import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { applySqliteMigrations, sqliteDatabase, SqliteQuery } from '../scripts/sqlite.ts';
import type { PreparedQuery } from '../src/storage/repositories.ts';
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

/** Independent SQLite connections start their transactions at the same barrier.
 * This catches read/check/write races that Promise.all on one JS thread cannot. */
export async function raceBatches(path: string, batches: PreparedQuery[][]): Promise<{ ok: boolean; error?: string }[]> {
  const barrier = new SharedArrayBuffer(4);
  const workers = batches.map(queries => {
    const statements = queries.map(query => {
      if (!(query instanceof SqliteQuery)) throw new Error('Expected exact production fixture statement.');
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
