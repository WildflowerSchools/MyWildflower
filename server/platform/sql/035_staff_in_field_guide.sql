-- Staff in Field Guide (Dec 14 2026: Field Guide is the database for a school's staff). A staff member a school adds
-- is created in Field Guide (a person with a school role); staff_members keeps only what is the school's own (job
-- title, hours, payroll link, notes) against that person, plus the role row and its kind. A row with no Field Guide
-- person is waiting to be sent (fg_error says why it hasn't gone yet). Additive only.
ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS fg_role_id uuid;
ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE staff_members ADD COLUMN IF NOT EXISTS fg_error text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_category_check') THEN
    ALTER TABLE staff_members ADD CONSTRAINT staff_members_category_check CHECK (category IS NULL OR category IN ('Classroom Staff', 'Fellow', 'Other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_fg_error_check') THEN
    ALTER TABLE staff_members ADD CONSTRAINT staff_members_fg_error_check CHECK (fg_error IS NULL OR length(fg_error) <= 500);
  END IF;
END $$;
