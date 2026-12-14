-- Roles (Dec 14 2026): how a school's teacher leaders divide the work of running the school. Each role has a
-- purpose, its accountabilities (each with how often it comes up), one holder, the people who support the holder,
-- and how the holder keeps the others involved. Each person says how much they want each role, and the team
-- reviews the whole set every year and when someone joins or leaves.
-- People are the school's staff as the Staff section lists them: a staff_members row id, or fg:<Field Guide person
-- id>; their names are kept beside the key, so a role still reads right when Field Guide can't be reached.
-- Safe to re-run.
--
-- Who may do what: the school's own people (wf_my_school_keys), like staff.

CREATE TABLE IF NOT EXISTS school_roles (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key       text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  name             text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  purpose          text        CHECK (length(purpose) <= 1000),
  -- [{ text, frequency }], frequency one of weekly, monthly, quarterly, annual, ongoing
  accountabilities jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(accountabilities) = 'array' AND pg_column_size(accountabilities) < 20000),
  -- { key, name } or null
  holder           jsonb       CHECK (holder IS NULL OR jsonb_typeof(holder) = 'object'),
  -- [{ key, name }]
  supporters       jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(supporters) = 'array' AND pg_column_size(supporters) < 4000),
  -- how the holder keeps the others involved (cc on emails, a weekly update, asks advice before deciding…)
  involve          text        CHECK (length(involve) <= 2000),
  held_since       date,
  notes            text        CHECK (length(notes) <= 5000),
  -- { "<person key>": "want" | "glad" | "grow" | "rather_not" }
  prefs            jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(prefs) = 'object' AND pg_column_size(prefs) < 4000),
  sort             integer     NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS school_roles_school ON school_roles(school_key, sort);

-- One row per school: who is dividing the roles ([{ key, name }]) and the last review.
CREATE TABLE IF NOT EXISTS school_roles_settings (
  school_key    text        PRIMARY KEY CHECK (length(school_key) BETWEEN 1 AND 100),
  people        jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(people) = 'array' AND pg_column_size(people) < 4000),
  reviewed_on   date,
  review_notes  text        CHECK (length(review_notes) <= 5000),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE school_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_roles_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sr_school ON school_roles;
DROP POLICY IF EXISTS srs_school ON school_roles_settings;
CREATE POLICY sr_school ON school_roles FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY srs_school ON school_roles_settings FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
GRANT SELECT, INSERT, UPDATE, DELETE ON school_roles TO wf_app;
GRANT SELECT, INSERT, UPDATE ON school_roles_settings TO wf_app;
