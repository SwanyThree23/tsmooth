CREATE TABLE IF NOT EXISTS video_posts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stream_key  TEXT NOT NULL,
  title       TEXT NOT NULL,
  description TEXT,
  s3_key      TEXT,
  thumbnail_s3_key TEXT,
  duration_secs INTEGER,
  size_bytes  BIGINT,
  status      TEXT NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading','processing','ready','error')),
  paywall     BOOLEAN NOT NULL DEFAULT false,
  view_count  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS video_posts_user_idx ON video_posts(user_id);
CREATE INDEX IF NOT EXISTS video_posts_stream_idx ON video_posts(stream_key);
CREATE INDEX IF NOT EXISTS video_posts_status_idx ON video_posts(status);
