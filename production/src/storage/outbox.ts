import type { AtomicDatabase, PreparedDatabase, PreparedQuery } from './repositories.ts';
import type { OutboxRow, ProviderEventRow } from './records.ts';
import { DAY } from './capacity.ts';

const MINUTE = 60_000;
const RETRY_MINUTES = [1, 5, 15, 60] as const;
export type ExceptionCode = 'provider-unavailable' | 'provider-timeout' | 'provider-transient'
  | 'provider-permanent' | 'retry-exhausted' | 'delivery-bounced' | 'reconcile-required';
/** Attempts includes the just-completed attempt. Never schedule past 24 hours. */
export function nextRetry(attempts: number, now: number, retryUntil: number): number | null {
  if (!Number.isSafeInteger(attempts) || attempts < 1 || !Number.isSafeInteger(now) || !Number.isSafeInteger(retryUntil)) {
    throw new RangeError('Valid attempt and UTC times required.');
  }
  const due = now + (RETRY_MINUTES[attempts - 1] ?? 60) * MINUTE;
  return due <= retryUntil ? due : null;
}
export type MailIntent = Readonly<{ id: string; inquiryId: string | null; eventKey: string; recipientKey: string;
  template: string; payload: Readonly<Record<string, unknown>> }>;
function bounded(value: string, length: number): void {
  if (!value || value.length > length) throw new RangeError('Bounded opaque outbox identifier required.');
}
function pageSize(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Bounded page required.');
}

export class Outbox {
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase) { this.db = db; }
  /** Append this to the SAME D1 batch as the business mutation. Only opaque
   * recipient keys belong here; resolve configured/approved recipients at send.
   * Keep payload minimal and exclude private URLs, tokens and raw provider data. */
  enqueueStatement(intent: MailIntent, now: number): PreparedQuery {
    bounded(intent.id, 100); bounded(intent.eventKey, 128); bounded(intent.recipientKey, 254); bounded(intent.template, 100);
    const payload = JSON.stringify(intent.payload);
    if (payload.length > 8000 || !Number.isSafeInteger(now) || now < 0) throw new RangeError('Bounded payload and UTC time required.');
    return this.db.prepare(`INSERT INTO outbox (id, inquiry_id, event_key, recipient_key, template, payload_json,
      state, provider_message_id, attempts, next_attempt_at, retry_until_at, lease_until_at, exception_code,
      created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, 0, ?, ?, NULL, NULL, ?, ?, 1)
      ON CONFLICT(event_key, recipient_key) DO NOTHING`)
      .bind(intent.id, intent.inquiryId, intent.eventKey, intent.recipientKey, intent.template, payload, now, now + DAY, now, now);
  }
  async byEvent(event: string, recipient: string): Promise<OutboxRow | null> {
    return this.db.prepare('SELECT * FROM outbox WHERE event_key = ? AND recipient_key = ?').bind(event, recipient).first<OutboxRow>();
  }
  async due(now: number, limit = 25): Promise<OutboxRow[]> {
    pageSize(limit);
    return (await this.db.prepare(`SELECT * FROM outbox WHERE NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=outbox.inquiry_id) AND state IN ('pending', 'sending') AND next_attempt_at <= ?
      AND (lease_until_at IS NULL OR lease_until_at <= ?) ORDER BY next_attempt_at, id LIMIT ?`)
      .bind(now, now, limit).all<OutboxRow>()).results;
  }
  /** CAS lease fences concurrent consumers. Resend must later use the same
   * event/recipient idempotency key after a lost response or lease recovery. */
  async claim(row: OutboxRow, now: number): Promise<OutboxRow | null> {
    const result = await this.db.prepare(`UPDATE outbox SET state = 'sending', attempts = attempts + 1,
      lease_until_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?
      AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=outbox.inquiry_id) AND state IN ('pending','sending') AND next_attempt_at <= ? AND retry_until_at >= ?
      AND (lease_until_at IS NULL OR lease_until_at <= ?)`)
      .bind(now + MINUTE, now, row.id, row.version, now, now, now).run();
    if (result.meta.changes !== 1) return null;
    return this.db.prepare('SELECT * FROM outbox WHERE id = ?').bind(row.id).first<OutboxRow>();
  }
  async complete(row: OutboxRow, now: number, outcome: MailOutcome): Promise<boolean> {
    const due = outcome.kind === 'transient' ? nextRetry(row.attempts, now, row.retry_until_at) : null;
    const state = outcome.kind === 'sent' ? 'sent' : outcome.kind === 'obsolete' ? 'suppressed'
      : outcome.kind === 'transient' && due !== null ? 'pending' : 'failed';
    const code = outcome.kind === 'transient' ? due === null ? 'retry-exhausted' : outcome.code
      : outcome.kind === 'permanent' ? 'provider-permanent' : null;
    const result = await this.db.prepare(`UPDATE outbox SET state = ?, provider_message_id = ?, next_attempt_at = ?,
      lease_until_at = NULL, exception_code = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND version = ? AND state = 'sending' AND lease_until_at > ?`)
      .bind(state, outcome.kind === 'sent' ? outcome.messageId : null, due ?? now, code, now, row.id, row.version, now).run();
    return result.meta.changes === 1;
  }
  /** Verified delivery webhook only. A successful send never claims delivery. */
  async delivery(messageId: string, state: 'delivered' | 'bounced', now: number): Promise<boolean> {
    const result = await this.db.prepare(`UPDATE outbox SET state = ?, exception_code = ?, updated_at = ?, version = version + 1
      WHERE provider_message_id = ? AND state = 'sent'`)
      .bind(state, state === 'bounced' ? 'delivery-bounced' : null, now, messageId).run();
    return result.meta.changes === 1;
  }
  exhaustStatement(now: number): PreparedQuery {
    return this.db.prepare(`UPDATE outbox SET state = 'failed', exception_code = 'retry-exhausted', lease_until_at = NULL,
      updated_at = ?, version = version + 1 WHERE id IN (SELECT id FROM outbox WHERE NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=outbox.inquiry_id) AND state IN ('pending','sending')
      AND retry_until_at < ? AND (lease_until_at IS NULL OR lease_until_at <= ?) ORDER BY next_attempt_at, id LIMIT 100)`)
      .bind(now, now, now);
  }
  async exceptions(limit = 25): Promise<OutboxRow[]> {
    pageSize(limit);
    return (await this.db.prepare(`SELECT * FROM outbox WHERE state IN ('failed','bounced')
      ORDER BY updated_at, id LIMIT ?`).bind(limit).all<OutboxRow>()).results;
  }
}

