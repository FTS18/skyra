-- Phase 3+: Store compact unmatched transient coordinates per plate for 2-epoch Atlas Catalog Blink
ALTER TABLE gallery_plates ADD COLUMN transients_json TEXT;
