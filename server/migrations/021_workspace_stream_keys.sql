-- Allow workspace-scoped stream keys (multiple per workspace, one per label)
ALTER TABLE stream_keys DROP CONSTRAINT IF EXISTS stream_keys_user_id_key;
ALTER TABLE stream_keys ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE stream_keys ADD COLUMN IF NOT EXISTS label TEXT NOT NULL DEFAULT 'Main';
ALTER TABLE stream_keys DROP CONSTRAINT IF EXISTS stream_keys_workspace_label_key;
ALTER TABLE stream_keys ADD CONSTRAINT stream_keys_workspace_label_key
  UNIQUE (workspace_id, label);
CREATE INDEX IF NOT EXISTS stream_keys_workspace_id_idx ON stream_keys (workspace_id);
CREATE INDEX IF NOT EXISTS stream_keys_key_value_idx ON stream_keys (key_value);
