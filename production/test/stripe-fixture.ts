import { STRIPE_VERSION, stripeConfig } from '../src/stripe.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { seedCustomerAccess } from './customer-fixture.ts';
import { STAFF_NOW, staffEnv } from './staff-fixture.ts';
export const STRIPE_NOW = STAFF_NOW;
export const STRIPE_ENV = { ...staffEnv, STRIPE_SANDBOX_ENABLED: 'true', STRIPE_SECRET_KEY: `sk_test_${'a'.repeat(24)}`,
  STRIPE_WEBHOOK_SECRET: `whsec_${'b'.repeat(24)}`, STRIPE_RETURN_ORIGIN: 'https://preview.invalid' };
export const STRIPE_CONFIG = stripeConfig(STRIPE_ENV)!;
export const EXPECTED = { booking: 'PAY-SAMPLE', approval: 'pay-approval', attempt: 'pay-checkout', generation: 1, expires: STRIPE_NOW + 3_600_000 };
export function stripeSession(overrides: Record<string, unknown> = {}) {
  return { id: 'cs_test_synthetic', object: 'checkout.session', livemode: false, mode: 'payment', currency: 'usd', amount_total: 7500,
    client_reference_id: EXPECTED.booking, metadata: { booking: EXPECTED.booking, approval: EXPECTED.approval, attempt: EXPECTED.attempt,
      generation: '1', environment: 'preview' }, payment_method_types: ['card'], payment_link: null, recovered_from: null, after_expiration: null,
    status: 'open', payment_status: 'unpaid', payment_intent: null, created: STRIPE_NOW / 1000, expires_at: EXPECTED.expires / 1000,
    url: 'https://checkout.stripe.com/c/pay/synthetic', ...overrides };
}
export function stripeEvent(id = 'evt_synthetic', value: Record<string, unknown> = stripeSession({ status: 'complete', payment_status: 'paid', payment_intent: 'pi_synthetic', url: null }),
  overrides: Record<string, unknown> = {}) {
  return { id, object: 'event', api_version: STRIPE_VERSION, livemode: false, type: 'checkout.session.completed', created: STRIPE_NOW / 1000,
    data: { object: value }, ...overrides };
}
export async function signature(raw: string, now = STRIPE_NOW): Promise<string> {
  const t = String(Math.floor(now / 1000));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(STRIPE_CONFIG.webhookSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`));
  return `t=${t},v1=${Array.from(new Uint8Array(signed), b => b.toString(16).padStart(2, '0')).join('')}`;
}
export async function seedStripe(db: AtomicDatabase) {
  await db.prepare(`INSERT INTO administrators(id,google_subject,role,created_at) VALUES ('owner-fixture','synthetic-tyson','tyson',?)`).bind(STRIPE_NOW).run();
  await seedCustomerAccess(db, STRIPE_NOW);
  await db.prepare("UPDATE inquiries SET business_state='preparing-approval' WHERE id='PAY-SAMPLE'").run();
  await db.prepare("UPDATE checkout_attempts SET state='provisioning' WHERE id='pay-checkout'").run();
}
export function refundValue(overrides: Record<string, unknown> = {}) {
  return { id: 're_synthetic', object: 'refund', amount: 7500, currency: 'usd', payment_intent: 'pi_synthetic', created: STRIPE_NOW / 1000,
    status: 'pending', metadata: { booking: EXPECTED.booking, refund: 'refund-synthetic', environment: 'preview' }, ...overrides };
}
