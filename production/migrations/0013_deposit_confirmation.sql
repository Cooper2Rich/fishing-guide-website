-- Financial identity survives inbox retries, archive and delivery failures.
CREATE TABLE deposit_confirmations (
 inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
 approval_id TEXT PRIMARY KEY NOT NULL REFERENCES approvals(id),
 payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id),
 event_id TEXT NOT NULL UNIQUE REFERENCES provider_events(id),
 allocation_id TEXT NOT NULL UNIQUE REFERENCES calendar_allocations(id),
 mutation_nonce TEXT NOT NULL UNIQUE,
 confirmed_at INTEGER NOT NULL
) STRICT;
CREATE INDEX deposit_confirmation_inquiry ON deposit_confirmations(inquiry_id,confirmed_at);
CREATE INDEX deposit_inbox_due ON provider_events(state,received_at,id) WHERE event_type='checkout.session.completed';
CREATE TRIGGER deposit_confirmation_immutable BEFORE UPDATE ON deposit_confirmations
BEGIN SELECT RAISE(ABORT,'deposit confirmation is immutable'); END;
CREATE TRIGGER deposit_confirmation_retained BEFORE DELETE ON deposit_confirmations
BEGIN SELECT RAISE(ABORT,'deposit confirmation is retained'); END;
CREATE TABLE offline_collections (
 payment_id TEXT PRIMARY KEY NOT NULL REFERENCES payments(id),
 approval_id TEXT NOT NULL REFERENCES approvals(id),
 actor_id TEXT NOT NULL REFERENCES administrators(id),
 method TEXT NOT NULL CHECK(method IN ('cash','check','bank-transfer','other-direct')),
 collected_at INTEGER NOT NULL CHECK(collected_at >= 0),
 recorded_at INTEGER NOT NULL CHECK(recorded_at >= collected_at),
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64)
) STRICT;
CREATE TRIGGER offline_collection_immutable BEFORE UPDATE ON offline_collections
BEGIN SELECT RAISE(ABORT,'offline collection is immutable'); END;
CREATE TRIGGER offline_collection_retained BEFORE DELETE ON offline_collections
BEGIN SELECT RAISE(ABORT,'offline collection is retained'); END;
CREATE TRIGGER payment_identity_immutable BEFORE UPDATE ON payments
WHEN NEW.id<>OLD.id OR NEW.inquiry_id<>OLD.inquiry_id OR NEW.checkout_id IS NOT OLD.checkout_id
 OR NEW.provider<>OLD.provider OR NEW.environment<>OLD.environment OR NEW.provider_payment_id IS NOT OLD.provider_payment_id
 OR NEW.operation_key<>OLD.operation_key OR NEW.kind<>OLD.kind OR NEW.amount_cents<>OLD.amount_cents
 OR NEW.currency<>OLD.currency OR (OLD.state='succeeded' AND NEW.state<>'succeeded')
BEGIN SELECT RAISE(ABORT,'payment identity is immutable'); END;
CREATE VIEW verified_checkout_events AS
 SELECT e.id event_id,e.payload_hash,e.event_type,e.occurred_at,e.received_at,e.state event_state,
 c.id checkout_id,c.inquiry_id,c.approval_id,c.native_expires_at,c.created_at attempt_created_at,
 json_extract(d.verified_json,'$.payment') payment,
 json_extract(d.verified_json,'$.paid') paid,json_extract(d.verified_json,'$.status') status
 FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id
 JOIN checkout_attempts c ON c.id=d.checkout_id
 WHERE e.provider='stripe' AND e.environment='preview' AND c.environment='preview'
 AND e.event_type='checkout.session.completed';
