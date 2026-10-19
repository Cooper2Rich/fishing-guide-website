-- No raw event, private link, credential, contact or card payload is retained.
CREATE TABLE stripe_operations (
  operation_key TEXT PRIMARY KEY NOT NULL CHECK(length(operation_key) BETWEEN 1 AND 128),
  environment TEXT NOT NULL CHECK(environment = 'preview'),
  kind TEXT NOT NULL CHECK(kind IN ('checkout-create','checkout-expire','refund-create')),
  target_id TEXT NOT NULL CHECK(length(target_id) BETWEEN 1 AND 128),
  request_json TEXT NOT NULL CHECK(json_valid(request_json) AND length(request_json) <= 8000),
  state TEXT NOT NULL CHECK(state IN ('pending','sending','unknown','succeeded','failed','reconcile')),
  result_json TEXT CHECK(json_valid(result_json) AND length(result_json) <= 4000),
  created_at INTEGER NOT NULL CHECK(created_at >= 0),
  updated_at INTEGER NOT NULL CHECK(updated_at >= created_at),
  lease_until_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER,
  exception_code TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  UNIQUE(environment, kind, target_id)
) STRICT;
CREATE INDEX stripe_operations_due ON stripe_operations(state, next_attempt_at, operation_key);
CREATE TRIGGER stripe_operation_identity BEFORE UPDATE ON stripe_operations
WHEN NEW.operation_key <> OLD.operation_key OR NEW.environment <> OLD.environment OR NEW.kind <> OLD.kind
  OR NEW.target_id <> OLD.target_id OR NEW.request_json <> OLD.request_json OR NEW.created_at <> OLD.created_at
BEGIN SELECT RAISE(ABORT, 'provider operation identity is immutable'); END;
CREATE TABLE stripe_event_details (
  event_id TEXT PRIMARY KEY NOT NULL REFERENCES provider_events(id) ON DELETE CASCADE,
  checkout_id TEXT REFERENCES checkout_attempts(id),
  refund_id TEXT REFERENCES refunds(id),
  verified_json TEXT NOT NULL CHECK(json_valid(verified_json) AND length(verified_json) <= 4000)
) STRICT;
-- Recheck the matched identity inside the event/detail write transaction.
CREATE TRIGGER stripe_checkout_fact_scope BEFORE INSERT ON stripe_event_details
WHEN NEW.checkout_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM checkout_attempts c JOIN approvals a ON a.id=c.approval_id AND a.inquiry_id=c.inquiry_id
  WHERE c.id=NEW.checkout_id AND c.environment='preview'
    AND c.id=json_extract(NEW.verified_json,'$.attempt') AND c.inquiry_id=json_extract(NEW.verified_json,'$.booking')
    AND c.approval_id=json_extract(NEW.verified_json,'$.approval') AND c.generation=json_extract(NEW.verified_json,'$.generation')
    AND c.provider_session_id=json_extract(NEW.verified_json,'$.id') AND c.native_expires_at=json_extract(NEW.verified_json,'$.expires')
    AND c.native_expires_at<=a.booking_deadline_at AND json_extract(NEW.verified_json,'$.amount')=7500
    AND json_extract(NEW.verified_json,'$.currency')='USD')
BEGIN SELECT RAISE(ABORT, 'checkout event identity mismatch'); END;
CREATE TRIGGER stripe_refund_fact_scope BEFORE INSERT ON stripe_event_details
WHEN NEW.refund_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=NEW.refund_id AND p.environment='preview'
    AND p.provider='stripe' AND p.provider_payment_id=json_extract(NEW.verified_json,'$.payment')
    AND p.inquiry_id=json_extract(NEW.verified_json,'$.booking') AND r.id=json_extract(NEW.verified_json,'$.refund')
    AND r.provider_refund_id=json_extract(NEW.verified_json,'$.id') AND r.amount_cents=7500 AND r.currency='USD'
    AND json_extract(NEW.verified_json,'$.amount')=7500 AND json_extract(NEW.verified_json,'$.currency')='USD')
BEGIN SELECT RAISE(ABORT, 'refund event identity mismatch'); END;
