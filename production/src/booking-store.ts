import { INITIAL_PRICES } from './domain/quotes.ts';
import type { RequestQuote } from './domain/quotes.ts';
import type { BookingInput } from './domain/validation.ts';
import { Capacity, capacityStatus, DAY, SubmissionQuota } from './storage/capacity.ts';
import { Outbox } from './storage/outbox.ts';
import type { AtomicDatabase, PreparedDatabase, SqlValue } from './storage/repositories.ts';
import { CLOSED_READINESS, currentServicePolicy } from './readiness.ts';
export { currentPrices } from './prices.ts';
import type { BudgetRow } from './storage/records.ts';

/** Worst-case local intake costs, including bounded SQL overhead and mail retries.
 * Mail stays reserved for the later sender; intake costs are conservatively settled.
 * These are resource reservations, never calendar allocations or a trip hold. */
export const INTAKE_COSTS = [
  { budgetId: 'intake-requests', units: 3 }, { budgetId: 'intake-reads', units: 200 },
  { budgetId: 'intake-writes', units: 60 }, { budgetId: 'intake-storage', units: 30000 },
  { budgetId: 'intake-cpu', units: 100 },
  { budgetId: 'intake-mail-day', units: 30 }, { budgetId: 'intake-mail-month', units: 30 },
] as const;

export async function intakeCapacityAvailable(db: PreparedDatabase, now: number): Promise<boolean> {
  try {
    const { results } = await db.prepare('SELECT * FROM usage_budgets WHERE id IN (' + INTAKE_COSTS.map(() => '?').join(',') + ')').bind(...INTAKE_COSTS.map(cost => cost.budgetId)).all<BudgetRow>();
    return INTAKE_COSTS.every(cost => ['ready', 'warning'].includes(capacityStatus(results.find(row => row.id === cost.budgetId) ?? null, now, cost.units).level));
  } catch { return false; }
}

export type SafeReceipt = { reference: string; quote: RequestQuote; receivedAt: number };
export async function acceptedReceipt(db: PreparedDatabase, intentHash: string): Promise<SafeReceipt | null> {
  const accepted = await new SubmissionQuota(db).accepted(intentHash);
  if (!accepted) return null;
  const row = await db.prepare(`SELECT q.snapshot_json FROM quotes q JOIN inquiries i ON i.id = q.inquiry_id
    WHERE i.reference = ? AND q.stage = 'request' AND q.revision = 1`).bind(accepted.reference).first<{ snapshot_json: string }>();
  if (!row) throw new Error('Accepted receipt is incomplete.');
  return { reference: accepted.reference, quote: JSON.parse(row.snapshot_json) as RequestQuote, receivedAt: accepted.created_at };
}

export async function privateReceipt(db: PreparedDatabase, reference: string, accessHash: string, now: number): Promise<SafeReceipt | null> {
  const row = await db.prepare(`SELECT i.intent_key FROM private_access a JOIN inquiries i ON i.id = a.inquiry_id
    WHERE a.token_hash = ? AND a.scope = 'receipt' AND i.reference = ? AND a.revoked_at IS NULL AND a.expires_at > ?`)
    .bind(accessHash, reference, now).first<{ intent_key: string }>();
  return row ? acceptedReceipt(db, row.intent_key) : null;
}

/** One batch owns the entire acceptance boundary. Concurrent same-intent losers
 * roll back their quota/capacity and then read the winning immutable receipt. */
