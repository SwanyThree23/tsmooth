-- Scheduled streams
CREATE TABLE IF NOT EXISTS scheduled_streams (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  start_time      TIMESTAMPTZ NOT NULL,
  duration_mins   INTEGER NOT NULL DEFAULT 60,
  platforms       TEXT[] NOT NULL DEFAULT '{"seewhy"}',
  tier            TEXT NOT NULL DEFAULT 'public' CHECK (tier IN ('public','members','private')),
  registered_count INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sched_user_idx ON scheduled_streams (user_id, start_time);

-- Gift items (creator-defined)
CREATE TABLE IF NOT EXISTS gift_items (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL,
  icon        TEXT NOT NULL DEFAULT '🎁',
  name        TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 50),
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS gifts_user_idx ON gift_items (user_id, active);

-- Stream clips (trim handles on recording sessions)
CREATE TABLE IF NOT EXISTS stream_clips (
  id                     SERIAL PRIMARY KEY,
  user_id                INTEGER NOT NULL,
  recording_session_id   INTEGER,
  title                  TEXT NOT NULL,
  stream_title           TEXT NOT NULL DEFAULT '',
  stream_date            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  duration_secs          INTEGER NOT NULL DEFAULT 60,
  in_pct                 REAL NOT NULL DEFAULT 0,
  out_pct                REAL NOT NULL DEFAULT 100,
  published              BOOLEAN NOT NULL DEFAULT FALSE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS clips_user_idx ON stream_clips (user_id, created_at DESC);

-- Per-user stream keys (RTMP credential stored server-side only)
CREATE TABLE IF NOT EXISTS stream_keys (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL UNIQUE,
  key_value   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rotated_at  TIMESTAMPTZ
);

-- User profiles (public-facing page data)
CREATE TABLE IF NOT EXISTS user_profiles (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL UNIQUE,
  handle          TEXT NOT NULL UNIQUE,
  display_name    TEXT NOT NULL DEFAULT '',
  bio             TEXT NOT NULL DEFAULT '',
  avatar_color    TEXT NOT NULL DEFAULT '#E0A800',
  banner_color    TEXT NOT NULL DEFAULT '#1A1A2E',
  show_tip_btn    BOOLEAN NOT NULL DEFAULT TRUE,
  show_sub_btn    BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- User settings (notification prefs, stream defaults)
CREATE TABLE IF NOT EXISTS user_settings (
  id               SERIAL PRIMARY KEY,
  user_id          INTEGER NOT NULL UNIQUE,
  stream_title_tpl TEXT NOT NULL DEFAULT '🔴 LIVE with {name}',
  default_privacy  TEXT NOT NULL DEFAULT 'public',
  email_tips       BOOLEAN NOT NULL DEFAULT TRUE,
  email_subs       BOOLEAN NOT NULL DEFAULT TRUE,
  email_follows    BOOLEAN NOT NULL DEFAULT TRUE,
  email_raids      BOOLEAN NOT NULL DEFAULT FALSE,
  email_milestones BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
