-- Wildflower confirms a school's name (Dec 14 2026). The school name proposal worksheet carries the confirmation:
-- the name Wildflower confirmed, the day, and who confirmed it. Only the support team sets these. Field Guide keeps the
-- confirmed name as school facts (confirmedSchoolName, schoolNameConfirmedOn); fg_saved_at says it got there, and the
-- server tries again while it hasn't. The Filings page reads the confirmation: no incorporation until the name is
-- confirmed.
--
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.

ALTER TABLE school_worksheets ADD COLUMN IF NOT EXISTS confirmed_name text CHECK (confirmed_name IS NULL OR length(btrim(confirmed_name)) BETWEEN 1 AND 200);
ALTER TABLE school_worksheets ADD COLUMN IF NOT EXISTS confirmed_on date;
ALTER TABLE school_worksheets ADD COLUMN IF NOT EXISTS confirmed_by text CHECK (confirmed_by IS NULL OR length(confirmed_by) <= 320);
ALTER TABLE school_worksheets ADD COLUMN IF NOT EXISTS fg_saved_at timestamptz;

GRANT UPDATE (confirmed_name, confirmed_on, confirmed_by, fg_saved_at) ON school_worksheets TO wf_app;

-- The school can't confirm its own name: a change to the confirmation needs the support team.
CREATE OR REPLACE FUNCTION wf_worksheet_confirmation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = platform, public AS $$
BEGIN
  IF (NEW.confirmed_name IS DISTINCT FROM OLD.confirmed_name OR NEW.confirmed_on IS DISTINCT FROM OLD.confirmed_on
      OR NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by) AND current_user = 'wf_app' AND NOT wf_is_support_team() THEN
    RAISE EXCEPTION 'Only Wildflower''s support team confirms a school''s name' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS school_worksheets_confirmation_guard ON school_worksheets;
CREATE TRIGGER school_worksheets_confirmation_guard BEFORE UPDATE ON school_worksheets
  FOR EACH ROW EXECUTE FUNCTION wf_worksheet_confirmation_guard();
