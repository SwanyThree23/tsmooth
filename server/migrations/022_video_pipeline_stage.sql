-- Add creative pipeline stage to video_posts for Kanban-style content management
ALTER TABLE video_posts
  ADD COLUMN IF NOT EXISTS pipeline_stage TEXT NOT NULL DEFAULT 'draft'
    CHECK (pipeline_stage IN ('draft','review','approved','published'));

CREATE INDEX IF NOT EXISTS video_posts_pipeline_stage_idx ON video_posts(pipeline_stage);
