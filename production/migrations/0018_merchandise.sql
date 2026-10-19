-- Feature approvals are durable business configuration, never an editable catalog.
CREATE TABLE merch_features (
 id TEXT PRIMARY KEY CHECK(length(id)=36),
 version INTEGER NOT NULL CHECK(version>0),
 item_id TEXT NOT NULL CHECK(length(item_id) BETWEEN 1 AND 192),
 image_id TEXT NOT NULL CHECK(length(image_id) BETWEEN 1 AND 192),
 listing_url TEXT NOT NULL CHECK(length(listing_url)<=1000),
 image_url TEXT NOT NULL CHECK(length(image_url)<=1000),
 alt TEXT NOT NULL CHECK(length(alt) BETWEEN 1 AND 160),
 proof TEXT NOT NULL CHECK(length(proof) BETWEEN 1 AND 400),
 featured INTEGER NOT NULL CHECK(featured IN (0,1)),
 ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),
 ready_display_json TEXT CHECK(ready_display_json IS NULL OR json_valid(ready_display_json)),
 actor_id TEXT NOT NULL REFERENCES administrators(id),
 operation TEXT NOT NULL UNIQUE,
 updated_at INTEGER NOT NULL CHECK(updated_at>=0)
);
CREATE TABLE merch_revisions (
 feature_id TEXT NOT NULL REFERENCES merch_features(id), version INTEGER NOT NULL,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 actor_id TEXT NOT NULL REFERENCES administrators(id), created_at INTEGER NOT NULL,
 PRIMARY KEY(feature_id,version)
);
CREATE TRIGGER merch_revision_immutable_update BEFORE UPDATE ON merch_revisions BEGIN SELECT RAISE(ABORT,'Immutable merchandise approval'); END;
CREATE TRIGGER merch_revision_immutable_delete BEFORE DELETE ON merch_revisions BEGIN SELECT RAISE(ABORT,'Immutable merchandise approval'); END;
CREATE TABLE merch_display_cache (
 feature_id TEXT PRIMARY KEY REFERENCES merch_features(id), feature_version INTEGER NOT NULL,
 display_json TEXT CHECK(display_json IS NULL OR json_valid(display_json)),
 success_at INTEGER, failed_at INTEGER,
 CHECK(success_at IS NULL OR success_at>=0), CHECK(failed_at IS NULL OR failed_at>=0)
);
CREATE TABLE merch_refreshes (
 operation TEXT PRIMARY KEY, feature_id TEXT NOT NULL REFERENCES merch_features(id),
 feature_version INTEGER NOT NULL, actor_id TEXT NOT NULL REFERENCES administrators(id),
 state TEXT NOT NULL CHECK(state IN ('running','refreshed','failed','obsolete')),
 started_at INTEGER NOT NULL CHECK(started_at>=0), finished_at INTEGER,
 CHECK(finished_at IS NULL OR finished_at>=started_at)
);
CREATE INDEX merch_refresh_latest ON merch_refreshes(feature_id,started_at DESC);
CREATE INDEX merch_feature_active ON merch_features(featured DESC,updated_at DESC,id DESC);
CREATE TRIGGER merch_feature_bound_insert BEFORE INSERT ON merch_features WHEN NEW.featured=1 AND (SELECT count(*) FROM merch_features WHERE featured=1)>=24 BEGIN SELECT RAISE(ABORT,'Maximum 24 active showcase references'); END;
CREATE TRIGGER merch_feature_bound_update BEFORE UPDATE OF featured ON merch_features WHEN OLD.featured=0 AND NEW.featured=1 AND (SELECT count(*) FROM merch_features WHERE featured=1)>=24 BEGIN SELECT RAISE(ABORT,'Maximum 24 active showcase references'); END;
