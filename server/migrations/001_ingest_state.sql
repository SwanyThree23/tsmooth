-- RTMP ingest state: written by MediaMTX on_publish webhook, read by Studio pill
CREATE TABLE IF NOT EXISTS ingest_state (
  stream_key  TEXT        PRIMARY KEY,
  live        BOOLEAN     NOT NULL DEFAULT false,
  started_at  TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Expire stale rows that never received an on_unpublish (crash safety)
-- Run nightly: DELETE FROM ingest_state WHERE live = false AND updated_at < now() - interval '1 hour';
