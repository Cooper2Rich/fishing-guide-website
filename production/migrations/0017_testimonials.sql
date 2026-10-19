-- Preserve all previous photos and backup references; revocation is a serving decision.
CREATE TABLE testimonial_uploads (
  operation TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL REFERENCES administrators(id),
  content_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment IN ('preview','live')),
  asset_id TEXT NOT NULL UNIQUE,
  object_key TEXT NOT NULL UNIQUE,
  checksum TEXT NOT NULL CHECK(length(checksum)=64),
  mime_type TEXT NOT NULL CHECK(mime_type IN ('image/png','image/jpeg')),
  bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 8388608),
  width INTEGER NOT NULL CHECK(width > 0), height INTEGER NOT NULL CHECK(height > 0 AND width * height <= 20000000),
  state TEXT NOT NULL CHECK(state IN ('reserved','stored','linked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX testimonial_upload_recovery ON testimonial_uploads(environment,created_at,operation) WHERE state IN ('reserved','stored');
CREATE INDEX testimonial_workspace_pages ON content(environment,kind,created_at DESC,id DESC);
CREATE TABLE testimonial_recovery_checks (
  operation TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL REFERENCES administrators(id),
  upload_operation TEXT NOT NULL REFERENCES testimonial_uploads(operation),
  fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
  state TEXT NOT NULL CHECK(state IN ('checking','stored','unknown')),
  created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE testimonial_revisions (
  content_id TEXT NOT NULL REFERENCES content(id),
  version INTEGER NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
  actor_id TEXT NOT NULL REFERENCES administrators(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(content_id,version)
) STRICT;
CREATE INDEX testimonial_revision_assets ON testimonial_revisions(asset_id);
-- Constant-cost admission, including unknown/orphan uploads; never scan all history.
CREATE TABLE media_usage (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  stored_bytes INTEGER NOT NULL CHECK(stored_bytes>=0),
  reserved_bytes INTEGER NOT NULL CHECK(reserved_bytes>=0)
) STRICT;
INSERT INTO media_usage VALUES(1,(SELECT coalesce(sum(bytes),0) FROM assets),(SELECT coalesce(sum(media_units),0) FROM budget_reservations WHERE state='reserved'));
CREATE TRIGGER media_insert AFTER INSERT ON assets BEGIN UPDATE media_usage SET stored_bytes=stored_bytes+NEW.bytes WHERE singleton=1; END;
CREATE TRIGGER media_update AFTER UPDATE OF bytes ON assets BEGIN UPDATE media_usage SET stored_bytes=stored_bytes+NEW.bytes-OLD.bytes WHERE singleton=1; END;
CREATE TRIGGER media_delete AFTER DELETE ON assets BEGIN UPDATE media_usage SET stored_bytes=stored_bytes-OLD.bytes WHERE singleton=1; END;
CREATE TRIGGER media_reserve AFTER INSERT ON budget_reservations BEGIN UPDATE media_usage SET reserved_bytes=reserved_bytes+NEW.media_units WHERE singleton=1; END;
CREATE TRIGGER media_finish AFTER UPDATE OF state ON budget_reservations BEGIN UPDATE media_usage SET reserved_bytes=reserved_bytes-OLD.media_units WHERE singleton=1; END;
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
    OR (SELECT stored_bytes + reserved_bytes FROM media_usage WHERE singleton = 1)
       + NEW.media_units > 2000000000)
    THEN RAISE(ABORT, 'media capacity unavailable; call Tyson') END;
END;