export type MailOutcome = { kind: 'sent'; messageId: string } | { kind: 'obsolete' }
  | { kind: 'transient'; code: 'provider-unavailable' | 'provider-timeout' | 'provider-transient' }
  | { kind: 'permanent' };
export type MailTransport = { available: boolean; send(row: OutboxRow, options: { signal: AbortSignal; idempotencyKey: string }): Promise<MailOutcome> };
/** Safe default, including preview. No fetch, mail or other API call. */
export const UNAVAILABLE_MAIL: MailTransport = { available: false,
  send: () => Promise.resolve({ kind: 'transient', code: 'provider-unavailable' }) };

/** Caller must validate current booking/deadline/recipient and atomically reserve
 * both email windows before allowing dispatch. Revalidation runs on EVERY retry.
 * Returning false suppresses obsolete intent. Existing booking state is never
 * undone when a provider is down. Provider adapters are later, launch-gated work.
 */
export async function dispatchMail(outbox: Outbox, candidate: OutboxRow, now: number,
  revalidate: (row: OutboxRow) => Promise<boolean>, transport: MailTransport = UNAVAILABLE_MAIL,
  clock: () => number = Date.now): Promise<boolean> {
  const startedAt = clock();
  const row = await outbox.claim(candidate, now);
  if (!row) return false;
  let outcome: MailOutcome;
  try {
    if (!await revalidate(row)) outcome = { kind: 'obsolete' };
    else if (!transport.available) outcome = { kind: 'transient', code: 'provider-unavailable' };
    else {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        outcome = await Promise.race([transport.send(row, { signal: controller.signal, idempotencyKey: row.id }),
          new Promise<MailOutcome>(resolve => { timer = setTimeout(() => { controller.abort();
            resolve({ kind: 'transient', code: 'provider-timeout' }); }, 10_000); })]);
      } finally { clearTimeout(timer); }
    }
  } catch { outcome = { kind: 'transient', code: 'provider-transient' }; }
  return outbox.complete(row, now + Math.max(0, clock() - startedAt), outcome);
}

/** Financial recovery exceptions remain durable after the automatic retry
 * window. Only verified reconciliation may mark them processed/ignored. */
export class ProviderRecovery {
  private readonly db: PreparedDatabase;
  constructor(db: PreparedDatabase) { this.db = db; }
  async fail(event: ProviderEventRow, now: number, permanent = false): Promise<boolean> {
    const due = permanent ? null : nextRetry(event.attempts + 1, now, event.received_at + DAY);
    const result = await this.db.prepare(`UPDATE provider_events SET state = 'failed', attempts = attempts + 1,
      next_attempt_at = ?, exception_code = ? WHERE id = ? AND attempts = ? AND state IN ('received','processing','failed')`)
      .bind(due, permanent ? 'provider-permanent' : due === null ? 'reconcile-required' : 'provider-transient', event.id, event.attempts).run();
    return result.meta.changes === 1;
  }
  async exceptions(limit = 25): Promise<ProviderEventRow[]> {
    pageSize(limit);
    return (await this.db.prepare(`SELECT * FROM provider_events WHERE state = 'failed'
      ORDER BY received_at, id LIMIT ?`).bind(limit).all<ProviderEventRow>()).results;
  }
}

export function outboxForD1(db: D1Database): Outbox { return new Outbox(db); }
/** Compile-time proof of atomic D1 compatibility for later workflow batches. */
export async function appendMail(db: AtomicDatabase, intent: MailIntent, now: number): Promise<void> {
  await db.batch([new Outbox(db).enqueueStatement(intent, now)]);
}
