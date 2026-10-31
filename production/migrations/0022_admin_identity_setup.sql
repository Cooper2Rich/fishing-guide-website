-- Temporary identity proof collection never grants a website role or session.
-- Administrators are provisioned separately by the business-controlled CLI.
CREATE TABLE administrator_setup_challenges (
  cookie_hash TEXT PRIMARY KEY NOT NULL,
  nonce TEXT NOT NULL,
  csrf_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  verified_role TEXT CHECK(verified_role IN ('tyson','cooper'))
) STRICT;
CREATE INDEX administrator_setup_expiry ON administrator_setup_challenges(expires_at);
CREATE TABLE administrator_identity_proofs (
  role TEXT PRIMARY KEY NOT NULL CHECK(role IN ('tyson','cooper')),
  google_subject TEXT NOT NULL UNIQUE,
  verified_email TEXT NOT NULL UNIQUE,
  verified_at INTEGER NOT NULL
) STRICT;
