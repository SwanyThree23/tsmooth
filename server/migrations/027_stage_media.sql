-- Real multi-panel stage: each device is a participant; on-stage guests hold a panel slot and publish to stage/<key>/<id>.
ALTER TABLE stage_participants
  ADD COLUMN IF NOT EXISTS device_id  TEXT,
  ADD COLUMN IF NOT EXISTS slot       INT,
  ADD COLUMN IF NOT EXISTS publishing BOOLEAN NOT NULL DEFAULT false;

-- One live entry per user device, and one guest per panel slot, even under concurrent requests.
DROP INDEX IF EXISTS idx_stage_user_device;
CREATE UNIQUE INDEX IF NOT EXISTS uq_stage_user_device
  ON stage_participants (stream_key, user_id, device_id)
  WHERE status <> 'dismissed';
CREATE UNIQUE INDEX IF NOT EXISTS uq_stage_slot
  ON stage_participants (stream_key, slot)
  WHERE status = 'on_stage';

-- Shared room state every device renders from (spotlighted panel).
CREATE TABLE IF NOT EXISTS stage_rooms (
  stream_key TEXT PRIMARY KEY,
  focus_id   UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A paid plan only counts when billing (stripe_sub_id) or an admin (granted_by) set it;
-- rows users wrote themselves through the old PATCH /api/tiers/me are treated as free.
ALTER TABLE creator_tiers ADD COLUMN IF NOT EXISTS granted_by TEXT;
