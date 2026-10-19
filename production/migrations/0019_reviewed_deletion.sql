-- Customer-record deletion is admitted atomically, then drained in bounded jobs. These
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
CREATE TABLE deletion_jobs (
 inquiry_id TEXT PRIMARY KEY NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
 operation_key TEXT NOT NULL UNIQUE REFERENCES deletion_markers(operation_key),
 stage INTEGER NOT NULL DEFAULT 0 CHECK(stage>=0), passes INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
) STRICT;
-- This is an operation envelope, never a limit on retained business history.
-- Saturate each indexed path to bound work; oversized deletion requires the
-- isolated private recovery workflow rather than dropping history silently.
CREATE VIEW deletion_workload AS SELECT i.id,1+
 (SELECT count(*) FROM (SELECT 1 FROM inquiries WHERE source_recommendation_id=i.id LIMIT 1001))+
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
CREATE TRIGGER deletion_job_admission BEFORE INSERT ON deletion_jobs BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM inquiries i JOIN deletion_markers m ON m.deleted_record_id=i.id WHERE i.id=NEW.inquiry_id
  AND m.operation_key=NEW.operation_key AND i.updated_at<=m.created_at AND i.intent_key=m.submission_key AND m.created_at=NEW.created_at
  AND i.business_state NOT IN ('preparing-approval','awaiting-deposit','confirmed')
  AND NOT EXISTS(SELECT 1 FROM financial_deletion_blocks WHERE id=i.id)
  AND NOT EXISTS(SELECT 1 FROM approvals WHERE inquiry_id=i.id AND end_at>NEW.created_at AND i.business_state IN ('completed','no-show'))
  AND NOT EXISTS(SELECT 1 FROM calendar_allocations WHERE inquiry_id=i.id AND state='active'
   AND (kind IN ('hold','provisional') OR end_at>NEW.created_at OR i.business_state NOT IN ('completed','no-show')))
  AND NOT EXISTS(SELECT 1 FROM outbox WHERE inquiry_id=i.id AND state='sending' AND lease_until_at>NEW.created_at))
 THEN RAISE(ABORT,'Deletion job admission changed') END;
END;
DROP TRIGGER inquiry_source_immutable;
CREATE TRIGGER inquiry_source_immutable BEFORE UPDATE OF source_recommendation_id ON inquiries
WHEN NOT(NEW.source_recommendation_id IS NULL AND OLD.source_recommendation_id IS NOT NULL
 AND (NOT EXISTS(SELECT 1 FROM inquiries WHERE id=OLD.source_recommendation_id)
 OR EXISTS(SELECT 1 FROM deletion_jobs j JOIN deletion_permits p ON p.inquiry_id=j.inquiry_id WHERE j.inquiry_id=OLD.source_recommendation_id)))
BEGIN SELECT RAISE(ABORT,'inquiry origin is immutable'); END;
CREATE TRIGGER deletion_inquiry_frozen BEFORE UPDATE ON inquiries
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.id)
 AND NOT(NEW.source_recommendation_id IS NULL AND OLD.source_recommendation_id IS NOT NULL
 AND EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.source_recommendation_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
-- Admission is the immutable financial witness. Quarantine prevents new work;
-- deleting dependent witnesses must not change the already admitted decision.
CREATE TRIGGER inquiry_reviewed_delete BEFORE DELETE ON inquiries BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM deletion_jobs j JOIN deletion_permits p ON p.inquiry_id=j.inquiry_id
  WHERE j.inquiry_id=OLD.id AND p.version=OLD.version AND j.stage=30
  AND EXISTS(SELECT 1 FROM deletion_markers WHERE operation_key=j.operation_key AND deleted_record_id=OLD.id))
 THEN RAISE(ABORT,'Reviewed deletion requires admitted completed cleanup') END;
END;
CREATE TRIGGER deletion_job_identity BEFORE UPDATE ON deletion_jobs
WHEN NEW.inquiry_id<>OLD.inquiry_id OR NEW.operation_key<>OLD.operation_key OR NEW.created_at<>OLD.created_at
 OR NEW.stage<OLD.stage OR NEW.stage>OLD.stage+1 OR NEW.passes<OLD.passes
