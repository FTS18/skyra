-- Global unique site visitor counter (zero Firebase quota usage).
CREATE TABLE IF NOT EXISTS site_view_totals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  total_views INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO site_view_totals (id, total_views, updated_at)
VALUES (1, 0, 0);

CREATE TABLE IF NOT EXISTS site_view_visitors (
  visitor_hash TEXT PRIMARY KEY,
  first_seen_at INTEGER NOT NULL
);
