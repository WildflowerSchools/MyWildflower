-- School settings (Admin of a school's own app, under /school/:id/settings). Safe to run again.
-- Admissions: which system the school takes applications in. NULL until the school chooses.
--   transparent_classroom | mywildflower | other (admissions_other names it)
-- after_submit_url: where MyWildflower's application page sends a family after they apply (an https address).
ALTER TABLE enrollment_settings ADD COLUMN IF NOT EXISTS admissions text;
ALTER TABLE enrollment_settings ADD COLUMN IF NOT EXISTS admissions_other text;
ALTER TABLE enrollment_settings ADD COLUMN IF NOT EXISTS after_submit_url text;
DO $$ BEGIN
  ALTER TABLE enrollment_settings ADD CONSTRAINT enrollment_settings_admissions_check
    CHECK (admissions IS NULL OR admissions IN ('transparent_classroom', 'mywildflower', 'other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE enrollment_settings ADD CONSTRAINT enrollment_settings_after_submit_check
    CHECK (after_submit_url IS NULL OR after_submit_url ~ '^https://[^\s]{3,}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
