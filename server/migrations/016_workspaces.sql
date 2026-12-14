-- Multi-tenant workspaces, members, invites and audit log (recreated from the live schema)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS workspaces (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  slug              TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  plan              TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','creator','pro','studio')),
  owner_id          TEXT NOT NULL,
  avatar_url        TEXT,
  brand_colors      JSONB DEFAULT '{}'::jsonb,
  stripe_account_id TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS workspaces_owner_idx ON workspaces (owner_id);

CREATE TABLE IF NOT EXISTS workspace_members (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner','admin','editor','moderator','viewer')),
  invited_by   TEXT,
  invited_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at  TIMESTAMPTZ,
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS wm_workspace_role_idx ON workspace_members (workspace_id, role);
CREATE INDEX IF NOT EXISTS wm_user_idx ON workspace_members (user_id);

CREATE TABLE IF NOT EXISTS workspace_invites (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email        TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin','editor','moderator','viewer')),
  token        TEXT NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
  invited_by   TEXT NOT NULL,
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  accepted_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS wi_ws_idx ON workspace_invites (workspace_id);
CREATE INDEX IF NOT EXISTS wi_email_idx ON workspace_invites (email, accepted_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  action       TEXT NOT NULL,
  resource     TEXT,
  resource_id  TEXT,
  old_value    JSONB,
  new_value    JSONB,
  metadata     JSONB DEFAULT '{}'::jsonb,
  ip_address   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS al_ws_time_idx ON audit_logs (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS al_user_time_idx ON audit_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS al_action_idx ON audit_logs (action, workspace_id);

ALTER TABLE ingest_state      ADD COLUMN IF NOT EXISTS workspace_id TEXT;
ALTER TABLE destinations      ADD COLUMN IF NOT EXISTS workspace_id TEXT;
ALTER TABLE scheduled_streams ADD COLUMN IF NOT EXISTS workspace_id TEXT;
ALTER TABLE stream_keys       ADD COLUMN IF NOT EXISTS workspace_id TEXT;
ALTER TABLE stream_goals      ADD COLUMN IF NOT EXISTS workspace_id TEXT;
ALTER TABLE stream_sessions   ADD COLUMN IF NOT EXISTS workspace_id TEXT;
ALTER TABLE stream_polls      ADD COLUMN IF NOT EXISTS workspace_id TEXT;
