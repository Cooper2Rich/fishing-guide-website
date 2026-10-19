import type { ApprovalQuote, PriceVersion, RequestQuote } from '../domain/quotes.ts';
import type { InquiryRow, Tables } from './records.ts';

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

// Only identifiers in this server-owned allowlist enter SQL. Values always use bindings.
const KEYS = {
  administrators: ['id'], sessions: ['token_hash'], inquiries: ['id'], price_versions: ['id'], quotes: ['id'],
  approvals: ['id'], calendar_allocations: ['id'], checkout_attempts: ['id'], private_access: ['token_hash'],
  customer_link_issuances: ['id'], customer_sessions: ['token_hash'],
  provider_events: ['id'], payments: ['id'], refunds: ['id'], credits: ['id'], change_requests: ['id'],
  assets: ['id'], content: ['id'], square_cache: ['id'], outbox: ['id'], audit_entries: ['id'],
  deletion_markers: ['id'], usage_budgets: ['id'], budget_reservations: ['id'], submission_counters: ['id'],
  backup_manifests: ['id'], backup_asset_references: ['backup_id', 'asset_id'],
} as const satisfies { [K in keyof Tables]: readonly (keyof Tables[K])[] };

type TableKey<K extends keyof Tables> = Pick<Tables[K], Extract<(typeof KEYS)[K][number], keyof Tables[K]>>;
export class RecordRepository<K extends keyof Tables> {
  private readonly table: K;
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase, table: K) {
    if (!Object.hasOwn(KEYS, table)) throw new RangeError('Unknown storage table.');
    this.db = db; this.table = table;
  }
  /** Constraint errors propagate. Workflows must not report success after a failed write. */
  async insert(row: Tables[K]): Promise<void> {
    const entries = Object.entries(row);
    // Column names are still checked at runtime for untyped JavaScript callers.
    // Quoting permits no executable syntax; an unknown column is rejected by SQLite.
    if (!entries.length || entries.some(([key]) => !/^[a-z][a-z_]*$/.test(key))) throw new RangeError('Invalid record columns.');
    await this.db.prepare(`INSERT INTO ${this.table} (${entries.map(([key]) => `"${key}"`).join(',')}) VALUES (${entries.map(() => '?').join(',')})`)
      .bind(...entries.map(([, value]) => value as SqlValue)).run();
  }
  async get(key: TableKey<K>): Promise<Tables[K] | null> {
    const columns: readonly string[] = KEYS[this.table];
    return this.db.prepare(`SELECT * FROM ${this.table} WHERE ${columns.map(column => `${column} = ?`).join(' AND ')}`)
      .bind(...columns.map(column => (key as Record<string, SqlValue>)[column] ?? null)).first<Tables[K]>();
  }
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

/** Repositories do not authorize callers. Route/workflow services own permission and transaction boundaries. */
export class Repositories {
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase) { this.db = db; }
  records<K extends keyof Tables>(table: K): RecordRepository<K> { return new RecordRepository(this.db, table); }

  async inquiryByIntent(intent: string): Promise<InquiryRow | null> {
    return this.db.prepare('SELECT * FROM inquiries WHERE intent_key = ? AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=inquiries.id)').bind(intent).first<InquiryRow>();
  }

  /** Stable keyset pages: same-time rows use id as tie breaker; no OFFSET or unbounded list. */
  async inquiries(archived: boolean, limit = 25, cursor?: Cursor): Promise<Page<InquiryRow>> {
    pageSize(limit);
    const values: SqlValue[] = [archived ? 1 : 0];
    let after = '';
    if (cursor) { after = ' AND (created_at, id) < (?, ?)'; values.push(...cursorValues(cursor)); }
    values.push(limit + 1);
    const { results } = await this.db.prepare(`SELECT * FROM inquiries WHERE archived = ?${after} ORDER BY created_at DESC, id DESC LIMIT ?`)
      .bind(...values).all<InquiryRow>();
    const records = results.slice(0, limit);
    const last = records.at(-1);
    return { records, next: results.length > limit && last ? { createdAt: last.created_at, id: last.id } : null };
  }

  /** Visibility and follow-up edits never touch business, calendar, payment or outbox state. */
  async editInquiry(id: string, expectedVersion: number, edit: { archived: 0 | 1; followUp: string }, now: number): Promise<boolean> {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new RangeError('Expected version required.');
    const result = await this.db.prepare(`UPDATE inquiries SET archived = ?, follow_up = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND version = ?`).bind(edit.archived, edit.followUp, now, id, expectedVersion).run();
    return result.meta.changes === 1;
  }

  async insertPriceVersion(prices: PriceVersion, now: number, actorId: string | null): Promise<void> {
    await this.records('price_versions').insert({ id: prices.id, currency: prices.currency,
      rates_json: JSON.stringify(prices.rates), created_by: actorId, created_at: now });
  }

  async insertQuote(id: string, inquiryId: string, quote: RequestQuote | ApprovalQuote,
    originalQuoteId: string | null, now: number): Promise<void> {
    const b = quote.breakdown;
    const requestId = quote.stage === 'request' ? quote.requestId : quote.originalRequest.requestId;
    if (requestId !== inquiryId) throw new RangeError('Quote belongs to another inquiry.');
    await this.records('quotes').insert({ id, inquiry_id: inquiryId, stage: quote.stage, revision: quote.revision,
      price_version_id: b.priceVersion.id, original_quote_id: originalQuoteId, snapshot_json: JSON.stringify(quote),
      currency: b.currency, base_cents: b.baseCents, surcharge_cents: b.surchargeCents, total_cents: b.totalCents,
      deposit_cents: b.depositCents, balance_cents: b.balanceCents, created_at: now });
  }

  async quoteHistory(inquiryId: string, limit = 25, cursor?: Cursor): Promise<Page<Tables['quotes']>> {
    pageSize(limit);
    const values: SqlValue[] = [inquiryId];
    const after = cursor ? ' AND (created_at, id) < (?, ?)' : '';
    if (cursor) values.push(...cursorValues(cursor));
    values.push(limit + 1);
    const { results } = await this.db.prepare(`SELECT * FROM quotes WHERE inquiry_id = ?${after} ORDER BY created_at DESC, id DESC LIMIT ?`)
      .bind(...values).all<Tables['quotes']>();
    const records = results.slice(0, limit); const last = records.at(-1);
    return { records, next: results.length > limit && last ? { createdAt: last.created_at, id: last.id } : null };
  }
}

/** Compile-time proof that production D1 satisfies the tested query port. */
export function repositoriesForD1(db: D1Database): Repositories { return new Repositories(db); }
