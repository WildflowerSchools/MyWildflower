-- Board tool: archive a meeting (Matt, Dec 11 2026: "need to be able to archive a meeting"). An archived meeting leaves
-- the meeting lists, checks, attendance and the public page, and stays in the record; it can be brought back.
-- Additive only.

ALTER TABLE board_meetings ADD COLUMN IF NOT EXISTS archived_at timestamptz;
