CREATE TABLE IF NOT EXISTS stream_sessions (
  id          SERIAL       PRIMARY KEY,
  user_id     INTEGER      NOT NULL,
  stream_key  TEXT         NOT NULL,
  started_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  ended_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS stream_sessions_key_idx  ON stream_sessions (stream_key, started_at DESC);
CREATE INDEX IF NOT EXISTS stream_sessions_user_idx ON stream_sessions (user_id, started_at DESC);
