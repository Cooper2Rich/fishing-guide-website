import type { PreparedDatabase, PreparedQuery } from './repositories.ts';
import { DAY } from './capacity.ts';

export type MailIntent = Readonly<{ id: string; inquiryId: string | null; eventKey: string; recipientKey: string;
  template: string; payload: Readonly<Record<string, unknown>> }>;
function bounded(value: string, length: number): void {
  if (!value || value.length > length) throw new RangeError('Bounded opaque outbox identifier required.');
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
}
