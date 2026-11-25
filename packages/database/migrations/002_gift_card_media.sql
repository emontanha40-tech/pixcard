-- PixCard Migration 002: Optional photo/institutional logo, caption, and custom artwork ID on gift cards
ALTER TABLE gift_cards
  ADD COLUMN IF NOT EXISTS artwork_id TEXT,
  ADD COLUMN IF NOT EXISTS media_data_url TEXT,
  ADD COLUMN IF NOT EXISTS media_caption TEXT;
