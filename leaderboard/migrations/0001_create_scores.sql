-- Color Trail global leaderboard: the scores table.
-- Applied with `npm run db:migrate:local` (for `wrangler dev`) or `npm run db:migrate:remote` (the live database).
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  initials TEXT NOT NULL CHECK (length(initials) = 3),
  score INTEGER NOT NULL CHECK (score > 0),
  rows_passed INTEGER NOT NULL,
  best_combo INTEGER NOT NULL DEFAULT 0,
  seconds REAL NOT NULL DEFAULT 0,
  -- Hash of the sender's IP plus the day, only for rate limiting. Not reversible to an IP.
  sender TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS scores_by_score ON scores (score DESC, id ASC);
CREATE INDEX IF NOT EXISTS scores_by_sender ON scores (sender, created_at);
