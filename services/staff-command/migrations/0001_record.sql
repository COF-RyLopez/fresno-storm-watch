-- The event record only grows. A correction is a new entry that points at the old one.
CREATE TABLE entries (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  event TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  email TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX entries_event ON entries (event, seq);
CREATE TRIGGER entries_keep BEFORE UPDATE ON entries BEGIN SELECT RAISE(ABORT, 'entries are never changed'); END;
CREATE TRIGGER entries_stay BEFORE DELETE ON entries BEGIN SELECT RAISE(ABORT, 'entries are never removed'); END;
