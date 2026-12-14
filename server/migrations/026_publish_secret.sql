-- The stream key is public (watch links, Discover); publishing additionally needs this secret: OBS key = "<key>?s=<secret>".
CREATE EXTENSION IF NOT EXISTS pgcrypto;
ALTER TABLE stream_keys ADD COLUMN IF NOT EXISTS publish_secret TEXT NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex');
