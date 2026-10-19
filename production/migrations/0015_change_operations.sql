-- One movable position per original verified Stripe payment. Original receipts
-- remain immutable; later schedules reference the same position, never a copy.
ALTER TABLE credits ADD COLUMN current_approval_id TEXT REFERENCES approvals(id);
ALTER TABLE credits ADD COLUMN forfeited_at INTEGER;
CREATE UNIQUE INDEX credit_single_payment ON credits(original_payment_id);
CREATE UNIQUE INDEX credit_current_approval ON credits(current_approval_id) WHERE current_approval_id IS NOT NULL;
CREATE UNIQUE INDEX refund_single_payment ON refunds(payment_id);
CREATE TABLE change_operations (
 id TEXT PRIMARY KEY NOT NULL,
 inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
 request_id TEXT NOT NULL REFERENCES change_requests(id),
 approval_id TEXT NOT NULL REFERENCES approvals(id),
 replacement_id TEXT REFERENCES approvals(id),
 actor_id TEXT NOT NULL REFERENCES administrators(id),
 action TEXT NOT NULL CHECK(action IN ('cancel','retain','refund','transfer')),
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
 credit_id TEXT REFERENCES credits(id),
 refund_id TEXT REFERENCES refunds(id),
 created_at INTEGER NOT NULL,
 UNIQUE(request_id)
) STRICT;
CREATE TRIGGER change_operation_immutable BEFORE UPDATE ON change_operations
BEGIN SELECT RAISE(ABORT,'change operation is immutable'); END;
CREATE TRIGGER credit_origin_immutable BEFORE UPDATE ON credits
WHEN NEW.id<>OLD.id OR NEW.original_payment_id<>OLD.original_payment_id OR NEW.source_inquiry_id<>OLD.source_inquiry_id
 OR NEW.amount_cents<>OLD.amount_cents OR NEW.currency<>OLD.currency OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'credit origin is immutable'); END;
CREATE TRIGGER refund_origin_immutable BEFORE UPDATE ON refunds
WHEN NEW.id<>OLD.id OR NEW.payment_id<>OLD.payment_id OR NEW.operation_key<>OLD.operation_key
 OR NEW.amount_cents<>OLD.amount_cents OR NEW.currency<>OLD.currency OR NEW.requested_by<>OLD.requested_by
 OR OLD.provider_refund_id IS NOT NULL AND NEW.provider_refund_id IS NOT OLD.provider_refund_id
 OR OLD.state='succeeded' AND NEW.state<>'succeeded'
BEGIN SELECT RAISE(ABORT,'refund origin is immutable'); END;
-- A signed refund event can beat the original POST response. Validate every
-- identity before binding the provider ID, then consume it in that same batch.
DROP TRIGGER stripe_refund_fact_scope;
CREATE TRIGGER stripe_refund_fact_scope BEFORE INSERT ON stripe_event_details
WHEN NEW.refund_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=NEW.refund_id AND p.environment='preview'
 AND p.provider='stripe' AND p.state='succeeded' AND p.kind='deposit' AND p.amount_cents=7500 AND p.currency='USD'
 AND p.provider_payment_id=json_extract(NEW.verified_json,'$.payment') AND p.inquiry_id=json_extract(NEW.verified_json,'$.booking')
 AND r.id=json_extract(NEW.verified_json,'$.refund') AND (r.provider_refund_id IS NULL OR r.provider_refund_id=json_extract(NEW.verified_json,'$.id'))
 AND r.amount_cents=7500 AND r.currency='USD' AND json_extract(NEW.verified_json,'$.amount')=7500 AND json_extract(NEW.verified_json,'$.currency')='USD')
BEGIN SELECT RAISE(ABORT,'refund event identity mismatch'); END;
CREATE INDEX refund_inbox_due ON provider_events(state,received_at,id) WHERE event_type LIKE 'refund.%';
