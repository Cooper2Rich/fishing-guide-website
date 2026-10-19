-- One-use, browser-bound Google nonce/CSRF challenges. All bearer values hashed.
CREATE TABLE staff_login_challenges (
  cookie_hash TEXT PRIMARY KEY NOT NULL CHECK(length(cookie_hash) = 64 AND cookie_hash NOT GLOB '*[^0-9a-f]*'),
  nonce_hash TEXT NOT NULL CHECK(length(nonce_hash) = 64 AND nonce_hash NOT GLOB '*[^0-9a-f]*'),
  csrf_hash TEXT NOT NULL CHECK(length(csrf_hash) = 64 AND csrf_hash NOT GLOB '*[^0-9a-f]*'),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at AND expires_at <= created_at + 600000),
  consumed_at INTEGER CHECK(consumed_at BETWEEN created_at AND expires_at)
) STRICT;
CREATE INDEX staff_login_expiry ON staff_login_challenges(expires_at);
