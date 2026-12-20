-- Skyra Gallery & Live Atlas schema (Cloudflare D1 / SQLite)
-- Zero-credit-card friendly: stores compact EXIF-stripped WebP blobs (< 650 KB)
-- in gallery_blobs until an R2 bucket is enabled in the Cloudflare Dashboard.

CREATE TABLE IF NOT EXISTS gallery_plates (
  id TEXT PRIMARY KEY,
  ticket_jti TEXT UNIQUE NOT NULL,
  delete_token_hash TEXT NOT NULL,

  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'unlisted', 'private')),
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('pending', 'live', 'hidden', 'removed')),
  license TEXT NOT NULL DEFAULT 'cc-by-4.0' CHECK (license IN ('cc-by-4.0', 'cc0')),
  consent_at INTEGER NOT NULL,
  consent_version TEXT NOT NULL DEFAULT 'v1',

  title TEXT NOT NULL,
  notes TEXT,
  capture_month TEXT,
  coarse_region TEXT,

  ra_deg REAL NOT NULL,
  dec_deg REAL NOT NULL,
  fov_w_deg REAL NOT NULL,
  fov_h_deg REAL NOT NULL,
  roll_deg REAL NOT NULL,
  parity INTEGER NOT NULL CHECK (parity IN (-1, 1)),
  pixel_scale_arcsec REAL NOT NULL,
  matched_inliers INTEGER NOT NULL,
  log_odds_score REAL NOT NULL,
  residual_rms_px REAL NOT NULL,
  index_source TEXT NOT NULL,
  healpix_o5 INTEGER NOT NULL,

  display_bytes INTEGER NOT NULL,
  thumb_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,

  report_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_plates_public_feed
  ON gallery_plates (visibility, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_plates_public_score
  ON gallery_plates (visibility, status, log_odds_score DESC);

CREATE INDEX IF NOT EXISTS idx_plates_atlas_healpix
  ON gallery_plates (visibility, status, healpix_o5, log_odds_score DESC);

CREATE TABLE IF NOT EXISTS gallery_blobs (
  plate_id TEXT NOT NULL REFERENCES gallery_plates(id) ON DELETE CASCADE,
  variant TEXT NOT NULL CHECK (variant IN ('display', 'thumb')),
  content_type TEXT NOT NULL DEFAULT 'image/webp',
  data BLOB NOT NULL,
  PRIMARY KEY (plate_id, variant)
);

CREATE TABLE IF NOT EXISTS plate_dso_tags (
  plate_id TEXT NOT NULL REFERENCES gallery_plates(id) ON DELETE CASCADE,
  dso_id TEXT NOT NULL,
  PRIMARY KEY (plate_id, dso_id)
);

CREATE INDEX IF NOT EXISTS idx_dso_tags_lookup
  ON plate_dso_tags (dso_id, plate_id);

CREATE TABLE IF NOT EXISTS plate_reports (
  id TEXT PRIMARY KEY,
  plate_id TEXT NOT NULL REFERENCES gallery_plates(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('nsfw', 'copyright', 'privacy_pii', 'spam', 'other')),
  details TEXT,
  reporter_ip_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  created_at INTEGER NOT NULL,
  UNIQUE (plate_id, reporter_ip_hash)
);

CREATE TABLE IF NOT EXISTS upload_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
