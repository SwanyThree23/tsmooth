CREATE TABLE IF NOT EXISTS destinations (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      TEXT        NOT NULL,
  stream_key   TEXT        NOT NULL,
  label        TEXT        NOT NULL,
  platform     TEXT        NOT NULL,
  rtmp_url_enc TEXT        NOT NULL,
  key_enc      TEXT        NOT NULL,
  enabled      BOOLEAN     NOT NULL DEFAULT false,
  reach        INT         NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dest_stream ON destinations(stream_key, enabled);
