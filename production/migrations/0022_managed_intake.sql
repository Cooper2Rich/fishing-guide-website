CREATE TABLE intake_security (
 environment TEXT PRIMARY KEY CHECK(environment IN ('preview','live')),
 secret TEXT NOT NULL CHECK(length(secret)=64 AND secret NOT GLOB '*[^0-9a-f]*'),
 created_at INTEGER NOT NULL CHECK(created_at>=0)
) STRICT;
