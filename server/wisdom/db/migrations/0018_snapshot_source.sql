-- A resource held in Wisdom that was copied from somewhere else (a Google Doc it was detached from) remembers
-- where, when it was copied, and when the source was last seen to change, so staff can tell when the
-- original has moved on since the copy was made. Null for everything else.
ALTER TABLE "wisdom"."items" ADD COLUMN IF NOT EXISTS "snapshot_of" jsonb;
