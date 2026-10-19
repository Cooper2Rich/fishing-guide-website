-- One durable claimant per immutable approval, separate from provider op leases.
CREATE TABLE checkout_lifecycles (
 approval_id TEXT PRIMARY KEY NOT NULL REFERENCES approvals(id),
 inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
 lease_token TEXT,
 lease_until_at INTEGER,
 next_check_at INTEGER,
 exception_code TEXT,
 wake_sequence INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL,
 version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX checkout_lifecycle_due ON checkout_lifecycles(next_check_at,approval_id) WHERE next_check_at IS NOT NULL;
INSERT INTO checkout_lifecycles(approval_id,inquiry_id,next_check_at,updated_at)
 SELECT a.id,a.inquiry_id,a.created_at,a.created_at FROM approvals a JOIN inquiries i ON i.id=a.inquiry_id
 WHERE a.mode='online' AND i.business_state='awaiting-deposit'
 AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=a.inquiry_id);
CREATE TRIGGER checkout_lifecycle_start AFTER INSERT ON approvals WHEN NEW.mode='online'
BEGIN
 UPDATE checkout_lifecycles SET next_check_at=NULL WHERE inquiry_id=NEW.inquiry_id;
 INSERT INTO checkout_lifecycles(approval_id,inquiry_id,next_check_at,updated_at) VALUES(NEW.id,NEW.inquiry_id,NEW.created_at,NEW.created_at);
END;
CREATE INDEX checkout_approval_generation ON checkout_attempts(approval_id,generation);
CREATE INDEX stripe_details_checkout ON stripe_event_details(checkout_id,event_id);
CREATE TRIGGER checkout_event_wake AFTER INSERT ON stripe_event_details WHEN NEW.checkout_id IS NOT NULL
BEGIN UPDATE checkout_lifecycles SET next_check_at=(SELECT received_at FROM provider_events WHERE id=NEW.event_id),wake_sequence=wake_sequence+1
 WHERE approval_id=(SELECT a.id FROM approvals a JOIN checkout_attempts c ON c.inquiry_id=a.inquiry_id
   WHERE c.id=NEW.checkout_id ORDER BY a.revision DESC LIMIT 1); END;
CREATE TRIGGER checkout_identity_immutable BEFORE UPDATE ON checkout_attempts
WHEN NEW.id<>OLD.id OR NEW.inquiry_id<>OLD.inquiry_id OR NEW.approval_id<>OLD.approval_id
 OR NEW.generation<>OLD.generation OR NEW.environment<>OLD.environment
 OR NEW.replacement_operation_key<>OLD.replacement_operation_key
 OR NEW.native_expires_at<>OLD.native_expires_at OR NEW.created_at<>OLD.created_at
 OR (OLD.provider_session_id IS NOT NULL AND NEW.provider_session_id IS NOT OLD.provider_session_id)
BEGIN SELECT RAISE(ABORT,'checkout identity is immutable'); END;
-- The renewal reservation and immutable provider recipe are written atomically.
-- Even an independent caller cannot insert an additional payable generation.
CREATE TRIGGER checkout_generation_safe BEFORE INSERT ON checkout_attempts WHEN NEW.generation>1
 AND EXISTS(SELECT 1 FROM checkout_attempts WHERE approval_id=NEW.approval_id) AND (
 NEW.generation<>(SELECT COALESCE(MAX(generation),0)+1 FROM checkout_attempts WHERE inquiry_id=NEW.inquiry_id)
 OR NOT EXISTS(SELECT 1 FROM approvals a JOIN inquiries i ON i.id=a.inquiry_id
   JOIN checkout_lifecycles l ON l.approval_id=a.id
   JOIN calendar_allocations h ON h.approval_id=a.id AND h.kind='hold' AND h.state='active'
   WHERE a.id=NEW.approval_id AND a.inquiry_id=NEW.inquiry_id AND a.mode='online'
   AND a.revision=(SELECT MAX(revision) FROM approvals WHERE inquiry_id=i.id)
   AND i.business_state='awaiting-deposit' AND a.booking_deadline_at>NEW.created_at
   AND NEW.native_expires_at<=a.booking_deadline_at AND l.lease_until_at>NEW.created_at
   AND h.start_at=a.start_at AND h.end_at=a.end_at AND h.expires_at=a.booking_deadline_at)
 OR EXISTS(SELECT 1 FROM checkout_attempts WHERE inquiry_id=NEW.inquiry_id AND (state<>'expired' OR verified_at IS NULL))
 OR EXISTS(SELECT 1 FROM payments WHERE inquiry_id=NEW.inquiry_id AND state IN ('succeeded','pending','unknown'))
 OR EXISTS(SELECT 1 FROM stripe_event_details d JOIN checkout_attempts c ON c.id=d.checkout_id
   WHERE c.inquiry_id=NEW.inquiry_id AND (json_extract(d.verified_json,'$.paid')=1 OR json_extract(d.verified_json,'$.status')='complete')))
BEGIN SELECT RAISE(ABORT,'checkout renewal requires verified unpaid terminal attempts'); END;
CREATE TRIGGER checkout_reapproval_safe BEFORE INSERT ON checkout_attempts WHEN NEW.generation>1
 AND NOT EXISTS(SELECT 1 FROM checkout_attempts WHERE approval_id=NEW.approval_id) AND (
 NEW.generation<>(SELECT MAX(generation)+1 FROM checkout_attempts WHERE inquiry_id=NEW.inquiry_id)
 OR EXISTS(SELECT 1 FROM checkout_attempts WHERE inquiry_id=NEW.inquiry_id AND (state<>'expired' OR verified_at IS NULL))
 OR EXISTS(SELECT 1 FROM payments WHERE inquiry_id=NEW.inquiry_id AND state IN ('succeeded','pending','unknown'))
 OR EXISTS(SELECT 1 FROM stripe_event_details d JOIN checkout_attempts c ON c.id=d.checkout_id
   WHERE c.inquiry_id=NEW.inquiry_id AND (json_extract(d.verified_json,'$.paid')=1 OR json_extract(d.verified_json,'$.status')='complete')))
BEGIN SELECT RAISE(ABORT,'new approval requires reconciled prior checkout history'); END;
