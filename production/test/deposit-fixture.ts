import type { AtomicDatabase } from '../src/storage/repositories.ts';
import type { setupCheckout } from './checkout-fixture.ts';

export async function paid(db: AtomicDatabase, checkout: Awaited<ReturnType<typeof setupCheckout>>, event = 'evt_historical', now = checkout.clock()) {
  const { attempt, approval, booking, generation } = checkout.session.metadata;
  const eventId = 'stripe-' + event;
  const paymentId = 'fixture-payment';
  const fact = JSON.stringify({
    id: checkout.session.id, attempt, approval, booking, generation: Number(generation),
    expires: checkout.session.expires_at * 1000, amount: 7500, currency: 'USD',
    status: 'complete', paid: true, payment: 'pi_deposit_fixture',
  });
  await db.batch([
    db.prepare("INSERT INTO provider_events(id,provider,environment,provider_event_id,event_type,payload_hash,state,occurred_at,received_at,processed_at) VALUES(?,'stripe','preview',?,'checkout.session.completed',?,'processed',?,?,?)").bind(eventId, event, 'a'.repeat(64), now, now, now),
    db.prepare('INSERT INTO stripe_event_details(event_id,checkout_id,verified_json) VALUES(?,?,?)').bind(eventId, attempt, fact),
    db.prepare("INSERT INTO payments(id,inquiry_id,checkout_id,provider,environment,provider_payment_id,operation_key,provider_event_id,kind,amount_cents,currency,state,occurred_at,received_at) VALUES(?,?,?,'stripe','preview','pi_deposit_fixture',?,?,'deposit',7500,'USD','succeeded',?,?)")
      .bind(paymentId, booking, attempt, paymentId, eventId, now, now),
    db.prepare('INSERT INTO deposit_confirmations(inquiry_id,approval_id,payment_id,event_id,allocation_id,mutation_nonce,confirmed_at) VALUES(?,?,?,?,?,?,?)')
      .bind(booking, approval, paymentId, eventId, checkout.input.operation + '-lock', crypto.randomUUID(), now),
    db.prepare("UPDATE checkout_attempts SET state='paid',provider_payment_id='pi_deposit_fixture' WHERE id=?").bind(attempt),
    db.prepare("UPDATE calendar_allocations SET kind='reservation',expires_at=NULL WHERE approval_id=?").bind(approval),
    db.prepare("UPDATE inquiries SET business_state='confirmed',version=version+1 WHERE id=?").bind(booking),
    db.prepare("UPDATE private_access SET revoked_at=? WHERE inquiry_id=? AND scope='payment-only'").bind(now, booking),
  ]);
}
