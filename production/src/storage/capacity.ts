import type { AtomicDatabase, PreparedDatabase, PreparedQuery } from './repositories.ts';
import type { BudgetRow, ReservationRow } from './records.ts';

export const PHONE_FALLBACK = { message: 'Call Tyson at (903) 286-3878', href: 'tel:+19032863878' } as const;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const MAX_USAGE_AGE = 300_000;
type Purpose = ReservationRow['purpose'];
export type ReservationCost = Readonly<{ budgetId: string; units: number; mediaUnits?: number }>;
export type CapacityStatus = { level: 'ready' | 'warning' | 'paused' | 'unavailable'; reason: string;
  phone: typeof PHONE_FALLBACK; used: number; reserved: number; warningAt: number; pauseAt: number };

function integer(value: number, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError('Invalid capacity units or time.');
}
function key(value: string): void {
  if (!value || value.length > 128) throw new RangeError('Bounded operation key required.');
}
function thresholds(budget: BudgetRow): { warning: number; pause: number; hard: number } {
  const limit = budget.resource === 'resend' ? Math.min(budget.limit_units,
    budget.window_end_at - budget.window_start_at <= DAY ? 100 : 3000) : budget.limit_units;
  switch (budget.resource) {
    case 'd1-storage': return { warning: Math.min(limit, 150_000_000), pause: Math.min(limit, 200_000_000), hard: limit };
    case 'r2-storage': return { warning: Math.min(limit, 6_000_000_000) * 0.5, pause: Math.min(limit, 6_000_000_000), hard: Math.min(limit, 5_999_999_999) };
    case 'r2-class-a': return { warning: Math.min(limit, 100) * 0.5, pause: Math.min(limit, 100) + 1, hard: Math.min(limit, 100) };
    default: return { warning: limit * 0.5, pause: limit * 0.75, hard: limit };
  }
}
/** Display/advisory only. SQL admission always repeats checks at the write boundary. */
export function capacityStatus(budget: BudgetRow | null, now: number, units = 0, purpose: Purpose = 'new-work'): CapacityStatus {
  integer(now); integer(units);
  const limits = budget ? thresholds(budget) : { warning: 0, pause: 0, hard: 0 };
  const base = { phone: PHONE_FALLBACK, used: budget?.used ?? 0, reserved: budget?.reserved ?? 0,
    warningAt: limits.warning, pauseAt: limits.pause };
  if (!budget || budget.state !== 'fresh' || budget.measured_at > now || now - budget.measured_at > MAX_USAGE_AGE || budget.fresh_until_at < now
    || now < budget.window_start_at || now >= budget.window_end_at) {
    return { ...base, level: 'unavailable', reason: 'Usage is unknown, stale, paused or outside its measured window.' };
  }
  const headroom = purpose === 'new-work' ? Math.max(budget.backup_headroom,budget.resource==='r2-storage'?2_097_152:budget.resource==='r2-class-a'?2:0) : 0;
  const total = budget.used + budget.reserved + units + headroom;
  if (total > limits.hard || (purpose === 'new-work' && (total >= limits.pause
    || (budget.resource === 'r2-storage' && budget.backup_headroom === 0)))) {
    return { ...base, level: 'paused', reason: 'Capacity is reserved for existing bookings and recovery.' };
  }
  return { ...base, level: total >= limits.warning ? 'warning' : 'ready',
    reason: total >= limits.warning ? 'Tyson should review remaining capacity.' : 'Measured capacity available.' };
}

/** A plan is worst-case cost INCLUDING retries, SQL/provider overhead and future
 * confirmation/expiry emails. Include both daily AND monthly Resend budgets.
 * Read/write/request allowances must be account-wide measurements, including
 * preview and other use. Refreshing a measurement must retain active reservations.
 * These internal primitives never infer a successful provider measurement.
 */
