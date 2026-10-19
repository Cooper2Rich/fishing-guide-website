import type { RuntimeEnv } from './env.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import { json } from './http.ts';
import { depositStatements } from './deposits.ts';
import { refundEventStatements } from './change-money.ts';
import { boundedText, digest, object, opaque, refundResult, sessionResult, stripeConfig, StripeError, STRIPE_VERSION } from './stripe.ts';

/** Authenticate exact raw UTF-8 bytes BEFORE JSON parsing or database access.
 * Timestamp freshness concerns delivery, not event occurrence (which may be old). */
export async function verifyStripeSignature(raw: string, header: string, secret: string, now: number): Promise<void> {
  if (!header || header.length > 1024) throw new StripeError('mismatch');
  const parts = header.split(',').map(part => part.trim().split('='));
  const timestamps = parts.filter(part => part[0] === 't');
  const timestamp = timestamps[0]?.[1];
  if (timestamps.length !== 1 || !timestamp || !/^\d{1,12}$/.test(timestamp)
    || Math.abs(now - Number(timestamp) * 1000) > 300_000) throw new StripeError('mismatch');
  const signatures = parts.filter(part => part[0] === 'v1' && /^[a-f0-9]{64}$/.test(part[1] ?? '')).map(part => part[1]!);
  if (!signatures.length || signatures.length > 8) throw new StripeError('mismatch');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const signed = new TextEncoder().encode(`${timestamp}.${raw}`);
  let valid = false;
  for (const signature of signatures) { const bytes = new Uint8Array(signature.match(/../g)!.map(hex => parseInt(hex, 16)));
    valid = await crypto.subtle.verify('HMAC', key, bytes, signed) || valid; }
  if (!valid) throw new StripeError('mismatch');
}

/** Durable normalized inbox only. US-014/019 consume matched facts in the same
 * transaction as confirmation/refund mutations; HTTP/browser success is never
 * payment proof. Failed/unmatched facts remain visible for reconciliation. */
