-- A preparation is an internal recipe, never an approved quote or customer grant.
CREATE TABLE approval_preparations (
 id TEXT PRIMARY KEY NOT NULL,
 inquiry_id TEXT NOT NULL REFERENCES inquiries(id),
 actor_id TEXT NOT NULL REFERENCES administrators(id),
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
 draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
 state TEXT NOT NULL CHECK(state IN ('preparing','abandoning','approved','rolled-back')),
 created_at INTEGER NOT NULL,
 lock_until_at INTEGER NOT NULL CHECK(lock_until_at > created_at AND lock_until_at <= created_at+300000),
 provider_session_id TEXT,
 version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE UNIQUE INDEX one_preparation_per_inquiry ON approval_preparations(inquiry_id) WHERE state IN ('preparing','abandoning');
CREATE INDEX preparations_recovery ON approval_preparations(state,lock_until_at,id);
CREATE UNIQUE INDEX preparation_attempt ON approval_preparations(json_extract(draft_json,'$.attempt'));
CREATE TRIGGER preparation_recipe_immutable BEFORE UPDATE OF id,inquiry_id,actor_id,fingerprint,draft_json,created_at,lock_until_at ON approval_preparations
BEGIN SELECT RAISE(ABORT,'approval recipe is immutable'); END;