BEGIN SELECT RAISE(ABORT,'Deletion job identity is immutable'); END;
CREATE TRIGGER deletion_source_quarantine BEFORE INSERT ON inquiries
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.source_recommendation_id)
BEGIN SELECT RAISE(ABORT,'Recommendation is quarantined for deletion'); END;
DROP TRIGGER deposit_confirmation_retained;
CREATE TRIGGER deposit_confirmation_retained BEFORE DELETE ON deposit_confirmations
WHEN NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'deposit confirmation is retained'); END;
DROP TRIGGER offline_collection_retained;
CREATE TRIGGER offline_collection_retained BEFORE DELETE ON offline_collections
WHEN NOT EXISTS(SELECT 1 FROM payments p JOIN deletion_permits d ON d.inquiry_id=p.inquiry_id WHERE p.id=OLD.payment_id)
BEGIN SELECT RAISE(ABORT,'offline collection is retained'); END;
DROP TRIGGER quote_history_retained;
CREATE TRIGGER quote_history_retained BEFORE DELETE ON quotes
WHEN EXISTS(SELECT 1 FROM inquiries WHERE id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_jobs j JOIN deletion_permits p ON p.inquiry_id=j.inquiry_id WHERE j.inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'quote history is retained until reviewed inquiry deletion'); END;
CREATE TRIGGER deletion_freeze_quotes_insert BEFORE INSERT ON quotes
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_quotes_update BEFORE UPDATE ON quotes
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_approvals_insert BEFORE INSERT ON approvals
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_approvals_update BEFORE UPDATE ON approvals
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_payments_insert BEFORE INSERT ON payments
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_payments_update BEFORE UPDATE ON payments
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_checkout_attempts_insert BEFORE INSERT ON checkout_attempts
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_checkout_attempts_update BEFORE UPDATE ON checkout_attempts
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_private_access_insert BEFORE INSERT ON private_access
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_private_access_update BEFORE UPDATE ON private_access
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_calendar_allocations_insert BEFORE INSERT ON calendar_allocations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_calendar_allocations_update BEFORE UPDATE ON calendar_allocations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_outbox_insert BEFORE INSERT ON outbox
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_outbox_update BEFORE UPDATE ON outbox
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_audit_entries_insert BEFORE INSERT ON audit_entries
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_audit_entries_update BEFORE UPDATE ON audit_entries
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_approval_preparations_insert BEFORE INSERT ON approval_preparations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_approval_preparations_update BEFORE UPDATE ON approval_preparations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_checkout_lifecycles_insert BEFORE INSERT ON checkout_lifecycles
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_checkout_lifecycles_update BEFORE UPDATE ON checkout_lifecycles
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_deposit_confirmations_insert BEFORE INSERT ON deposit_confirmations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_deposit_confirmations_update BEFORE UPDATE ON deposit_confirmations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_change_requests_insert BEFORE INSERT ON change_requests
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_change_requests_update BEFORE UPDATE ON change_requests
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_change_operations_insert BEFORE INSERT ON change_operations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_change_operations_update BEFORE UPDATE ON change_operations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_notification_schedule_insert BEFORE INSERT ON notification_schedule
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_notification_schedule_update BEFORE UPDATE ON notification_schedule
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_credits_insert BEFORE INSERT ON credits
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.source_inquiry_id OR inquiry_id=NEW.target_inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_credits_update BEFORE UPDATE ON credits
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=NEW.source_inquiry_id OR inquiry_id=NEW.target_inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_refunds_insert BEFORE INSERT ON refunds
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM payments WHERE id=NEW.payment_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_refunds_update BEFORE UPDATE ON refunds
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM payments WHERE id=NEW.payment_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_offline_collections_insert BEFORE INSERT ON offline_collections
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM payments WHERE id=NEW.payment_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_offline_collections_update BEFORE UPDATE ON offline_collections
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM payments WHERE id=NEW.payment_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_mail_recipes_insert BEFORE INSERT ON mail_recipes
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM outbox WHERE id=NEW.outbox_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_mail_recipes_update BEFORE UPDATE ON mail_recipes
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM outbox WHERE id=NEW.outbox_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_mail_dispatches_insert BEFORE INSERT ON mail_dispatches
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM outbox WHERE id=NEW.outbox_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_mail_dispatches_update BEFORE UPDATE ON mail_dispatches
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM outbox WHERE id=NEW.outbox_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_mail_delivery_events_insert BEFORE INSERT ON mail_delivery_events
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM outbox WHERE id=NEW.outbox_id OR provider_message_id=NEW.message_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_mail_delivery_events_update BEFORE UPDATE ON mail_delivery_events
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM outbox WHERE id=NEW.outbox_id OR provider_message_id=NEW.message_id))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_customer_link_issuances_insert BEFORE INSERT ON customer_link_issuances
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM private_access WHERE token_hash=NEW.token_hash))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_customer_link_issuances_update BEFORE UPDATE ON customer_link_issuances
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM private_access WHERE token_hash=NEW.token_hash))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_customer_sessions_insert BEFORE INSERT ON customer_sessions
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM private_access WHERE token_hash=NEW.access_hash))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_customer_sessions_update BEFORE UPDATE ON customer_sessions
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id IN(SELECT inquiry_id FROM private_access WHERE token_hash=NEW.access_hash))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_stripe_event_details_insert BEFORE INSERT ON stripe_event_details
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=json_extract(NEW.verified_json,'$.booking'))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_stripe_event_details_update BEFORE UPDATE ON stripe_event_details
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=json_extract(NEW.verified_json,'$.booking'))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_stripe_operations_insert BEFORE INSERT ON stripe_operations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=COALESCE(json_extract(NEW.request_json,'$.expected.booking'),json_extract(NEW.request_json,'$.booking')))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;
CREATE TRIGGER deletion_freeze_stripe_operations_update BEFORE UPDATE ON stripe_operations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=COALESCE(json_extract(NEW.request_json,'$.expected.booking'),json_extract(NEW.request_json,'$.booking')))
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_quotes_delete BEFORE DELETE ON quotes
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_approvals_delete BEFORE DELETE ON approvals
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_payments_delete BEFORE DELETE ON payments
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_checkout_attempts_delete BEFORE DELETE ON checkout_attempts
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_private_access_delete BEFORE DELETE ON private_access
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_calendar_allocations_delete BEFORE DELETE ON calendar_allocations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_outbox_delete BEFORE DELETE ON outbox
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_audit_entries_delete BEFORE DELETE ON audit_entries
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_approval_preparations_delete BEFORE DELETE ON approval_preparations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_checkout_lifecycles_delete BEFORE DELETE ON checkout_lifecycles
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_deposit_confirmations_delete BEFORE DELETE ON deposit_confirmations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_change_requests_delete BEFORE DELETE ON change_requests
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_change_operations_delete BEFORE DELETE ON change_operations
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_freeze_notification_schedule_delete BEFORE DELETE ON notification_schedule
WHEN EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=OLD.inquiry_id)
 AND NOT EXISTS(SELECT 1 FROM deletion_permits WHERE inquiry_id=OLD.inquiry_id)
BEGIN SELECT RAISE(ABORT,'Record is quarantined for reviewed deletion'); END;

CREATE TRIGGER deletion_permit_job BEFORE INSERT ON deletion_permits
WHEN NOT EXISTS(SELECT 1 FROM deletion_jobs j JOIN inquiries i ON i.id=j.inquiry_id WHERE j.inquiry_id=NEW.inquiry_id AND i.version=NEW.version)
BEGIN SELECT RAISE(ABORT,'Admitted deletion job required'); END;

CREATE INDEX quotes_original ON quotes(original_quote_id);
CREATE INDEX changes_guide_reference ON change_requests(guide_request_id);
