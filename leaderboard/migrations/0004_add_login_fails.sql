-- Wrong dashboard passwords, so a short password can't be found by trying them all.
-- `who` is a hash of the IP address (the network part for IPv6). Rows older than a day are deleted nightly.
CREATE TABLE login_fails (
  who TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX login_fails_who ON login_fails (who, created_at);
