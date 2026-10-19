-- Public intake reads exactly one current immutable price version.
CREATE INDEX price_versions_current ON price_versions(created_at DESC, id DESC);
