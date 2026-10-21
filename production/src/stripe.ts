import type { RuntimeEnv } from './env.ts';
import { customerPath } from './customer-access.ts';

export const STRIPE_VERSION = '2026-09-30.endive';
export const STRIPE_TIMEOUT = 10_000;
export type StripeConfig = Readonly<{ key: string; webhookSecret: string; origin: string; environment: 'preview' }>;
/** Live activation is intentionally unavailable. This switch is independent of other providers. */
export function stripeConfig(env: RuntimeEnv): StripeConfig | null {
  if (env.APP_ENV !== 'preview' || env.PROVIDER_MODE !== 'disabled' || env.STRIPE_SANDBOX_ENABLED !== 'true'
    // Absolute end rejects trailing line terminators as well as other malformed keys.
    || !/^(?:sk|rk)_test_[A-Za-z0-9]{16,200}(?![\s\S])/.test(env.STRIPE_SECRET_KEY ?? '')
    || !/^whsec_[A-Za-z0-9]{16,200}$/.test(env.STRIPE_WEBHOOK_SECRET ?? '')) return null;
  try {
    const origin = new URL(env.STRIPE_RETURN_ORIGIN ?? '');
    if (origin.protocol !== 'https:' || origin.origin !== env.STRIPE_RETURN_ORIGIN || origin.username || origin.password) return null;
    return { key: env.STRIPE_SECRET_KEY!, webhookSecret: env.STRIPE_WEBHOOK_SECRET!, origin: origin.origin, environment: 'preview' };
  } catch { return null; }
}
export class StripeError extends Error {
  readonly code: 'unavailable' | 'unknown' | 'permanent' | 'mismatch' | 'unsafe-expiry';
  constructor(code: StripeError['code']) { super(`Stripe ${code}`); this.code = code; }
}
export function opaque(value: unknown): value is string { return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value); }
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new StripeError('mismatch');
  return value as Record<string, unknown>;
}
export async function digest(raw: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))), n => n.toString(16).padStart(2, '0')).join('');
}
/** Streaming byte bound also applies when Content-Length is absent or dishonest. */
export async function boundedText(body: ReadableStream<Uint8Array> | null, maximum = 65_536, signal?: AbortSignal): Promise<string> {
  if (!body) throw new StripeError('mismatch');
  const reader = body.getReader(); const chunks: Uint8Array[] = []; let length = 0;
  if (signal?.aborted) { await reader.cancel(); throw new StripeError('unknown'); }
  const abort = () => { void reader.cancel(); }; signal?.addEventListener('abort', abort, { once: true });
  try { for (;;) { const item = await reader.read(); if (item.done) break;
    length += item.value.length; if (length > maximum) throw new StripeError('mismatch'); chunks.push(item.value); }
  } finally { signal?.removeEventListener('abort', abort); await reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}
export type CheckoutExpectation = Readonly<{ booking: string; approval: string; attempt: string; generation: number; expires: number }>;
export type Session = Readonly<{ id: string; payment: string | null; status: 'open' | 'complete' | 'expired'; paid: boolean;
  created: number; expires: number; url: string | null }>;
export function sessionResult(value: unknown, expected: CheckoutExpectation): Session {
  const s = object(value); const m = object(s.metadata);
  const created = Number(s.created) * 1000; const expires = Number(s.expires_at) * 1000;
  const recovery = s.after_expiration === null || object(s.after_expiration).recovery === undefined
    || object(object(s.after_expiration).recovery).enabled === false;
  if (!opaque(s.id) || !s.id.startsWith('cs_test_') || s.object !== 'checkout.session' || s.livemode !== false
    || s.mode !== 'payment' || s.currency !== 'usd' || s.amount_total !== 7500 || s.client_reference_id !== expected.booking
    || m.booking !== expected.booking || m.approval !== expected.approval || m.attempt !== expected.attempt
    || m.generation !== String(expected.generation) || m.environment !== 'preview'
    || !Array.isArray(s.payment_method_types) || s.payment_method_types.length !== 1 || s.payment_method_types[0] !== 'card'
    || s.payment_link !== null || s.recovered_from !== null || !recovery
    || !['open', 'complete', 'expired'].includes(String(s.status)) || !['paid', 'unpaid'].includes(String(s.payment_status))
    || !Number.isSafeInteger(s.created) || !Number.isSafeInteger(s.expires_at)
    || !Number.isSafeInteger(created) || !Number.isSafeInteger(expires) || created < 0
    || expires !== expected.expires || expires - created < 1_800_000 || expires - created > 86_400_000
    || (s.payment_intent !== null && (!opaque(s.payment_intent) || !s.payment_intent.startsWith('pi_')))
    || (s.payment_status === 'paid' && (!s.payment_intent || s.status !== 'complete'))) throw new StripeError('mismatch');
  let url: string | null = null;
  if (s.url !== null) { const parsed = new URL(String(s.url));
    if (parsed.origin !== 'https://checkout.stripe.com' || parsed.username || parsed.password) throw new StripeError('mismatch'); url = parsed.href; }
  return { id: s.id, payment: s.payment_intent as string | null, status: s.status as Session['status'], paid: s.payment_status === 'paid', created, expires, url };
}
export function checkoutBody(expected: CheckoutExpectation, deadline: number, now: number, origin: string): string {
  if (![expected.booking, expected.approval, expected.attempt].every(opaque) || !Number.isSafeInteger(expected.generation) || expected.generation < 1
    || !Number.isSafeInteger(deadline) || !Number.isSafeInteger(now) || !Number.isSafeInteger(expected.expires)
    || expected.expires % 1000 !== 0 || expected.expires > deadline
    // Preflight against this instant, then verify Stripe's actual creation time.
    // Latency rejection must surface to review, never extend the chosen deadline.
    || expected.expires < Math.ceil(now / 1000) * 1000 + 1_800_000
    || expected.expires > Math.floor(now / 1000) * 1000 + 86_400_000) throw new StripeError('unsafe-expiry');
  const body = new URLSearchParams({ mode: 'payment', 'allowed_payment_method_types[0]': 'card',
    'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '7500',
    'line_items[0][price_data][product_data][name]': 'Approved trip deposit', 'line_items[0][quantity]': '1',
    'wallet_options[link][display]': 'never',
    'after_expiration[recovery][enabled]': 'false', 'adaptive_pricing[enabled]': 'false',
    'automatic_tax[enabled]': 'false', allow_promotion_codes: 'false', client_reference_id: expected.booking,
    expires_at: String(expected.expires / 1000), success_url: `${origin}${customerPath('payment-only', expected.booking)}`,
    cancel_url: `${origin}${customerPath('payment-only', expected.booking)}` });
  const metadata = { booking: expected.booking, approval: expected.approval, attempt: expected.attempt,
    generation: String(expected.generation), environment: 'preview' };
  for (const [key, value] of Object.entries(metadata)) { body.set(`metadata[${key}]`, value); body.set(`payment_intent_data[metadata][${key}]`, value); }
  return body.toString();
}
/** Fixed host and paths only; no SDK automatic retries, redirects or raw provider errors. */
export class Stripe {
  readonly config: StripeConfig | null; private readonly transport: typeof fetch;
  constructor(config: StripeConfig | null, transport: typeof fetch = fetch.bind(globalThis)) { this.config = config; this.transport = transport; }
  async request(path: string, body?: string, key?: string): Promise<unknown> {
    if (!this.config) throw new StripeError('unavailable');
    if (!/^\/v1\/(checkout\/sessions(?:\/cs_test_[A-Za-z0-9_]+(?:\/expire)?)?|refunds(?:\/re_[A-Za-z0-9_]+)?)$/.test(path)
      || (body !== undefined && !opaque(key))) throw new StripeError('mismatch');
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([(async () => {
      const headers: Record<string, string> = { Authorization: `Bearer ${this.config!.key}`, 'Stripe-Version': STRIPE_VERSION };
      if (body !== undefined) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; headers['Idempotency-Key'] = key!; }
      const response = await this.transport(`https://api.stripe.com${path}`, { method: body === undefined ? 'GET' : 'POST', headers,
        ...(body === undefined ? {} : { body }), redirect: 'manual', signal: controller.signal });
      if (!response.ok) throw new StripeError(response.status >= 500 || [408, 409, 429].includes(response.status) ? 'unknown' : 'permanent');
      return JSON.parse(await boundedText(response.body, 65_536, controller.signal));
    })(), new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new StripeError('unknown')); }, STRIPE_TIMEOUT); })]);
    } catch (error) { if (error instanceof StripeError) throw error; throw new StripeError('unknown'); }
    finally { clearTimeout(timer); }
  }
  async session(id: string, expected: CheckoutExpectation): Promise<Session> {
    if (!opaque(id) || !id.startsWith('cs_test_')) throw new StripeError('mismatch');
    const result = sessionResult(await this.request(`/v1/checkout/sessions/${id}`), expected);
    if (result.id !== id) throw new StripeError('mismatch'); return result;
  }
  async refund(id: string, payment: string, booking: string, refund: string): Promise<RefundResult> {
    if (!opaque(id) || !id.startsWith('re_')) throw new StripeError('mismatch');
    const result = refundResult(await this.request(`/v1/refunds/${id}`), payment, booking, refund);
    if (result.id !== id) throw new StripeError('mismatch'); return result;
  }
}

export type RefundResult = Readonly<{ id: string; payment: string; status: string; created: number }>;
export function refundResult(value: unknown, payment: string, booking: string, refund: string): RefundResult {
  const r = object(value); const m = object(r.metadata);
  if (r.object !== 'refund' || !opaque(r.id) || !r.id.startsWith('re_') || r.payment_intent !== payment || r.amount !== 7500
    || r.currency !== 'usd' || m.booking !== booking || m.refund !== refund || m.environment !== 'preview'
    || !['pending', 'succeeded', 'failed', 'canceled', 'requires_action'].includes(String(r.status))
    || !Number.isSafeInteger(r.created) || Number(r.created) < 0) throw new StripeError('mismatch');
  return { id: r.id, payment, status: String(r.status), created: Number(r.created) * 1000 };
}
