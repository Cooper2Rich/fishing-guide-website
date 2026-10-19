-- Recovery is an infrastructure operation, never a staff form or role override.
CREATE TABLE recovery_control (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 state TEXT NOT NULL CHECK(state IN ('ready','isolated','reconciling')),
 snapshot_id TEXT,
 snapshot_checksum TEXT,
 snapshot_created_at INTEGER,
 updated_at INTEGER NOT NULL
) STRICT;
INSERT INTO recovery_control VALUES(1,'ready',NULL,NULL,NULL,0);
CREATE TABLE backup_alerts (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 state TEXT NOT NULL CHECK(state IN ('stale','failed','healthy')),
 updated_at INTEGER NOT NULL,
 retry_after_at INTEGER NOT NULL DEFAULT 0
) STRICT;

DROP TRIGGER reservation_admission;
CREATE TRIGGER reservation_admission BEFORE INSERT ON budget_reservations
WHEN NOT EXISTS (SELECT 1 FROM budget_reservations
  WHERE budget_id = NEW.budget_id AND operation_key = NEW.operation_key)
BEGIN
  SELECT CASE WHEN NEW.state <> 'reserved' THEN RAISE(ABORT, 'reservation must start reserved') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM usage_budgets b WHERE b.id = NEW.budget_id
    AND b.state = 'fresh' AND b.measured_at <= NEW.created_at
    AND b.fresh_until_at >= NEW.created_at AND b.measured_at >= NEW.created_at - 300000 AND b.window_start_at <= NEW.created_at
    AND b.window_end_at > NEW.created_at
    AND b.used + b.reserved + NEW.units + CASE WHEN NEW.purpose = 'new-work' THEN max(b.backup_headroom,CASE b.resource WHEN 'r2-storage' THEN 2097152 WHEN 'r2-class-a' THEN 2 ELSE 0 END) ELSE 0 END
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
    OR (SELECT stored_bytes + reserved_bytes FROM media_usage WHERE singleton = 1)
       + NEW.media_units > 2000000000)
    THEN RAISE(ABORT, 'media capacity unavailable; call Tyson') END;
END;

ALTER TABLE deletion_markers ADD COLUMN recovery_state_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(recovery_state_json));
