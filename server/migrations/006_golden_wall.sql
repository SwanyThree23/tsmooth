-- Golden Wall entries: public real-time tip/gift wall
CREATE TABLE IF NOT EXISTS golden_wall_entries (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL,
  stream_id    INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  message      TEXT,
  entry_type   TEXT NOT NULL CHECK (entry_type IN ('tip','gift')),
  tier         TEXT NOT NULL CHECK (tier IN ('Fan','Supporter','Ride or Die')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS golden_wall_stream_idx ON golden_wall_entries (stream_id, created_at DESC);

-- AURA AI call tracking (also maintained in Redis; this is the durable log)
CREATE TABLE IF NOT EXISTS aura_sessions (
  id           SERIAL PRIMARY KEY,
  stream_id    INTEGER NOT NULL,
  mode         TEXT NOT NULL CHECK (mode IN ('SASSY','HYPE','CALM','KIND')),
  trigger_type TEXT NOT NULL,
  response     TEXT NOT NULL,
  tokens_used  INTEGER,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS aura_stream_hour_idx ON aura_sessions (stream_id, created_at DESC);

-- Creator subscription tiers (viewer → creator)
CREATE TABLE IF NOT EXISTS creator_sub_tiers (
  id              SERIAL PRIMARY KEY,
  creator_user_id INTEGER NOT NULL,
  viewer_user_id  INTEGER NOT NULL,
  tier            TEXT NOT NULL CHECK (tier IN ('Fan','Supporter','Ride or Die')),
  amount_cents    INTEGER NOT NULL,
  stripe_sub_id   TEXT,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (creator_user_id, viewer_user_id)
);

CREATE INDEX IF NOT EXISTS creator_sub_creator_idx ON creator_sub_tiers (creator_user_id, active);
