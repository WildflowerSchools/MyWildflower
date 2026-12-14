-- Tuition per family, the year's tuition billing plan and the enrollment documents a school uses (Matt, Dec 13 2026:
-- a tab to set each family's tuition against the school's tuition plan, an enrollment set-up tab with the documents
-- families fill out, and tuition billing pages under Finance). Safe to re-run.
--
-- Who may do what: the same people as the rest of enrollment (the school's own people, through RLS on the child).

CREATE TABLE IF NOT EXISTS enrollment_tuition (
  child_id    uuid          NOT NULL REFERENCES enrollment_children(id) ON DELETE CASCADE,
  -- the school year it is for, like 2027-28
  school_year text          NOT NULL CHECK (school_year ~ '^\d{4}-\d{2}$'),
  -- the tuition plan's rate it starts from: program and schedule, as the plan names them
  rate        text          CHECK (length(rate) <= 300),
  -- full, moderately reduced, significantly reduced (the plan's flexible levels) or a set amount
  level       text          NOT NULL DEFAULT 'full' CHECK (level IN ('full', 'moderate', 'reduced', 'custom')),
  annual      numeric(10,2) CHECK (annual IS NULL OR (annual >= 0 AND annual < 1000000)),
  note        text          CHECK (length(note) <= 1000),
  updated_at  timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (child_id, school_year)
);

-- The tuition billing plan for each year ({ "2027-28": { installments, firstDue, dueDay, deposit, lateFee, lateAfterDays, siblingPct } })
-- and which enrollment documents the school uses, with the school document for each ({ form_key: { used, docId } }).
ALTER TABLE enrollment_settings ADD COLUMN IF NOT EXISTS billing jsonb CHECK (billing IS NULL OR (jsonb_typeof(billing) = 'object' AND pg_column_size(billing) < 8000));
ALTER TABLE enrollment_settings ADD COLUMN IF NOT EXISTS form_docs jsonb CHECK (form_docs IS NULL OR (jsonb_typeof(form_docs) = 'object' AND pg_column_size(form_docs) < 4000));

ALTER TABLE enrollment_tuition ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS et_school ON enrollment_tuition;
CREATE POLICY et_school ON enrollment_tuition FOR ALL TO wf_app
  USING (wf_enrollment_child_school(child_id) IN (SELECT wf_my_school_keys()))
  WITH CHECK (wf_enrollment_child_school(child_id) IN (SELECT wf_my_school_keys()));
GRANT SELECT, INSERT, UPDATE, DELETE ON enrollment_tuition TO wf_app;
