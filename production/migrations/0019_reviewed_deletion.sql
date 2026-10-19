-- Customer-record deletion is a separate, atomic reviewed operation. These
-- witnesses are internal transaction state, never an authority from a form.
ALTER TABLE deletion_markers ADD COLUMN fingerprint TEXT;
ALTER TABLE deletion_markers ADD COLUMN reviewed_version INTEGER;
ALTER TABLE deletion_markers ADD COLUMN submission_key TEXT;
CREATE TABLE deletion_reviews (
 operation_key TEXT PRIMARY KEY NOT NULL, inquiry_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES administrators(id), version INTEGER NOT NULL,
 fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX deletion_review_inquiry ON deletion_reviews(inquiry_id);
CREATE TRIGGER deletion_review_immutable BEFORE UPDATE ON deletion_reviews BEGIN SELECT RAISE(ABORT,'Deletion review is immutable'); END;
CREATE TRIGGER deletion_marker_immutable BEFORE UPDATE ON deletion_markers BEGIN SELECT RAISE(ABORT,'Deletion marker is immutable'); END;
CREATE TRIGGER deletion_marker_retained BEFORE DELETE ON deletion_markers BEGIN SELECT RAISE(ABORT,'Deletion marker is retained'); END;
CREATE INDEX deletion_submission ON deletion_markers(submission_key) WHERE submission_key IS NOT NULL;
CREATE INDEX stripe_details_booking ON stripe_event_details(json_extract(verified_json,'$.booking'));
CREATE INDEX stripe_operations_target ON stripe_operations(target_id);
CREATE INDEX mail_events_outbox ON mail_delivery_events(outbox_id);
CREATE TABLE deletion_permits (
 inquiry_id TEXT PRIMARY KEY NOT NULL, version INTEGER NOT NULL, checked_at INTEGER NOT NULL
) STRICT;
-- This is an operation envelope, never a limit on retained business history.
-- Saturate each indexed path to bound work; oversized deletion requires the
-- isolated private recovery workflow rather than dropping history silently.
CREATE VIEW deletion_workload AS SELECT i.id,1+
 (SELECT count(*) FROM (SELECT 1 FROM quotes WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM approvals WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM payments WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM checkout_attempts WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM private_access WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM calendar_allocations WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM outbox WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM audit_entries WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM approval_preparations WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM checkout_lifecycles WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM deposit_confirmations WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM change_requests WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM change_operations WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM notification_schedule WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM deletion_reviews WHERE inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM credits WHERE source_inquiry_id=i.id OR target_inquiry_id=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM refunds WHERE payment_id IN(SELECT id FROM payments WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM offline_collections WHERE payment_id IN(SELECT id FROM payments WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM mail_recipes WHERE outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM mail_dispatches WHERE outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM mail_delivery_events WHERE outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=i.id) OR message_id IN(SELECT provider_message_id FROM outbox WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM customer_link_issuances WHERE token_hash IN(SELECT token_hash FROM private_access WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM customer_sessions WHERE access_hash IN(SELECT token_hash FROM private_access WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM stripe_event_details WHERE checkout_id IN(SELECT id FROM checkout_attempts WHERE inquiry_id=i.id) OR refund_id IN(SELECT r.id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.inquiry_id=i.id) OR json_extract(verified_json,'$.booking')=i.id LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM stripe_operations WHERE target_id IN(SELECT id FROM checkout_attempts WHERE inquiry_id=i.id) OR target_id IN(SELECT id FROM payments WHERE inquiry_id=i.id) OR target_id IN(SELECT json_extract(draft_json,'$.attempt') FROM approval_preparations WHERE inquiry_id=i.id) LIMIT 1001))+
 (SELECT count(*) FROM (SELECT 1 FROM submission_receipts WHERE reference=i.reference LIMIT 1001)) row_count FROM inquiries i;
-- Static money predicate, reused by review, live delete, and isolated recovery.
-- Completed/no-show deposits are consumed; cancellation retained credit is not.
CREATE VIEW financial_deletion_blocks AS SELECT i.id FROM inquiries i WHERE
 EXISTS(SELECT 1 FROM credits c WHERE (c.source_inquiry_id=i.id OR c.target_inquiry_id=i.id)
  AND (c.source_inquiry_id IS NOT c.target_inquiry_id OR c.state IN ('transfer-pending','transferred','refund-pending')
   OR c.state='available' AND c.forfeited_at IS NULL AND i.business_state NOT IN ('completed','no-show')))
 OR EXISTS(SELECT 1 FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.inquiry_id=i.id AND r.state<>'succeeded')
 OR EXISTS(SELECT 1 FROM change_requests c WHERE c.inquiry_id=i.id AND c.state IN ('requested','reviewing'))
 OR EXISTS(SELECT 1 FROM payments p WHERE p.inquiry_id=i.id AND (p.state IN ('pending','unknown')
  OR p.state='succeeded' AND p.kind='deposit' AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.state='succeeded')
   AND NOT EXISTS(SELECT 1 FROM credits c WHERE c.original_payment_id=p.id AND c.forfeited_at IS NOT NULL)
   AND (i.business_state NOT IN ('completed','no-show') OR p.provider='stripe' AND NOT EXISTS(SELECT 1 FROM deposit_confirmations d WHERE d.payment_id=p.id))))
 OR EXISTS(SELECT 1 FROM checkout_attempts c WHERE c.inquiry_id=i.id AND NOT(c.state='expired' AND c.verified_at IS NOT NULL)
  AND NOT(c.state='paid' AND EXISTS(SELECT 1 FROM deposit_confirmations d WHERE d.inquiry_id=i.id AND d.approval_id=c.approval_id)))
 OR EXISTS(SELECT 1 FROM verified_checkout_events v WHERE v.inquiry_id=i.id AND (v.paid=1 OR v.status='complete')
  AND NOT EXISTS(SELECT 1 FROM deposit_confirmations d WHERE d.inquiry_id=i.id AND d.approval_id=v.approval_id))
 OR EXISTS(SELECT 1 FROM stripe_event_details d JOIN provider_events e ON e.id=d.event_id
  WHERE json_extract(d.verified_json,'$.booking')=i.id AND e.state NOT IN ('processed','ignored'))
 OR EXISTS(SELECT 1 FROM stripe_operations o WHERE (o.target_id IN(SELECT id FROM checkout_attempts WHERE inquiry_id=i.id)
  OR o.target_id IN(SELECT id FROM payments WHERE inquiry_id=i.id)
  OR o.target_id IN(SELECT json_extract(draft_json,'$.attempt') FROM approval_preparations WHERE inquiry_id=i.id)) AND o.state NOT IN ('succeeded','failed'))
 OR EXISTS(SELECT 1 FROM checkout_lifecycles l WHERE l.inquiry_id=i.id AND l.exception_code IS NOT NULL)
 OR EXISTS(SELECT 1 FROM approval_preparations p WHERE p.inquiry_id=i.id AND p.state IN ('preparing','abandoning'));
CREATE TRIGGER inquiry_deleted_identity BEFORE INSERT ON inquiries
WHEN EXISTS(SELECT 1 FROM deletion_markers WHERE record_kind='inquiry' AND (deleted_record_id=NEW.id OR submission_key=NEW.intent_key))
BEGIN SELECT RAISE(ABORT,'This record was explicitly deleted'); END;
CREATE TRIGGER inquiry_reviewed_delete BEFORE DELETE ON inquiries BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM deletion_permits p WHERE p.inquiry_id=OLD.id AND p.version=OLD.version
  AND OLD.business_state NOT IN ('preparing-approval','awaiting-deposit','confirmed')
  AND NOT EXISTS(SELECT 1 FROM financial_deletion_blocks WHERE id=OLD.id)
  AND EXISTS(SELECT 1 FROM deletion_workload WHERE id=OLD.id AND row_count<=1000)
  AND NOT EXISTS(SELECT 1 FROM approvals WHERE inquiry_id=OLD.id AND end_at>p.checked_at AND OLD.business_state IN ('completed','no-show'))
  AND NOT EXISTS(SELECT 1 FROM calendar_allocations WHERE inquiry_id=OLD.id AND state='active'
   AND (kind IN ('hold','provisional') OR end_at>p.checked_at OR OLD.business_state NOT IN ('completed','no-show'))))
 THEN RAISE(ABORT,'Reviewed deletion blocked by changed record or unfinished trip/money') END;
 -- Scope every cleanup through the deleted record. Shared live content, photos,
 -- provider records outside this website, budgets, and other customers survive.
 DELETE FROM mail_dispatches WHERE outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=OLD.id);
 DELETE FROM mail_delivery_events WHERE outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=OLD.id)
  OR message_id IN(SELECT provider_message_id FROM outbox WHERE inquiry_id=OLD.id);
 DELETE FROM mail_recipes WHERE outbox_id IN(SELECT id FROM outbox WHERE inquiry_id=OLD.id);
 DELETE FROM outbox WHERE inquiry_id=OLD.id;
 DELETE FROM notification_schedule WHERE inquiry_id=OLD.id;
 DELETE FROM change_operations WHERE inquiry_id=OLD.id;
 DELETE FROM stripe_operations WHERE target_id IN(SELECT id FROM checkout_attempts WHERE inquiry_id=OLD.id)
  OR target_id IN(SELECT id FROM payments WHERE inquiry_id=OLD.id)
  OR target_id IN(SELECT json_extract(draft_json,'$.attempt') FROM approval_preparations WHERE inquiry_id=OLD.id);
 DELETE FROM deposit_confirmations WHERE inquiry_id=OLD.id;
 DELETE FROM offline_collections WHERE payment_id IN(SELECT id FROM payments WHERE inquiry_id=OLD.id);
 DELETE FROM stripe_event_details WHERE checkout_id IN(SELECT id FROM checkout_attempts WHERE inquiry_id=OLD.id)
  OR refund_id IN(SELECT r.id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.inquiry_id=OLD.id)
  OR json_extract(verified_json,'$.booking')=OLD.id;
 DELETE FROM change_requests WHERE inquiry_id=OLD.id;
 DELETE FROM credits WHERE source_inquiry_id=OLD.id OR target_inquiry_id=OLD.id;
 DELETE FROM refunds WHERE payment_id IN(SELECT id FROM payments WHERE inquiry_id=OLD.id);
 DELETE FROM payments WHERE inquiry_id=OLD.id;
 DELETE FROM checkout_attempts WHERE inquiry_id=OLD.id;
 DELETE FROM checkout_lifecycles WHERE inquiry_id=OLD.id;
 DELETE FROM calendar_allocations WHERE inquiry_id=OLD.id;
 DELETE FROM approval_preparations WHERE inquiry_id=OLD.id;
 DELETE FROM private_access WHERE inquiry_id=OLD.id;
 DELETE FROM approvals WHERE inquiry_id=OLD.id;
 DELETE FROM audit_entries WHERE inquiry_id=OLD.id;
 DELETE FROM submission_receipts WHERE reference=OLD.reference;
 DELETE FROM deletion_reviews WHERE inquiry_id=OLD.id;
END;
DROP TRIGGER deposit_confirmation_retained;
CREATE TRIGGER deposit_confirmation_retained BEFORE DELETE ON deposit_confirmations
WHEN NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'deposit confirmation is retained'); END;
DROP TRIGGER offline_collection_retained;
CREATE TRIGGER offline_collection_retained BEFORE DELETE ON offline_collections
WHEN NOT EXISTS(SELECT 1 FROM payments p JOIN deletion_permits d ON d.inquiry_id=p.inquiry_id WHERE p.id=OLD.payment_id)
BEGIN SELECT RAISE(ABORT,'offline collection is retained'); END;