export async function saveBooking(db: AtomicDatabase, input: BookingInput, quote: RequestQuote,
  intentHash: string, ipHash: string, accessHash: string, now: number, readinessVersion?: string): Promise<SafeReceipt> {
  const prior = await acceptedReceipt(db, intentHash);
  if (prior) return prior;
  const snapshot = quote.breakdown.tripOffering;
  const seasonal = snapshot ? snapshot.seasonMode === 'seasonal' : input.selection.kind === 'fishing' && input.selection.species !== 'bass';
  let seasonalSnapshot: unknown;
  if (seasonal && snapshot) {
    seasonalSnapshot = { version: String(snapshot.version), windows: snapshot.seasons ?? (snapshot.season ? [snapshot.season] : []) };
  } else if (seasonal) {
    const policy = await currentServicePolicy(db, input.selection, input.preferredDate, now, true);
    if (!readinessVersion || policy.version !== readinessVersion || Object.keys(policy.errors).length) throw new Error('Service readiness changed.');
    seasonalSnapshot = { version: policy.version, windows: policy.context.seasonalWindows?.filter(w => w.species === (input.selection.kind === 'fishing' ? input.selection.species : '') && (input.selection.kind === 'fishing' && (input.selection.lake === 'discussion' || input.selection.lake === w.lake)) && w.startsOn <= input.preferredDate && input.preferredDate <= w.endsOn) };
  }
  const id = quote.requestId;
  const prices = quote.breakdown.priceVersion;
  const b = quote.breakdown;
  const insert = (table: string, columns: string, values: SqlValue[]) => db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${values.map(() => '?').join(',')})`).bind(...values);
  // Reserve actual serialized UTF-8 (including JSON escapes) in addition to
  // the established intake envelope and a bounded row/index overhead.
  const costs = INTAKE_COSTS.map(cost => cost.budgetId === 'intake-storage' && seasonal ? { ...cost,
    units: cost.units + (snapshot ? 2 : 1) * new TextEncoder().encode(JSON.stringify(seasonalSnapshot)).byteLength + 1000 } : cost);
  const capacity = new Capacity(db);
  const queries = [new SubmissionQuota(db).acceptStatement(intentHash, id, ipHash, now),
    ...capacity.reserveStatements(id, 'new-work', costs, now, now + DAY),
    db.prepare(`INSERT INTO price_versions (id,currency,rates_json,created_by,created_at)
      SELECT ?,'USD',?,NULL,? WHERE ? = ? AND EXISTS (SELECT 1 FROM current_prices WHERE singleton = 1 AND price_version_id IS NULL)
      ON CONFLICT(id) DO NOTHING`)
      .bind(INITIAL_PRICES.id, JSON.stringify(INITIAL_PRICES.rates), Date.UTC(2026, 9, 18), prices.id, INITIAL_PRICES.id),
    db.prepare(`INSERT INTO inquiries (id,reference,intent_key,kind,name,email,phone,notes,details_json,created_at,received_at,updated_at)
      VALUES (CASE WHEN (SELECT COALESCE(price_version_id,?) FROM current_prices WHERE singleton = 1) = ?
        AND (? = 0 OR (SELECT version FROM trip_catalog WHERE singleton = 1) = ?)
        AND (? = 0 OR (SELECT COALESCE(version_id,?) FROM current_service_readiness WHERE singleton = 1) = ?)
        THEN ? ELSE NULL END,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(INITIAL_PRICES.id, prices.id, snapshot ? 1 : 0, snapshot?.catalogVersion ?? 0, seasonal && !snapshot ? 1 : 0, CLOSED_READINESS, readinessVersion ?? CLOSED_READINESS, id, id, intentHash, input.selection.kind, input.contact.name, input.contact.email, input.contact.phone, input.contact.notes,
        JSON.stringify({ selection: b.selection, preferredDate: input.preferredDate, equipment: input.equipment, equipmentNotes: input.equipmentNotes, appointmentNotes: input.appointmentNotes, ...(seasonalSnapshot ? { seasonalReadiness: seasonalSnapshot } : {}) }), now, now, now),
    insert('quotes', 'id,inquiry_id,stage,revision,price_version_id,original_quote_id,snapshot_json,currency,base_cents,surcharge_cents,total_cents,deposit_cents,balance_cents,created_at',
      [`${id}-quote`, id, 'request', 1, prices.id, null, JSON.stringify(quote), 'USD', b.baseCents, b.surchargeCents, b.totalCents, b.depositCents, b.balanceCents, now]),
    insert('private_access', 'token_hash,inquiry_id,scope,expires_at,revoked_at,created_at', [accessHash, id, 'receipt', now + DAY, null, now]),
    new Outbox(db).enqueueStatement({ id: `${id}-alert`, inquiryId: id, eventKey: `${id}:received`, recipientKey: 'tyson',
      template: 'staff-request-received', payload: { reference: id, kind: input.selection.kind } }, now),
    ...costs.filter(cost => !cost.budgetId.includes('mail')).map(cost => capacity.finishStatement(id, cost.budgetId, 'settled'))];
  try { await db.batch(queries); }
  catch (error) { const winner = await acceptedReceipt(db, intentHash); if (winner) return winner; throw error; }
  const receipt = await acceptedReceipt(db, intentHash);
  if (!receipt) throw new Error('No durable receipt.');
  return receipt;
}
