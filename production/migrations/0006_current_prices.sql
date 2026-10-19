-- A single current pointer serializes edits and request acceptance. Historic
-- versions remain immutable; ordering timestamps is never an edit lock.
CREATE TABLE current_prices (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  price_version_id TEXT REFERENCES price_versions(id)
) STRICT;
INSERT INTO current_prices(singleton,price_version_id)
VALUES (1,(SELECT id FROM price_versions ORDER BY created_at DESC,id DESC LIMIT 1));