export async function receiveStripeEvent(db: AtomicDatabase, raw: string, now: number): Promise<'received' | 'processed' | 'failed' | 'ignored'> {
  const event = object(JSON.parse(raw));
  if (!opaque(event.id) || !event.id.startsWith('evt_') || event.object !== 'event' || event.livemode !== false
    || event.api_version !== STRIPE_VERSION || event.account !== undefined || event.context !== undefined
    || typeof event.type !== 'string' || event.type.length > 100 || !Number.isSafeInteger(event.created)
    || Number(event.created) < 0 || Number(event.created) * 1000 > now + 300_000) throw new StripeError('mismatch');
  const id = `stripe-${event.id}`; const hash = await digest(raw);
  let state: 'received' | 'failed' | 'ignored' = 'ignored'; let checkout: string | null = null; let refund: string | null = null;
  let verified: Record<string, unknown> = {};
  const supported = ['checkout.session.completed', 'checkout.session.expired', 'refund.created', 'refund.updated', 'refund.failed'].includes(event.type);
  if (supported) {
    try {
      const value = object(object(event.data).object); const metadata = object(value.metadata);
      if (event.type.startsWith('checkout.session.')) {
        if (!opaque(metadata.attempt)) throw new StripeError('mismatch');
        const row = await db.prepare(`SELECT c.*, a.booking_deadline_at deadline FROM checkout_attempts c JOIN approvals a
          ON a.id=c.approval_id AND a.inquiry_id=c.inquiry_id WHERE c.id=?`).bind(metadata.attempt)
          .first<{ id: string; inquiry_id: string; approval_id: string; generation: number; environment: string;
            provider_session_id: string | null; native_expires_at: number; deadline: number }>();
        if (!row || row.environment !== 'preview' || row.provider_session_id !== value.id || row.native_expires_at > row.deadline) throw new StripeError('mismatch');
        const result = sessionResult(value, { booking: row.inquiry_id, approval: row.approval_id, attempt: row.id,
          generation: row.generation, expires: row.native_expires_at });
        if (event.type === 'checkout.session.completed' && result.status !== 'complete'
          || event.type === 'checkout.session.expired' && result.status !== 'expired') throw new StripeError('mismatch');
        checkout = row.id;
        verified = { kind: 'checkout', booking: row.inquiry_id, approval: row.approval_id, attempt: row.id,
          generation: row.generation, amount: 7500, currency: 'USD', ...result, url: null };
      } else {
        if (!opaque(metadata.refund)) throw new StripeError('mismatch');
        const row = await db.prepare(`SELECT r.id, r.provider_refund_id, r.amount_cents, r.currency, p.inquiry_id,
          p.provider_payment_id, p.environment, p.provider FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=?`)
          .bind(metadata.refund).first<{ id: string; provider_refund_id: string | null; amount_cents: number; currency: string;
            inquiry_id: string; provider_payment_id: string; environment: string; provider: string }>();
        if (!row || row.environment !== 'preview' || row.provider !== 'stripe' || row.amount_cents !== 7500 || row.currency !== 'USD'
          || row.provider_refund_id !== null && row.provider_refund_id !== value.id) throw new StripeError('mismatch');
        const result = refundResult(value, row.provider_payment_id, row.inquiry_id, row.id);
        if (event.type === 'refund.failed' && result.status !== 'failed') throw new StripeError('mismatch');
        refund = row.id; verified = { kind: 'refund', booking: row.inquiry_id, refund: row.id, amount: 7500, currency: 'USD', ...result };
      }
      state = 'received';
    } catch {
      state = 'failed'; checkout = null; refund = null;
      // Retain only opaque unresolved identifiers, explicitly UNMATCHED. A valid
      // event may beat persistence of a lost create response. Its reference and
      // original operation can then be reconciled without retaining raw data.
      verified = { kind: 'unmatched' };
      try { const value = object(object(event.data).object); const metadata = object(value.metadata);
        for (const [name, field] of Object.entries({ objectId: value.id, attempt: metadata.attempt, refund: metadata.refund,
          booking: metadata.booking, approval: metadata.approval })) { if (opaque(field)) verified[name] = field; }
      } catch { /* Invalid structure still has a durable event ID/hash. */ }
    }
  }
  await db.batch([
    db.prepare(`INSERT INTO provider_events(id,provider,environment,provider_event_id,event_type,payload_hash,state,occurred_at,received_at,
      processed_at,attempts,next_attempt_at,exception_code) VALUES (?,'stripe','preview',?,?,?,?,?,?,NULL,0,?,?)
      ON CONFLICT(provider,environment,provider_event_id) DO NOTHING`).bind(id, event.id, event.type, hash, state,
        Number(event.created) * 1000, now, state === 'received' ? now : null, state === 'failed' ? 'reconcile-required' : null),
    // Abort the WHOLE batch on event-ID collision before financial mutations.
    // A mismatch must not commit effects and only then fail the HTTP request.
    db.prepare('UPDATE provider_events SET payload_hash=NULL WHERE id=? AND payload_hash<>?').bind(id,hash),
    db.prepare(`INSERT INTO stripe_event_details(event_id,checkout_id,refund_id,verified_json)
      SELECT id,?,?,? FROM provider_events WHERE id=? AND payload_hash=?
      AND NOT EXISTS(SELECT 1 FROM deletion_markers WHERE record_kind='inquiry' AND deleted_record_id=json_extract(?,'$.booking'))
      ON CONFLICT(event_id) DO NOTHING`)
      .bind(checkout, refund, JSON.stringify(verified), id, hash, JSON.stringify(verified)),
    // A confirmed deletion cannot be undone by a delayed signed duplicate.
    // Keep only the unlinked opaque event ID/hash, never rebuild its recipe.
    db.prepare(`UPDATE provider_events SET state='ignored',exception_code=NULL,processed_at=? WHERE id=?
      AND NOT EXISTS(SELECT 1 FROM stripe_event_details WHERE event_id=provider_events.id)
      AND EXISTS(SELECT 1 FROM deletion_markers WHERE record_kind='inquiry' AND deleted_record_id=?)`)
      .bind(now,id,typeof verified.booking==='string'?verified.booking:''),
    ...depositStatements(db,id,now),
    ...refundEventStatements(db,id,now),
  ]);
  const stored = await db.prepare('SELECT payload_hash,state FROM provider_events WHERE id=?').bind(id)
    .first<{ payload_hash: string; state: 'received' | 'processed' | 'failed' | 'ignored' }>();
  if (!stored || stored.payload_hash !== hash) throw new StripeError('mismatch');
  return stored.state;
}

export async function stripeWebhookRoute(request: Request, env: RuntimeEnv, now = Date.now()): Promise<Response | null> {
  if (new URL(request.url).pathname !== '/api/stripe/webhook') return null;
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
  const config = stripeConfig(env);
  if (!config || !env.DB) return json({ error: 'unavailable', message: 'Online payment is unavailable. Call Tyson at (903) 286-3878.' }, 503);
  let raw: string; let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  try {
    raw = await Promise.race([boundedText(request.body, 65_536, controller.signal), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new StripeError('mismatch')); }, 10_000);
    })]);
    await verifyStripeSignature(raw, request.headers.get('Stripe-Signature') ?? '', config.webhookSecret, now);
    // Environment check remains inside receiveStripeEvent before any SQL.
  } catch { return json({ error: 'invalid_event' }, 400); }
  finally { clearTimeout(timer); }
  try { await receiveStripeEvent(atomicDatabaseForD1(env.DB), raw, now); return json({ received: true }); }
  catch (error) { return json({ error: error instanceof StripeError || error instanceof SyntaxError ? 'invalid_event' : 'intake_unavailable' },
    error instanceof StripeError || error instanceof SyntaxError ? 400 : 503); }
}
