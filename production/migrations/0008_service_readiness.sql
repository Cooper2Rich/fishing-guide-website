-- Immutable Tyson-authored configuration; an empty pointer is closed.
CREATE TABLE service_readiness_versions (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 100),
  configuration_json TEXT NOT NULL CHECK(json_valid(configuration_json) AND length(CAST(configuration_json AS BLOB)) <= 80000),
  created_by TEXT NOT NULL REFERENCES administrators(id),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 8640000000000000)
) STRICT;
CREATE TABLE current_service_readiness (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  version_id TEXT REFERENCES service_readiness_versions(id)
) STRICT;
INSERT INTO current_service_readiness(singleton,version_id) VALUES(1,NULL);
CREATE TRIGGER readiness_versions_no_update BEFORE UPDATE ON service_readiness_versions
BEGIN SELECT RAISE(ABORT,'Readiness versions are immutable'); END;
CREATE TRIGGER readiness_versions_no_delete BEFORE DELETE ON service_readiness_versions
BEGIN SELECT RAISE(ABORT,'Readiness versions are immutable'); END;
