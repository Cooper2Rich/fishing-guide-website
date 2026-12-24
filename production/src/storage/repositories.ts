import type { QuoteRow } from './records.ts';

export type SqlValue = string | number | null;
/** Small structural port, implemented by D1 and by the native SQLite fixture. */
export interface PreparedQuery {
  bind(...values: SqlValue[]): PreparedQuery;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface PreparedDatabase { prepare(sql: string): PreparedQuery }
/** D1 batch is atomic: a failed statement rolls every statement back. */
export interface AtomicDatabase extends PreparedDatabase {
  batch(queries: PreparedQuery[]): Promise<unknown[]>;
}

class D1Query implements PreparedQuery {
  readonly database: D1Database;
  readonly statement: D1PreparedStatement;
  constructor(database: D1Database, statement: D1PreparedStatement) { this.database = database; this.statement = statement; }
  bind(...values: SqlValue[]): D1Query { return new D1Query(this.database, this.statement.bind(...values)); }
  first<T>(): Promise<T | null> { return this.statement.first<T>(); }
  all<T>(): Promise<{ results: T[] }> { return this.statement.all<T>(); }
  run(): Promise<{ meta: { changes: number } }> { return this.statement.run(); }
}
/** Narrow adapter keeps statement ownership while exposing real D1 atomic batch. */
export function atomicDatabaseForD1(db: D1Database): AtomicDatabase {
  return { prepare: sql => new D1Query(db, db.prepare(sql)), batch: queries => db.batch(queries.map(query => {
    if (!(query instanceof D1Query) || query.database !== db) throw new Error('Statements must belong to the same D1 database.');
    return query.statement;
  })) };
}

export type Cursor = Readonly<{ createdAt: number; id: string }>;
export type Page<T> = { records: T[]; next: Cursor | null };
function pageSize(limit: number): number {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Page size must be 1–100.');
  return limit;
}
function cursorValues(cursor: Cursor): [number, string] {
  if (!Number.isSafeInteger(cursor.createdAt) || cursor.createdAt < 0 || cursor.createdAt > 253402300799999
    || !cursor.id || cursor.id.length > 100) throw new RangeError('Invalid page cursor.');
  return [cursor.createdAt, cursor.id];
}

export async function quoteHistory(db: PreparedDatabase, inquiryId: string, limit = 25, cursor?: Cursor): Promise<Page<QuoteRow>> {
  pageSize(limit);
  const values: SqlValue[] = [inquiryId];
  const after = cursor ? ' AND (created_at, id) < (?, ?)' : '';
  if (cursor) values.push(...cursorValues(cursor));
  values.push(limit + 1);
  const { results } = await db.prepare(`SELECT * FROM quotes WHERE inquiry_id = ?${after} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .bind(...values).all<QuoteRow>();
  const records = results.slice(0, limit); const last = records.at(-1);
  return { records, next: results.length > limit && last ? { createdAt: last.created_at, id: last.id } : null };
}
