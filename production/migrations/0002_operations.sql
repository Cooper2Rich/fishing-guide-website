-- Intent identity is independent of template revisions. Never enqueue a second
-- recipient message by changing its template on an accepted retry.
CREATE UNIQUE INDEX outbox_event_recipient ON outbox(event_key, recipient_key);
CREATE INDEX outbox_exceptions ON outbox(state, updated_at, id);
CREATE INDEX provider_exceptions ON provider_events(state, received_at, id);
ALTER TABLE usage_budgets ADD COLUMN fresh_until_at INTEGER NOT NULL DEFAULT 0
  CHECK(fresh_until_at BETWEEN 0 AND 253402300799999);
ALTER TABLE budget_reservations ADD COLUMN media_units INTEGER NOT NULL DEFAULT 0
  CHECK(media_units BETWEEN 0 AND units);

-- Every reservation is checked and accounted inside the same SQL statement.
-- Callers batch all resources and their business writes, so one rejection rolls
-- back everything. Hard limits still protect existing work; headroom is reserved
-- for recovery and existing bookings rather than available to new work.
CREATE TRIGGER reservation_admission BEFORE INSERT ON budget_reservations
WHEN NOT EXISTS (SELECT 1 FROM budget_reservations
  WHERE budget_id = NEW.budget_id AND operation_key = NEW.operation_key)
BEGIN
  SELECT CASE WHEN NEW.state <> 'reserved' THEN RAISE(ABORT, 'reservation must start reserved') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM usage_budgets b WHERE b.id = NEW.budget_id
    AND b.state = 'fresh' AND b.measured_at <= NEW.created_at
    AND b.fresh_until_at >= NEW.created_at AND b.measured_at >= NEW.created_at - 300000 AND b.window_start_at <= NEW.created_at
    AND b.window_end_at > NEW.created_at
    AND b.used + b.reserved + NEW.units + CASE WHEN NEW.purpose = 'new-work' THEN b.backup_headroom ELSE 0 END
      <= CASE WHEN b.resource = 'r2-storage' THEN min(b.limit_units, 5999999999)
              WHEN b.resource = 'r2-class-a' THEN min(b.limit_units, 100)
              WHEN b.resource = 'resend' THEN min(b.limit_units, CASE WHEN b.window_end_at - b.window_start_at <= 86400000 THEN 100 ELSE 3000 END)
              ELSE b.limit_units END
    AND (NEW.purpose <> 'new-work' OR b.resource <> 'r2-storage' OR b.backup_headroom > 0)
    AND (NEW.purpose <> 'new-work' OR b.used + b.reserved + NEW.units + b.backup_headroom <
      CASE WHEN b.resource = 'd1-storage' THEN min(b.limit_units, 200000000)
           WHEN b.resource = 'r2-storage' THEN min(b.limit_units, 6000000000)
           WHEN b.resource = 'r2-class-a' THEN min(b.limit_units + 1, 101)
           WHEN b.resource = 'resend' THEN min(b.limit_units, CASE WHEN b.window_end_at - b.window_start_at <= 86400000 THEN 100 ELSE 3000 END) * 0.75
           ELSE b.limit_units * 0.75 END))
    THEN RAISE(ABORT, 'capacity unavailable; call Tyson') END;
  SELECT CASE WHEN NEW.media_units > 0 AND (
    (SELECT resource FROM usage_budgets WHERE id = NEW.budget_id) <> 'r2-storage'
    OR (SELECT coalesce(sum(bytes), 0) FROM assets)
       + (SELECT coalesce(sum(media_units), 0) FROM budget_reservations WHERE state = 'reserved')
       + NEW.media_units > 2000000000)
    THEN RAISE(ABORT, 'media capacity unavailable; call Tyson') END;
END;
CREATE TRIGGER reservation_accounted AFTER INSERT ON budget_reservations BEGIN
  UPDATE usage_budgets SET reserved = reserved + NEW.units, version = version + 1 WHERE id = NEW.budget_id;
