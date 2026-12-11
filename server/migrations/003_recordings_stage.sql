CREATE TABLE IF NOT EXISTS recording_sessions (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_key   TEXT        NOT NULL,
  participant  TEXT        NOT NULL,
  role         TEXT        NOT NULL DEFAULT 'GUEST',
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at     TIMESTAMPTZ,
  chunk_count  INT         NOT NULL DEFAULT 0,
  total_bytes  BIGINT      NOT NULL DEFAULT 0,
  retain_until TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '30 days',
  s3_prefix    TEXT
);
CREATE TABLE IF NOT EXISTS recording_chunks (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    UUID        NOT NULL REFERENCES recording_sessions(id) ON DELETE CASCADE,
  chunk_index   INT         NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL,
  duration_secs INT,
  size_bytes    BIGINT      NOT NULL DEFAULT 0,
  s3_key        TEXT,
  trim_in_secs  FLOAT,
  trim_out_secs FLOAT,
  UNIQUE(session_id, chunk_index)
);
CREATE TABLE IF NOT EXISTS stage_participants (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_key  TEXT        NOT NULL,
  name        TEXT        NOT NULL,
  role        TEXT        NOT NULL DEFAULT 'GUEST',
  status      TEXT        NOT NULL DEFAULT 'waiting',
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  promoted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_stage_stream ON stage_participants(stream_key, status);
