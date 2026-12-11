CREATE TABLE IF NOT EXISTS character_bible (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  name TEXT NOT NULL,
  archetype TEXT NOT NULL DEFAULT 'Host/Creator',
  description TEXT,
  s3_key TEXT,
  photo_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_character_bible_user_id ON character_bible(user_id);
