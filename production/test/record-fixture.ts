import type { ApprovalQuote, PriceVersion, RequestQuote } from '../src/domain/quotes.ts';
import type { AccessRow, AdministratorRow, AllocationRow, ApprovalRow, BudgetRow, CheckoutRow, InquiryRow, OutboxRow, PaymentRow, PriceVersionRow, QuoteRow, SessionRow } from '../src/storage/records.ts';
import type { PreparedDatabase, SqlValue } from '../src/storage/repositories.ts';

// Only identifiers in this server-owned allowlist enter SQL. Values always use bindings.
type Tables = {
  administrators: AdministratorRow; approvals: ApprovalRow; calendar_allocations: AllocationRow;
  checkout_attempts: CheckoutRow; inquiries: InquiryRow; outbox: OutboxRow; payments: PaymentRow;
  price_versions: PriceVersionRow; private_access: AccessRow; quotes: QuoteRow; sessions: SessionRow; usage_budgets: BudgetRow;
};

const tokenTables = new Set<keyof Tables>(['sessions', 'private_access']);
type TableKey<K extends keyof Tables> = K extends 'sessions' | 'private_access' ? { token_hash: string } : { id: string };
class RecordRepository<K extends keyof Tables> {
  private readonly table: K;
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase, table: K) {
    if (!/^[a-z_]+$/.test(table)) throw new RangeError('Invalid fixture table.');
    this.db = db; this.table = table;
  }
  /** Use the same constraints as production when seeding test records. */
  async insert(row: Tables[K]): Promise<void> {
    const entries = Object.entries(row);
    // Column names are still checked at runtime for untyped JavaScript callers.
    // Quoting permits no executable syntax; an unknown column is rejected by SQLite.
    if (!entries.length || entries.some(([key]) => !/^[a-z][a-z_]*$/.test(key))) throw new RangeError('Invalid record columns.');
    await this.db.prepare(`INSERT INTO ${this.table} (${entries.map(([key]) => `"${key}"`).join(',')}) VALUES (${entries.map(() => '?').join(',')})`)
      .bind(...entries.map(([, value]) => value as SqlValue)).run();
  }
  async get(key: TableKey<K>): Promise<Tables[K] | null> {
    const column = tokenTables.has(this.table) ? 'token_hash' : 'id';
    const value = 'id' in key ? key.id : key.token_hash;
    return this.db.prepare(`SELECT * FROM ${this.table} WHERE ${column} = ?`).bind(value).first<Tables[K]>();
  }
}

export class FixtureRecords {
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase) { this.db = db; }
  records<K extends keyof Tables>(table: K): RecordRepository<K> { return new RecordRepository(this.db, table); }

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

}
