-- Skyra Gallery community features: author filter index, plate likes, and moderation nsfw_score

ALTER TABLE gallery_plates ADD COLUMN nsfw_score REAL;
ALTER TABLE gallery_plates ADD COLUMN likes_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS plate_likes (
  plate_id TEXT NOT NULL REFERENCES gallery_plates(id) ON DELETE CASCADE,
  voter_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (plate_id, voter_hash)
);

CREATE INDEX IF NOT EXISTS idx_plates_public_author
  ON gallery_plates (visibility, status, owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_plates_public_likes
  ON gallery_plates (visibility, status, likes_count DESC);