END;
CREATE TRIGGER reservation_transition BEFORE UPDATE ON budget_reservations BEGIN
  SELECT CASE WHEN OLD.state <> 'reserved' OR NEW.state NOT IN ('settled','released')
    OR NEW.id <> OLD.id OR NEW.budget_id <> OLD.budget_id OR NEW.operation_key <> OLD.operation_key
    OR NEW.units <> OLD.units OR NEW.media_units <> OLD.media_units OR NEW.purpose <> OLD.purpose
    OR NEW.created_at <> OLD.created_at OR NEW.expires_at <> OLD.expires_at
    THEN RAISE(ABORT, 'invalid reservation transition') END;
END;
CREATE TRIGGER reservation_finished AFTER UPDATE OF state ON budget_reservations BEGIN
  UPDATE usage_budgets SET reserved = reserved - OLD.units,
    used = used + CASE WHEN NEW.state = 'settled' THEN OLD.units ELSE 0 END,
    version = version + 1 WHERE id = OLD.budget_id;
END;
CREATE TRIGGER reservation_retained BEFORE DELETE ON budget_reservations BEGIN
  SELECT RAISE(ABORT, 'reservation operation retained');
END;

-- Accepted intent receipts contain no contact data. Clear the rotating IP HMAC
-- after its hour; retain the opaque receipt to recognize old accepted retries.
CREATE TABLE submission_receipts (
  intent_hash TEXT PRIMARY KEY NOT NULL CHECK(length(intent_hash) = 64 AND intent_hash NOT GLOB '*[^0-9a-f]*'),
  reference TEXT NOT NULL UNIQUE CHECK(length(reference) BETWEEN 1 AND 100),
  ip_hour_hash TEXT CHECK(ip_hour_hash IS NULL OR (length(ip_hour_hash) = 64 AND ip_hour_hash NOT GLOB '*[^0-9a-f]*')),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  ip_expires_at INTEGER NOT NULL CHECK(ip_expires_at = (created_at / 3600000 + 1) * 3600000)
) STRICT;
CREATE INDEX submission_privacy_expiry ON submission_receipts(ip_expires_at) WHERE ip_hour_hash IS NOT NULL;
CREATE TRIGGER submission_receipt_immutable BEFORE UPDATE ON submission_receipts BEGIN
  SELECT CASE WHEN NEW.intent_hash <> OLD.intent_hash OR NEW.reference <> OLD.reference
    OR NEW.created_at <> OLD.created_at OR NEW.ip_expires_at <> OLD.ip_expires_at OR NEW.ip_hour_hash IS NOT NULL
    THEN RAISE(ABORT, 'accepted receipt immutable; only erase expired IP digest') END;
END;
CREATE TRIGGER submission_charge AFTER INSERT ON submission_receipts BEGIN
  SELECT CASE WHEN NEW.ip_hour_hash IS NULL THEN RAISE(ABORT, 'private abuse digest required') END;
  INSERT INTO submission_counters(id, scope, subject_hash, window_start_at, expires_at, count)
    VALUES ('ip:' || NEW.ip_hour_hash, 'ip-hour', NEW.ip_hour_hash,
      (NEW.created_at / 3600000) * 3600000, NEW.ip_expires_at, 1)
    ON CONFLICT(scope, subject_hash, window_start_at) DO UPDATE SET count = count + 1;
  INSERT INTO submission_counters(id, scope, subject_hash, window_start_at, expires_at, count)
    VALUES ('site:' || (NEW.created_at / 86400000), 'site-day',
      '0000000000000000000000000000000000000000000000000000000000000000',
      (NEW.created_at / 86400000) * 86400000, (NEW.created_at / 86400000 + 1) * 86400000, 1)
    ON CONFLICT(scope, subject_hash, window_start_at) DO UPDATE SET count = count + 1;
  SELECT CASE WHEN (SELECT count FROM submission_counters WHERE scope = 'ip-hour'
    AND subject_hash = NEW.ip_hour_hash AND window_start_at = (NEW.created_at / 3600000) * 3600000) > 10
    THEN RAISE(ABORT, 'IP submission limit; call Tyson') END;
  SELECT CASE WHEN (SELECT count FROM submission_counters WHERE scope = 'site-day'
    AND window_start_at = (NEW.created_at / 86400000) * 86400000) > 50
    THEN RAISE(ABORT, 'site submission limit; call Tyson') END;
END;
