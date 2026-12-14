-- The founding plan's Google Sheet (Matt, Dec 13 2026: "we need to have a google sheets that represents the output of
-- the assumptions for the user to look at"). MyWildflower makes it in the school's Drive folder and redoes it on request.
ALTER TABLE plan_exercises ADD COLUMN IF NOT EXISTS sheet_id text CHECK (sheet_id IS NULL OR sheet_id ~ '^[A-Za-z0-9_-]{10,200}$');
ALTER TABLE plan_exercises ADD COLUMN IF NOT EXISTS sheet_updated_at timestamptz;
