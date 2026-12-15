-- Does the school use Transparent Classroom? (Matt, Dec 15 2026: a school can use TC for its classrooms without taking
-- applications there, so this is its own Families setting, apart from where families apply.) NULL until the school
-- answers; schools that already chose TC for admissions or linked TC count as yes. Safe to run again.
ALTER TABLE enrollment_settings ADD COLUMN IF NOT EXISTS uses_tc boolean;
UPDATE enrollment_settings SET uses_tc = true
  WHERE uses_tc IS NULL AND (admissions = 'transparent_classroom' OR school_key IN (SELECT school_key FROM tc_links));
