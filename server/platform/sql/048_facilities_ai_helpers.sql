-- Facilities toolkit AI helpers (Dec 2026): a first read of a space's zoning (Search and screen) and local funding
-- sources (Renovations). Each reads the web, so it runs after the request returns, like a document review, and its
-- result is kept here so the whole team sees it. Every result is marked made by AI on the page; nothing here changes
-- the toolkit's numbers until a team member chooses to use it.
--
-- Anyone who can see the project can read its helpers. Only the server writes them (it checks that the person may
-- edit the project before it starts one).
--
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run. Adds only.

CREATE TABLE IF NOT EXISTS facilities_ai_helpers (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid        NOT NULL REFERENCES facilities_projects(id) ON DELETE CASCADE,
  kind         text        NOT NULL CHECK (kind IN ('zoning_read', 'local_funding')),
  -- What it is about: for a zoning read, the space's address; for funding, the city and state.
  subject      text        NOT NULL CHECK (length(subject) BETWEEN 1 AND 300),
  space_index  integer     CHECK (space_index IS NULL OR space_index BETWEEN 0 AND 20),
  status       text        NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  result       jsonb       CHECK (result IS NULL OR (jsonb_typeof(result) = 'object' AND pg_column_size(result) < 200000)),
  error        text        CHECK (error IS NULL OR length(error) <= 500),
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  requested_by uuid        REFERENCES public.users(id)
);
CREATE INDEX IF NOT EXISTS facilities_ai_helpers_project ON facilities_ai_helpers(project_id, kind, started_at DESC);

ALTER TABLE facilities_ai_helpers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fah_select ON facilities_ai_helpers;
CREATE POLICY fah_select ON facilities_ai_helpers FOR SELECT TO wf_app USING (wf_facilities_role(project_id) IS NOT NULL);
REVOKE ALL ON facilities_ai_helpers FROM wf_app;
GRANT SELECT ON facilities_ai_helpers TO wf_app;
