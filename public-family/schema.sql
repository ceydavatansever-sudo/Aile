-- Separate D1 database for the multi-family pilot. Do not run on the private Ailem database.
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS families (
 family_id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 owner TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
 actor TEXT PRIMARY KEY,
 display_name TEXT NOT NULL,
 public_jwk TEXT NOT NULL,
 salt TEXT NOT NULL,
 proof_hash TEXT NOT NULL,
 iv TEXT NOT NULL,
 ciphertext TEXT NOT NULL,
 family_id TEXT REFERENCES families(family_id),
 joined_at INTEGER,
 created_at INTEGER NOT NULL,
 UNIQUE(family_id, display_name)
);
CREATE INDEX IF NOT EXISTS accounts_family ON accounts(family_id);
CREATE TABLE IF NOT EXISTS invites (
 token_hash TEXT PRIMARY KEY,
 family_id TEXT NOT NULL REFERENCES families(family_id),
 created_by TEXT NOT NULL REFERENCES accounts(actor),
 expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS invites_family ON invites(family_id);
CREATE TABLE IF NOT EXISTS packets (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 family_id TEXT NOT NULL REFERENCES families(family_id),
 actor TEXT NOT NULL REFERENCES accounts(actor),
 recipient TEXT NOT NULL REFERENCES accounts(actor),
 packet_id TEXT NOT NULL,
 total INTEGER NOT NULL CHECK(total BETWEEN 1 AND 48),
 created_at INTEGER NOT NULL,
 ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),
 UNIQUE(family_id, actor, recipient, packet_id)
);
CREATE TABLE IF NOT EXISTS packet_chunks(
 packet_seq INTEGER NOT NULL REFERENCES packets(seq) ON DELETE CASCADE,
 part INTEGER NOT NULL CHECK(part BETWEEN 0 AND 47),
 ciphertext TEXT NOT NULL,
 PRIMARY KEY(packet_seq,part)
);
CREATE TABLE IF NOT EXISTS inbox(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 family_id TEXT NOT NULL REFERENCES families(family_id),
 recipient TEXT NOT NULL REFERENCES accounts(actor),
 packet_seq INTEGER NOT NULL UNIQUE REFERENCES packets(seq) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS inbox_mailbox ON inbox(family_id,recipient,seq);
CREATE TABLE IF NOT EXISTS signup_limits(
 bucket TEXT PRIMARY KEY,
 count INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
