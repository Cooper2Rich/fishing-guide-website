-- Non-bearer metadata permits deterministic email retries without persisting a
-- private URL. Derivation also requires the separate Worker secret binding.
CREATE TABLE customer_link_issuances (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) = 36),
  nonce TEXT NOT NULL UNIQUE CHECK(length(nonce) = 64 AND nonce NOT GLOB '*[^0-9a-f]*'),
  token_hash TEXT NOT NULL UNIQUE REFERENCES private_access(token_hash) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES approvals(id),
  created_by TEXT REFERENCES administrators(id),
  operation_key TEXT NOT NULL UNIQUE CHECK(length(operation_key) = 36),
  key_version INTEGER NOT NULL CHECK(key_version = 1)
) STRICT;
CREATE TRIGGER customer_link_binding BEFORE INSERT ON customer_link_issuances
WHEN NOT EXISTS (SELECT 1 FROM private_access p JOIN approvals a ON a.inquiry_id = p.inquiry_id
  WHERE p.token_hash = NEW.token_hash AND a.id = NEW.approval_id AND p.scope IN ('full-record','payment-only'))
BEGIN SELECT RAISE(ABORT, 'customer access binding required'); END;
CREATE TRIGGER customer_link_immutable BEFORE UPDATE ON customer_link_issuances
BEGIN SELECT RAISE(ABORT, 'issuance metadata is immutable'); END;
CREATE TABLE customer_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  access_hash TEXT NOT NULL REFERENCES private_access(token_hash) ON DELETE CASCADE,
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 253402300799999),
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at AND expires_at <= created_at + 86400000),
  revoked_at INTEGER CHECK(revoked_at BETWEEN created_at AND 253402300799999)
) STRICT;
CREATE INDEX customer_sessions_access ON customer_sessions(access_hash);
CREATE INDEX customer_sessions_expiry ON customer_sessions(expires_at);
