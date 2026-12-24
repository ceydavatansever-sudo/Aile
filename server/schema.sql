-- Ailem: one private family per D1 database.
CREATE TABLE IF NOT EXISTS family (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  family_id TEXT NOT NULL UNIQUE,
  roster_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- Large encrypted packets are divided into bounded chunks.
CREATE TABLE IF NOT EXISTS packets (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  recipient TEXT NOT NULL,
  packet_id TEXT NOT NULL,
  total INTEGER NOT NULL CHECK(total BETWEEN 1 AND 48),
  created_at INTEGER NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),
  UNIQUE (actor, recipient, packet_id)
);
CREATE INDEX IF NOT EXISTS packets_mailbox ON packets(recipient, ready, seq);
CREATE TABLE IF NOT EXISTS packet_chunks (
  packet_seq INTEGER NOT NULL REFERENCES packets(seq) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part BETWEEN 0 AND 47),
  ciphertext TEXT NOT NULL,
  PRIMARY KEY(packet_seq, part)
);
-- Delivery order is assigned on completion so an unfinished upload cannot be skipped by a cursor.
CREATE TABLE IF NOT EXISTS inbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient TEXT NOT NULL,
  packet_seq INTEGER NOT NULL UNIQUE REFERENCES packets(seq) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS inbox_recipient_seq ON inbox(recipient, seq);
