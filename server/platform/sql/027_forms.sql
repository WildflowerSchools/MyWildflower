-- In-app forms (Dec 14 2026): the Startup Journey's surveys and request forms (the Visioning and Planning
-- surveys, the Network Membership Agreement request, the Transparent Classroom set-up request and the website request)
-- are answered inside MyWildflower instead of Typeform and Google Forms. Each answer is kept here; a request form also
-- opens a Support@ request for the team. Safe to re-run.
--
-- Who may do what: the school's own people see and fill their school's forms; the support team reads submitted ones.

CREATE TABLE IF NOT EXISTS form_responses (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key    text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name   text        CHECK (length(school_name) <= 300),
  form_key      text        NOT NULL CHECK (form_key ~ '^[a-z0-9_]{1,60}$'),
  status        text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  answers       jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) < 60000),
  created_by    uuid        NOT NULL,
  by_email      text        NOT NULL CHECK (length(by_email) <= 320),
  by_name       text        CHECK (length(by_name) <= 300),
  support_request_id uuid,
  submitted_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS form_responses_school ON form_responses(school_key, form_key, status);
CREATE INDEX IF NOT EXISTS form_responses_submitted ON form_responses(submitted_at DESC) WHERE status = 'submitted';
-- One draft per person per form per school.
CREATE UNIQUE INDEX IF NOT EXISTS form_responses_one_draft ON form_responses(school_key, form_key, created_by) WHERE status = 'draft';

ALTER TABLE form_responses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fr_school ON form_responses;
DROP POLICY IF EXISTS fr_team_read ON form_responses;
CREATE POLICY fr_school ON form_responses FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY fr_team_read ON form_responses FOR SELECT TO wf_app USING (status = 'submitted' AND wf_is_support_team());
GRANT SELECT, INSERT, UPDATE, DELETE ON form_responses TO wf_app;
