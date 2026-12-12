-- Stream fundraising goals
CREATE TABLE IF NOT EXISTS stream_goals (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  target_cents INTEGER NOT NULL CHECK(target_cents >= 100),
  raised_cents INTEGER NOT NULL DEFAULT 0 CHECK(raised_cents >= 0),
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS stream_goals_user_active ON stream_goals(user_id, active);

-- Custom chat commands (!trigger → response)
CREATE TABLE IF NOT EXISTS chat_commands (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trigger     TEXT NOT NULL CHECK(length(trigger) BETWEEN 2 AND 32),
  response    TEXT NOT NULL CHECK(length(response) BETWEEN 1 AND 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, trigger)
);
CREATE INDEX IF NOT EXISTS chat_commands_user ON chat_commands(user_id);
