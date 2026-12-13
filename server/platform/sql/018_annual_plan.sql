-- Budgets: a school's budget as a set of versions. A version holds the enrollment plan, tuition and aid,
-- staffing, facilities and other lines for one fiscal year; drafts are the school's scenarios. A version (or
-- just its tuition schedule) is sent to the board as a resolution and is locked once the board approves it.
-- Also the Budget Planning Exercises answers, one set per school, which start the first draft.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what: a person at the school (a current relationship to it) and the support team see and
-- change the school's exercises and drafts. Status changes (sent, approved, replaced) go through the
-- server's own rules; nobody edits a version once it has been sent to the board (an adopted tuition
-- schedule stays as adopted while the rest of that draft is still worked on).

CREATE TABLE IF NOT EXISTS plan_exercises (
  school_key  text        PRIMARY KEY CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name text        CHECK (length(school_name) <= 300),
  answers     jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) < 200000),
  updated_by  uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plan_versions (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key      text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name     text        CHECK (length(school_name) <= 300),
  fiscal_year     integer     NOT NULL CHECK (fiscal_year BETWEEN 2000 AND 2100),
  name            text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  notes           text        NOT NULL DEFAULT '' CHECK (length(notes) <= 5000),
  inputs          jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(inputs) = 'object' AND pg_column_size(inputs) < 200000),
  -- draft (a scenario), proposed (sent to the board), approved, not_approved, replaced (a later revision was approved)
  status          text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'proposed', 'approved', 'not_approved', 'replaced')),
  -- what the board is asked to approve: the whole budget, or only its tuition schedule
  scope           text        NOT NULL DEFAULT 'budget' CHECK (scope IN ('budget', 'tuition')),
  tuition_status  text        NOT NULL DEFAULT 'draft' CHECK (tuition_status IN ('draft', 'proposed', 'approved', 'not_approved', 'replaced')),
  copied_from     uuid        REFERENCES plan_versions(id) ON DELETE SET NULL,
  revises         uuid        REFERENCES plan_versions(id) ON DELETE SET NULL,
  board_id        uuid,
  resolution_id   uuid,
  tuition_resolution_id uuid,
  approved_on     date,
  tuition_approved_on date,
  approval_note   text        CHECK (length(approval_note) <= 1000),
  created_by      uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_versions_school ON plan_versions(school_key, fiscal_year DESC, created_at DESC);

CREATE OR REPLACE FUNCTION wf_plan_school_ok(k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT wf_is_support_team() OR k IN (SELECT wf_my_school_keys())
$$;
REVOKE ALL ON FUNCTION wf_plan_school_ok(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_plan_school_ok(text) TO wf_app;

ALTER TABLE plan_exercises ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pe_all ON plan_exercises;
CREATE POLICY pe_all ON plan_exercises FOR ALL TO wf_app USING (wf_plan_school_ok(school_key)) WITH CHECK (wf_plan_school_ok(school_key));

ALTER TABLE plan_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pv_select ON plan_versions;
DROP POLICY IF EXISTS pv_insert ON plan_versions;
DROP POLICY IF EXISTS pv_update ON plan_versions;
DROP POLICY IF EXISTS pv_delete ON plan_versions;
CREATE POLICY pv_select ON plan_versions FOR SELECT TO wf_app USING (wf_plan_school_ok(school_key));
CREATE POLICY pv_insert ON plan_versions FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND status = 'draft' AND tuition_status = 'draft' AND wf_plan_school_ok(school_key));
-- People edit drafts only; sending and approval are written by the server. A draft whose tuition schedule
-- the board already adopted on its own stays editable (the server keeps that schedule as adopted).
CREATE POLICY pv_update ON plan_versions FOR UPDATE TO wf_app
  USING (status = 'draft' AND tuition_status IN ('draft', 'approved') AND wf_plan_school_ok(school_key))
  WITH CHECK (status = 'draft' AND tuition_status IN ('draft', 'approved') AND wf_plan_school_ok(school_key));
CREATE POLICY pv_delete ON plan_versions FOR DELETE TO wf_app
  USING (status = 'draft' AND tuition_status = 'draft' AND wf_plan_school_ok(school_key));

REVOKE ALL ON plan_exercises, plan_versions FROM wf_app;
GRANT SELECT, INSERT, UPDATE ON plan_exercises TO wf_app;
GRANT SELECT, DELETE ON plan_versions TO wf_app;
GRANT INSERT (school_key, school_name, fiscal_year, name, notes, inputs, copied_from, revises, created_by) ON plan_versions TO wf_app;
GRANT UPDATE (name, notes, inputs, fiscal_year, updated_at) ON plan_versions TO wf_app;
