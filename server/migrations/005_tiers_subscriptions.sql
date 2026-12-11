-- Platform creator tiers
CREATE TABLE IF NOT EXISTS creator_tiers (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL UNIQUE,
  plan            TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','creator','pro','studio')),
  panel_limit     INTEGER NOT NULL DEFAULT 1,
  stripe_sub_id   TEXT,
  current_period_end TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS creator_tiers_user_idx ON creator_tiers (user_id);

-- Viewer subscriptions to creators (Fan $5 / Supporter $10 / Ride or Die $20)
CREATE TABLE IF NOT EXISTS viewer_subscriptions (
  id              SERIAL PRIMARY KEY,
  creator_user_id INTEGER NOT NULL,
  viewer_user_id  INTEGER NOT NULL,
  tier            TEXT NOT NULL CHECK (tier IN ('Fan','Supporter','Ride or Die')),
  amount_cents    INTEGER NOT NULL,
  stripe_sub_id   TEXT,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (creator_user_id, viewer_user_id)
);

CREATE INDEX IF NOT EXISTS viewer_sub_creator_idx ON viewer_subscriptions (creator_user_id, active);
CREATE INDEX IF NOT EXISTS viewer_sub_viewer_idx  ON viewer_subscriptions (viewer_user_id, active);

-- Paywall stream access (mirrors Redis: stream-access:${userId}:${streamId})
CREATE TABLE IF NOT EXISTS stream_access (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL,
  stream_id       INTEGER NOT NULL,
  granted_via     TEXT NOT NULL CHECK (granted_via IN ('subscription','one_time','free')),
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, stream_id)
);

CREATE INDEX IF NOT EXISTS stream_access_user_idx ON stream_access (user_id, stream_id);
