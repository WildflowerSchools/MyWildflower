-- Re-enrollment and next year's projected class (Matt, Dec 13 2026): how likely each current child is to come back
-- (0, 25, 50, 75 or 100 percent; empty until someone sets it), and how much each admissions stage counts toward next
-- year's class (percent per stage).
ALTER TABLE enrollment_children ADD COLUMN IF NOT EXISTS reenroll_pct smallint CHECK (reenroll_pct IS NULL OR reenroll_pct IN (0, 25, 50, 75, 100));
ALTER TABLE enrollment_settings ADD COLUMN IF NOT EXISTS stage_weights jsonb CHECK (stage_weights IS NULL OR (jsonb_typeof(stage_weights) = 'object' AND pg_column_size(stage_weights) < 2000));
