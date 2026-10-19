-- Immutable recipes contain issuance references and a body digest, never private URLs.
CREATE TABLE mail_recipes (
 outbox_id TEXT PRIMARY KEY NOT NULL REFERENCES outbox(id),
 correlation TEXT NOT NULL UNIQUE,
 recipe_json TEXT NOT NULL CHECK(json_valid(recipe_json)),
 body_hash TEXT NOT NULL CHECK(length(body_hash)=64),
 created_at INTEGER NOT NULL,
 first_dispatch_at INTEGER,
 dispatches INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TRIGGER mail_recipe_identity BEFORE UPDATE ON mail_recipes
WHEN NEW.outbox_id<>OLD.outbox_id OR NEW.correlation<>OLD.correlation OR NEW.recipe_json<>OLD.recipe_json
 OR NEW.body_hash<>OLD.body_hash OR NEW.created_at<>OLD.created_at
 OR OLD.first_dispatch_at IS NOT NULL AND NEW.first_dispatch_at IS NOT OLD.first_dispatch_at
 OR NEW.dispatches<>OLD.dispatches+1
BEGIN SELECT RAISE(ABORT,'mail recipe immutable'); END;
CREATE TABLE mail_delivery_events (
 id TEXT PRIMARY KEY NOT NULL,
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),
 message_id TEXT NOT NULL,
 correlation TEXT,
 outbox_id TEXT REFERENCES outbox(id),
 state TEXT NOT NULL CHECK(state IN ('sent','delivered','bounced','failed','unmatched')),
 occurred_at INTEGER NOT NULL,
 received_at INTEGER NOT NULL
) STRICT;
CREATE INDEX mail_event_message ON mail_delivery_events(message_id,occurred_at);
CREATE INDEX mail_event_unmatched ON mail_delivery_events(state,received_at,id);
CREATE INDEX outbox_recent_mail ON outbox(updated_at DESC,id DESC);
CREATE INDEX outbox_reminder_due ON outbox(next_attempt_at,id) WHERE template='customer-trip-reminder' AND state IN ('pending','sending');
CREATE TRIGGER mail_event_immutable BEFORE UPDATE ON mail_delivery_events
BEGIN SELECT RAISE(ABORT,'mail event immutable'); END;
CREATE TRIGGER mail_event_collision BEFORE INSERT ON mail_delivery_events
WHEN EXISTS(SELECT 1 FROM mail_delivery_events WHERE id=NEW.id AND payload_hash<>NEW.payload_hash)
BEGIN SELECT RAISE(ABORT,'mail event collision'); END;
CREATE TABLE mail_circuit (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 next_allowed_at INTEGER NOT NULL DEFAULT 0,
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
 failures INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1,
 token TEXT
) STRICT;
INSERT INTO mail_circuit(singleton) VALUES(1);
-- Partial consumption spends approval-projected quota without double reserving.
-- The immutable original units remain available for audit and settlement.
ALTER TABLE budget_reservations ADD COLUMN consumed_units INTEGER NOT NULL DEFAULT 0 CHECK(consumed_units BETWEEN 0 AND units);
DROP TRIGGER reservation_transition;
DROP TRIGGER reservation_finished;
CREATE TRIGGER reservation_transition BEFORE UPDATE ON budget_reservations BEGIN
 SELECT CASE WHEN OLD.state<>'reserved' OR NEW.state NOT IN ('reserved','settled','released')
  OR NEW.id<>OLD.id OR NEW.budget_id<>OLD.budget_id OR NEW.operation_key<>OLD.operation_key OR NEW.units<>OLD.units
  OR NEW.media_units<>OLD.media_units OR NEW.purpose<>OLD.purpose OR NEW.created_at<>OLD.created_at OR NEW.expires_at<>OLD.expires_at
  OR (NEW.state='reserved' AND NEW.consumed_units<>OLD.consumed_units+1)
  OR (NEW.state<>'reserved' AND NEW.consumed_units<>OLD.consumed_units)
 THEN RAISE(ABORT,'invalid reservation transition') END;
 SELECT CASE WHEN NEW.state='reserved' AND NOT EXISTS(SELECT 1 FROM usage_budgets b WHERE b.id=OLD.budget_id AND b.resource='resend'
  AND b.state='fresh')
 THEN RAISE(ABORT,'mail capacity unavailable') END;
END;
CREATE TRIGGER reservation_finished AFTER UPDATE ON budget_reservations BEGIN
 UPDATE usage_budgets SET reserved=reserved-CASE WHEN NEW.state='reserved' THEN 1 ELSE OLD.units-OLD.consumed_units END,
  used=used+CASE WHEN NEW.state='reserved' THEN 1 WHEN NEW.state='settled' THEN OLD.units-OLD.consumed_units ELSE 0 END,
  version=version+1 WHERE id=OLD.budget_id;
END;
CREATE TABLE mail_dispatches (
 id TEXT PRIMARY KEY NOT NULL,
 outbox_id TEXT NOT NULL REFERENCES outbox(id),
 attempt INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 UNIQUE(outbox_id,attempt)
) STRICT;
-- Current confirmations are indexed once. Witness time is the durable business
-- mutation time, not a provider query's inferred payment occurrence.
CREATE TABLE notification_schedule (
 approval_id TEXT PRIMARY KEY NOT NULL REFERENCES approvals(id),
 inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
 confirmed_at INTEGER NOT NULL,
 due_at INTEGER NOT NULL,
 handled INTEGER NOT NULL DEFAULT 0 CHECK(handled IN (0,1))
) STRICT;
CREATE INDEX notification_due ON notification_schedule(handled,due_at,approval_id);
INSERT INTO notification_schedule(approval_id,inquiry_id,confirmed_at,due_at)
 SELECT a.id,a.inquiry_id,d.confirmed_at,a.start_at-86400000 FROM approvals a JOIN deposit_confirmations d ON d.approval_id=a.id
 UNION ALL SELECT a.id,a.inquiry_id,c.created_at,a.start_at-86400000 FROM approvals a JOIN change_operations c ON c.replacement_id=a.id
 UNION ALL SELECT a.id,a.inquiry_id,e.created_at,a.start_at-86400000 FROM approvals a JOIN audit_entries e ON e.operation_key=a.operation_key AND e.action='phone.confirmed';
CREATE TRIGGER schedule_deposit AFTER INSERT ON deposit_confirmations BEGIN
 INSERT INTO notification_schedule(approval_id,inquiry_id,confirmed_at,due_at)
 SELECT a.id,a.inquiry_id,NEW.confirmed_at,a.start_at-86400000 FROM approvals a WHERE a.id=NEW.approval_id;
END;
CREATE TRIGGER schedule_replacement AFTER INSERT ON change_operations WHEN NEW.replacement_id IS NOT NULL BEGIN
 INSERT INTO notification_schedule(approval_id,inquiry_id,confirmed_at,due_at)
 SELECT a.id,a.inquiry_id,NEW.created_at,a.start_at-86400000 FROM approvals a WHERE a.id=NEW.replacement_id;
END;
CREATE TRIGGER schedule_phone AFTER INSERT ON audit_entries WHEN NEW.action='phone.confirmed' BEGIN
 INSERT INTO notification_schedule(approval_id,inquiry_id,confirmed_at,due_at)
 SELECT a.id,a.inquiry_id,NEW.created_at,a.start_at-86400000 FROM approvals a WHERE a.operation_key=NEW.operation_key;
END;
