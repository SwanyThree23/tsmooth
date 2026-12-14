-- Auth issues Prisma cuid string IDs, so every user reference must be TEXT and must not point at a separate users table.
DO $$
DECLARE
  target RECORD;
  fk RECORD;
BEGIN
  FOR target IN
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.data_type <> 'text'
      AND (c.table_name, c.column_name) IN (
        ('stream_keys','user_id'), ('stream_sessions','user_id'), ('golden_wall_entries','user_id'),
        ('viewer_subscriptions','creator_user_id'), ('viewer_subscriptions','viewer_user_id'),
        ('creator_sub_tiers','creator_user_id'), ('creator_sub_tiers','viewer_user_id'),
        ('stream_access','user_id'), ('gift_items','user_id'), ('creator_tiers','user_id'),
        ('user_profiles','user_id'), ('user_settings','user_id'), ('character_bible','user_id'),
        ('chat_commands','user_id'), ('stream_goals','user_id'), ('stream_polls','user_id'),
        ('clip_reels','user_id'), ('scheduled_streams','user_id'), ('stream_clips','user_id'),
        ('video_posts','user_id'), ('obs_settings','user_id')
      )
  LOOP
    FOR fk IN
      SELECT tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage k
        ON k.constraint_name = tc.constraint_name AND k.table_name = tc.table_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_name = target.table_name
        AND k.column_name = target.column_name
    LOOP
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', target.table_name, fk.constraint_name);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE TEXT USING %I::text',
                   target.table_name, target.column_name, target.column_name);
  END LOOP;
END $$;

-- Gifts can come from anonymous viewers and arrive between sessions.
ALTER TABLE golden_wall_entries ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE golden_wall_entries ALTER COLUMN stream_id DROP NOT NULL;
ALTER TABLE golden_wall_entries ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE golden_wall_entries ADD COLUMN IF NOT EXISTS stream_key TEXT;
CREATE INDEX IF NOT EXISTS golden_wall_stream_key_idx ON golden_wall_entries (stream_key, created_at DESC);

-- One personal key per user; workspace keys are unique per (workspace_id, label) from 021.
CREATE UNIQUE INDEX IF NOT EXISTS stream_keys_personal_user_idx
  ON stream_keys (user_id) WHERE workspace_id IS NULL;

CREATE INDEX IF NOT EXISTS viewer_sub_stripe_idx ON viewer_subscriptions (stripe_sub_id);

-- Stripe idempotency: a redelivered webhook must not record the same payment twice.
ALTER TABLE golden_wall_entries ADD COLUMN IF NOT EXISTS stripe_ref TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS golden_wall_stripe_ref_idx ON golden_wall_entries (stripe_ref);

-- Open Checkout session for a not-yet-paid subscription, expired if the viewer starts another.
ALTER TABLE viewer_subscriptions ADD COLUMN IF NOT EXISTS pending_checkout_id TEXT;
