-- Staff (Dec 14 2026): a school's staff, current and former; who works in which classroom on which shifts; the
-- people it is hiring (applications, screening, interviews, references); and which payroll system it uses.
-- Field Guide stays the record of who works at a school: its staff list shows here as is, and these rows add what
-- the school keeps for itself (start and end dates, payroll link, notes) and people Field Guide doesn't list.
-- Safe to re-run.
--
-- Who may do what: the school's own people (wf_my_school_keys), like enrollment.

CREATE TABLE IF NOT EXISTS staff_members (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key    text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  -- the Field Guide person, when Field Guide lists them at the school
  fg_person_id  uuid,
  name          text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  role          text        CHECK (length(role) <= 200),
  email         text        CHECK (email IS NULL OR (length(email) <= 320 AND email LIKE '%@%')),
  phone         text        CHECK (length(phone) <= 40),
  status        text        NOT NULL DEFAULT 'current' CHECK (status IN ('current', 'former')),
  start_on      date,
  end_on        date,
  hours         text        CHECK (length(hours) <= 100),
  -- this person's page in the payroll system, or their id there
  payroll_link  text        CHECK (length(payroll_link) <= 1000),
  notes         text        CHECK (length(notes) <= 10000),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_members_fg ON staff_members(school_key, fg_person_id) WHERE fg_person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS staff_members_school ON staff_members(school_key, status);

CREATE TABLE IF NOT EXISTS staff_candidates (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key    text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  name          text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  email         text        CHECK (email IS NULL OR (length(email) <= 320 AND email LIKE '%@%')),
  phone         text        CHECK (length(phone) <= 40),
  role          text        CHECK (length(role) <= 200),
  stage         text        NOT NULL DEFAULT 'applied'
                CHECK (stage IN ('applied', 'screening', 'interview', 'references', 'offer', 'hired', 'not_moving_forward')),
  source        text        CHECK (length(source) <= 200),
  interview_on  date,
  -- [{ name, relationship, phone, done, notes }]
  refs          jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(refs) = 'array' AND pg_column_size(refs) < 8000),
  notes         text        CHECK (length(notes) <= 10000),
  stage_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_candidates_school ON staff_candidates(school_key, stage);

-- One row per school: the payroll system ({ system, other, url }) and the weekly schedule
-- ({ classrooms: [name], shifts: [{ key, label, start, end }], cells: { "classroom|shift|day": [staff ids] } }).
CREATE TABLE IF NOT EXISTS staff_settings (
  school_key    text        PRIMARY KEY CHECK (length(school_key) BETWEEN 1 AND 100),
  payroll       jsonb       CHECK (payroll IS NULL OR (jsonb_typeof(payroll) = 'object' AND pg_column_size(payroll) < 2000)),
  schedule      jsonb       CHECK (schedule IS NULL OR (jsonb_typeof(schedule) = 'object' AND pg_column_size(schedule) < 60000)),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sm_school ON staff_members;
DROP POLICY IF EXISTS sc_school ON staff_candidates;
DROP POLICY IF EXISTS ss_school ON staff_settings;
CREATE POLICY sm_school ON staff_members FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY sc_school ON staff_candidates FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY ss_school ON staff_settings FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
GRANT SELECT, INSERT, UPDATE, DELETE ON staff_members, staff_candidates TO wf_app;
GRANT SELECT, INSERT, UPDATE ON staff_settings TO wf_app;
