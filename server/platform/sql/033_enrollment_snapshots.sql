-- Enrollment numbers by day, so the school home's Enrollment card can show the change since last week (Dec 14 2026).
-- One row per school per day per school year: the projection and pipeline numbers as the card worked them out.
-- Written by the school's own people as they open the card (RLS); nothing else reads it.
CREATE TABLE IF NOT EXISTS enrollment_snapshots (
  school_key text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  year_label text        NOT NULL CHECK (year_label ~ '^\d{4}-\d{2}$'),
  taken_on   date        NOT NULL DEFAULT current_date,
  numbers    jsonb       NOT NULL CHECK (jsonb_typeof(numbers) = 'object' AND pg_column_size(numbers) < 4000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_key, year_label, taken_on)
);

ALTER TABLE enrollment_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS esn_school ON enrollment_snapshots;
CREATE POLICY esn_school ON enrollment_snapshots FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
REVOKE ALL ON enrollment_snapshots FROM wf_app;
GRANT SELECT, INSERT, UPDATE ON enrollment_snapshots TO wf_app;