export class Capacity {
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase) { this.db = db; }
  /** Trusted measurement ingestion only; CAS refuses to overwrite settlement
   * since the observation began. Preserve every outstanding reservation. */
  measurementStatement(budgetId: string, expectedVersion: number, used: number, measuredAt: number, freshUntil: number): PreparedQuery {
    key(budgetId); integer(expectedVersion, 1); integer(used); integer(measuredAt); integer(freshUntil);
    if (freshUntil < measuredAt || freshUntil - measuredAt > MAX_USAGE_AGE) throw new RangeError('Bounded measurement freshness required.');
    return this.db.prepare(`UPDATE usage_budgets SET used = ?, measured_at = ?, fresh_until_at = ?, state = 'fresh', version = version + 1
      WHERE id = ? AND version = ?`).bind(used, measuredAt, freshUntil, budgetId, expectedVersion);
  }
  reserveStatements(operation: string, purpose: Purpose, costs: readonly ReservationCost[], now: number, expiresAt: number): PreparedQuery[] {
    key(operation); integer(now); integer(expiresAt);
    if (expiresAt <= now || costs.length < 1 || costs.length > 20 || new Set(costs.map(c => c.budgetId)).size !== costs.length) {
      throw new RangeError('A bounded unique cost plan and future expiry are required.');
    }
    return costs.map(cost => {
      key(cost.budgetId); integer(cost.units, 1); integer(cost.mediaUnits ?? 0);
      if ((cost.mediaUnits ?? 0) > cost.units) throw new RangeError('Media units exceed total storage cost.');
      return this.db.prepare(`INSERT INTO budget_reservations
        (id, budget_id, operation_key, purpose, units, media_units, state, created_at, expires_at, version)
        VALUES (?, ?, ?, ?, ?, ?, 'reserved', ?, ?, 1)
        ON CONFLICT(budget_id, operation_key) DO NOTHING`)
        .bind(`${operation}:${cost.budgetId}`, cost.budgetId, operation, purpose, cost.units, cost.mediaUnits ?? 0, now, expiresAt);
    });
  }
  finishStatement(operation: string, budgetId: string, state: 'settled' | 'released'): PreparedQuery {
    key(operation); key(budgetId);
    return this.db.prepare(`UPDATE budget_reservations SET state = ?, version = version + 1
      WHERE operation_key = ? AND budget_id = ? AND state = 'reserved'`).bind(state, operation, budgetId);
  }
  /** No automatic expiry release: an unknown provider outcome may have consumed
   * the cost. Reconcile it, then explicitly settle/release each reserved item. */
  async expired(now: number, limit = 25): Promise<ReservationRow[]> {
    integer(now); integer(limit, 1); if (limit > 100) throw new RangeError('Bounded page required.');
    return (await this.db.prepare(`SELECT * FROM budget_reservations WHERE state = 'reserved'
      AND expires_at <= ? ORDER BY expires_at, id LIMIT ?`).bind(now, limit).all<ReservationRow>()).results;
  }
}

export async function reserveCapacity(db: AtomicDatabase, operation: string, purpose: Purpose,
  costs: readonly ReservationCost[], now: number, expiresAt: number): Promise<void> {
  await db.batch(new Capacity(db).reserveStatements(operation, purpose, costs, now, expiresAt));
}

/** Hour-scoped HMAC resists dictionary recovery and linking the same IP across
 * hours. Secret is a server-only random >=256-bit key; never persist/log raw IP.
 * No X-Forwarded-For or browser field is trusted: caller uses CF-Connecting-IP.
 */
export async function privateIpHourDigest(ip: string, secret: Uint8Array, now: number): Promise<string> {
  integer(now);
  if (secret.length < 32 || !ip || ip.length > 64) throw new RangeError('IP and private abuse key required.');
  const key = await crypto.subtle.importKey('raw', new Uint8Array(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`intake-ip:${Math.floor(now / HOUR)}:${ip}`));
  return Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('');
}

export type SubmissionReceipt = { intent_hash: string; reference: string; created_at: number };
export class SubmissionQuota {
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase) { this.db = db; }
  /** Batch with business record, quote, capacity and outbox. AFTER INSERT
   * charging runs only for a new receipt, so replays never spend quota again. */
  acceptStatement(intentHash: string, reference: string, ipHourHash: string, now: number): PreparedQuery {
    integer(now);
    if (![intentHash, ipHourHash].every(hash => /^[a-f0-9]{64}$/.test(hash)) || !reference || reference.length > 100) {
      throw new RangeError('Opaque intent digest, reference and rotating IP digest required.');
    }
    return this.db.prepare(`INSERT INTO submission_receipts (intent_hash, reference, ip_hour_hash, created_at, ip_expires_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(intent_hash) DO NOTHING`)
      .bind(intentHash, reference, ipHourHash, now, (Math.floor(now / HOUR) + 1) * HOUR);
  }
  async accepted(intentHash: string): Promise<SubmissionReceipt | null> {
    return this.db.prepare('SELECT intent_hash, reference, created_at FROM submission_receipts WHERE intent_hash = ? AND NOT EXISTS(SELECT 1 FROM inquiries i JOIN deletion_jobs j ON j.inquiry_id=i.id WHERE i.reference=submission_receipts.reference)')
      .bind(intentHash).first<SubmissionReceipt>();
  }
  /** Call in bounded one-minute maintenance passes; no personal identifier lives
   * beyond its short window except until this next cleanup pass completes. */
  cleanupStatements(now: number, limit = 100): PreparedQuery[] {
    integer(now); integer(limit, 1); if (limit > 100) throw new RangeError('Bounded cleanup required.');
    return [this.db.prepare(`UPDATE submission_receipts SET ip_hour_hash = NULL WHERE intent_hash IN
      (SELECT intent_hash FROM submission_receipts WHERE ip_hour_hash IS NOT NULL AND ip_expires_at <= ? LIMIT ?)`)
      .bind(now, limit), this.db.prepare(`DELETE FROM submission_counters WHERE id IN
      (SELECT id FROM submission_counters WHERE expires_at <= ? ORDER BY expires_at, id LIMIT ?)`)
      .bind(now, limit)];
  }
}

/** Compile-time proof: use the same atomic statements with actual Worker D1. */
export function capacityForD1(db: D1Database): Capacity { return new Capacity(db); }
