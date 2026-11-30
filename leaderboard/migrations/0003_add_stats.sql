-- Anonymous play stats for the dashboard at /stats. No names, IP addresses, cookies or long-lived IDs:
-- `visitor` is a hash of the IP, browser and day, so it only tells players apart within one day.
-- Rows older than 180 days are deleted every night (see `scheduled` in src/index.ts).

-- One row per page load.
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,                    -- YYYY-MM-DD (UTC)
  visitor TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',     -- two-letter code from Cloudflare
  device TEXT NOT NULL DEFAULT '',      -- phone | tablet | computer
  browser TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  installed INTEGER NOT NULL DEFAULT 0, -- opened from the Dock / Home Screen
  referrer TEXT NOT NULL DEFAULT '',    -- site they came from (domain only), '' if none
  load_ms INTEGER,                      -- page start to game ready
  webgl INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS sessions_by_day ON sessions (day);
CREATE INDEX IF NOT EXISTS sessions_by_visitor ON sessions (visitor, created_at);

-- One row per run (finished, quit, restarted or tab closed).
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'hard')),
  controls TEXT NOT NULL,               -- keyboard | mouse | touch | gamepad
  device TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL,
  rows_passed INTEGER NOT NULL,
  best_combo INTEGER NOT NULL,
  seconds REAL NOT NULL,
  ended TEXT NOT NULL,                  -- over | quit | restart | left
  top_speed REAL NOT NULL DEFAULT 0,    -- m/s
  fps INTEGER,                          -- average frames per second while playing
  pickups TEXT NOT NULL DEFAULT '{}',   -- JSON: power-up kind -> times taken
  jackpot_hits INTEGER NOT NULL DEFAULT 0,
  jumps INTEGER NOT NULL DEFAULT 0,
  qualified INTEGER NOT NULL DEFAULT 0, -- made that board's top 10
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS runs_by_day ON runs (day);
CREATE INDEX IF NOT EXISTS runs_by_visitor ON runs (visitor, created_at);

-- JavaScript errors players hit.
CREATE TABLE IF NOT EXISTS errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  message TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS errors_by_day ON errors (day);
CREATE INDEX IF NOT EXISTS errors_by_visitor ON errors (visitor, created_at);
