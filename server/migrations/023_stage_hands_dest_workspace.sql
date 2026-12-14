-- Hand raise tracking on stage participants
ALTER TABLE stage_participants
  ADD COLUMN IF NOT EXISTS hand_raised_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS user_id        TEXT,
  ADD COLUMN IF NOT EXISTS socket_id      TEXT,
  ADD COLUMN IF NOT EXISTS latency_ms     INT;

-- Workspace-scoped destination management
ALTER TABLE destinations
  ADD COLUMN IF NOT EXISTS workspace_id TEXT;

CREATE INDEX IF NOT EXISTS idx_dest_workspace ON destinations(workspace_id)
  WHERE workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stage_hand_raised
  ON stage_participants(stream_key, hand_raised_at)
  WHERE hand_raised_at IS NOT NULL;
