-- Real multi-panel stage: each device is a participant; on-stage guests hold a panel slot and publish to stage/<key>/<id>.
ALTER TABLE stage_participants
  ADD COLUMN IF NOT EXISTS device_id  TEXT,
  ADD COLUMN IF NOT EXISTS slot       INT,
  ADD COLUMN IF NOT EXISTS publishing BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_stage_user_device
  ON stage_participants (stream_key, user_id, device_id)
  WHERE status <> 'dismissed';

-- Shared room state every device renders from (spotlighted panel).
CREATE TABLE IF NOT EXISTS stage_rooms (
  stream_key TEXT PRIMARY KEY,
  focus_id   UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
