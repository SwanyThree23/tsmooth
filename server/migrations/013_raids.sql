CREATE TABLE IF NOT EXISTS raids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_stream_key TEXT NOT NULL,
  to_stream_key TEXT NOT NULL,
  viewer_count INT NOT NULL DEFAULT 0,
  message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS raids_to_key_idx ON raids(to_stream_key, sent_at DESC);
CREATE INDEX IF NOT EXISTS raids_from_key_idx ON raids(from_stream_key, sent_at DESC);
