-- Creator's chosen AURA personality; automatic triggers are opt-in via the "Enable AURA" switch.
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS aura_mode TEXT NOT NULL DEFAULT 'HYPE';
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS aura_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_settings DROP CONSTRAINT IF EXISTS user_settings_aura_mode_check;
ALTER TABLE user_settings ADD CONSTRAINT user_settings_aura_mode_check
  CHECK (aura_mode IN ('SASSY','HYPE','CALM','KIND'));
