-- Phase 2: Firebase Auth owner attribution, Unlisted share tokens, and Private Sky Vault

ALTER TABLE gallery_plates ADD COLUMN owner_id TEXT;
ALTER TABLE gallery_plates ADD COLUMN owner_name TEXT;
ALTER TABLE gallery_plates ADD COLUMN share_token TEXT;

CREATE INDEX IF NOT EXISTS idx_plates_owner
  ON gallery_plates (owner_id, created_at DESC);
