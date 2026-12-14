-- Facilities toolkit: tools for the deal itself (steps 6 to 8).
--
-- 1. Letters of intent: every version a team saves, with where the letter stands
--    (Draft > Sent to Wildflower > Sent to landlord > Landlord countered > Agreed > Signed).
-- 2. Documents: a landlord's letter or counter, a draft lease, the signed lease. The words are kept (not the
--    file), with what the review found.
-- 3. Questions a team asked about their letter or lease, the answer they got, and whether they flagged it.
-- 4. Guidance: how Wildflower reviews a letter or lease, written by facilities support, and the closing
--    sentence under every answer. Only the server and Wildflower staff read or change it.
--
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.
-- Adds tables only. Who may see and change a row follows the project it belongs to (wf_facilities_role).

CREATE TABLE IF NOT EXISTS facilities_lois (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid        NOT NULL REFERENCES facilities_projects(id) ON DELETE CASCADE,
  n              integer     NOT NULL CHECK (n >= 1),
  status         text        NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Sent to Wildflower', 'Sent to landlord', 'Landlord countered', 'Agreed', 'Signed')),
  body           text        NOT NULL CHECK (length(body) BETWEEN 1 AND 100000),
  note           text        NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  google_doc_url text        CHECK (google_doc_url IS NULL OR google_doc_url ~ '^https://docs\.google\.com/'),
  created_by     uuid        NOT NULL REFERENCES public.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, n)
);

CREATE TABLE IF NOT EXISTS facilities_documents (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid        NOT NULL REFERENCES facilities_projects(id) ON DELETE CASCADE,
  kind          text        NOT NULL CHECK (kind IN ('landlord_loi', 'draft_lease', 'signed_lease')),
  filename      text        NOT NULL CHECK (length(filename) BETWEEN 1 AND 300),
  body          text        NOT NULL CHECK (length(body) BETWEEN 1 AND 600000),
  review_status text        NOT NULL DEFAULT 'none' CHECK (review_status IN ('none', 'running', 'done', 'failed')),
  review        jsonb       CHECK (review IS NULL OR (jsonb_typeof(review) = 'object' AND pg_column_size(review) < 400000)),
  review_error  text        CHECK (review_error IS NULL OR length(review_error) <= 500),
  review_started_at timestamptz,
  reviewed_at   timestamptz,
  uploaded_by   uuid        NOT NULL REFERENCES public.users(id),
  uploaded_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS facilities_documents_project ON facilities_documents(project_id, uploaded_at DESC);

CREATE TABLE IF NOT EXISTS facilities_questions (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid        NOT NULL REFERENCES facilities_projects(id) ON DELETE CASCADE,
  step        text        NOT NULL CHECK (step IN ('loi', 'lease')),
  question    text        NOT NULL CHECK (length(btrim(question)) BETWEEN 1 AND 2000),
  answer      text        NOT NULL CHECK (length(answer) <= 20000),
  quotes      jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(quotes) = 'array'),
  escalated   boolean     NOT NULL DEFAULT false,
  reasons     jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(reasons) = 'array'),
  flagged     boolean     NOT NULL DEFAULT false,
  flag_note   text        NOT NULL DEFAULT '' CHECK (length(flag_note) <= 1000),
  flagged_by  uuid        REFERENCES public.users(id),
  asked_by    uuid        NOT NULL REFERENCES public.users(id),
  asked_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS facilities_questions_project ON facilities_questions(project_id, asked_at DESC);

CREATE TABLE IF NOT EXISTS facilities_guidance (
  key           text        PRIMARY KEY CHECK (key = 'main'),
  playbook      text        NOT NULL DEFAULT '' CHECK (length(playbook) <= 200000),
  disclaimer    text        NOT NULL DEFAULT '' CHECK (length(disclaimer) <= 1000),
  source_doc    text        NOT NULL DEFAULT '' CHECK (length(source_doc) <= 300),
  updated_by    uuid        REFERENCES public.users(id),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
INSERT INTO facilities_guidance (key) VALUES ('main') ON CONFLICT (key) DO NOTHING;

-- Who saved, uploaded or asked: a person's email, only for someone who can see that project.
CREATE OR REPLACE FUNCTION wf_facilities_person(p uuid, u uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT lower(x.email) FROM users x WHERE x.id = u AND wf_facilities_role(p) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION wf_facilities_person(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_facilities_person(uuid, uuid) TO wf_app;

ALTER TABLE facilities_lois      ENABLE ROW LEVEL SECURITY;
ALTER TABLE facilities_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE facilities_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE facilities_guidance  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fl_select ON facilities_lois;
DROP POLICY IF EXISTS fl_insert ON facilities_lois;
DROP POLICY IF EXISTS fl_update ON facilities_lois;
CREATE POLICY fl_select ON facilities_lois FOR SELECT TO wf_app USING (wf_facilities_role(project_id) IS NOT NULL);
CREATE POLICY fl_insert ON facilities_lois FOR INSERT TO wf_app WITH CHECK (created_by = wf_me() AND wf_facilities_role(project_id) IN ('owner', 'editor'));
CREATE POLICY fl_update ON facilities_lois FOR UPDATE TO wf_app USING (wf_facilities_role(project_id) IN ('owner', 'editor')) WITH CHECK (wf_facilities_role(project_id) IN ('owner', 'editor'));

DROP POLICY IF EXISTS fd_select ON facilities_documents;
DROP POLICY IF EXISTS fd_insert ON facilities_documents;
DROP POLICY IF EXISTS fd_update ON facilities_documents;
DROP POLICY IF EXISTS fd_delete ON facilities_documents;
CREATE POLICY fd_select ON facilities_documents FOR SELECT TO wf_app USING (wf_facilities_role(project_id) IS NOT NULL);
CREATE POLICY fd_insert ON facilities_documents FOR INSERT TO wf_app WITH CHECK (uploaded_by = wf_me() AND wf_facilities_role(project_id) IN ('owner', 'editor'));
CREATE POLICY fd_update ON facilities_documents FOR UPDATE TO wf_app USING (wf_facilities_role(project_id) IN ('owner', 'editor')) WITH CHECK (wf_facilities_role(project_id) IN ('owner', 'editor'));
CREATE POLICY fd_delete ON facilities_documents FOR DELETE TO wf_app USING (wf_facilities_role(project_id) IN ('owner', 'editor'));

-- Anyone who can see the project can ask and can flag an answer; nobody changes the question or the answer.
DROP POLICY IF EXISTS fq_select ON facilities_questions;
DROP POLICY IF EXISTS fq_insert ON facilities_questions;
DROP POLICY IF EXISTS fq_update ON facilities_questions;
CREATE POLICY fq_select ON facilities_questions FOR SELECT TO wf_app USING (wf_facilities_role(project_id) IS NOT NULL);
CREATE POLICY fq_insert ON facilities_questions FOR INSERT TO wf_app WITH CHECK (asked_by = wf_me() AND wf_facilities_role(project_id) IS NOT NULL);
CREATE POLICY fq_update ON facilities_questions FOR UPDATE TO wf_app USING (wf_facilities_role(project_id) IS NOT NULL) WITH CHECK (wf_facilities_role(project_id) IS NOT NULL);

DROP POLICY IF EXISTS fg_select ON facilities_guidance;
DROP POLICY IF EXISTS fg_update ON facilities_guidance;
CREATE POLICY fg_select ON facilities_guidance FOR SELECT TO wf_app USING (wf_is_staff());
CREATE POLICY fg_update ON facilities_guidance FOR UPDATE TO wf_app USING (wf_is_staff()) WITH CHECK (wf_is_staff());

REVOKE ALL ON facilities_lois, facilities_documents, facilities_questions, facilities_guidance FROM wf_app;
GRANT SELECT ON facilities_lois, facilities_documents, facilities_questions, facilities_guidance TO wf_app;
GRANT INSERT (project_id, n, status, body, note, created_by) ON facilities_lois TO wf_app;
GRANT UPDATE (status, google_doc_url, updated_at) ON facilities_lois TO wf_app;
GRANT INSERT (project_id, kind, filename, body, uploaded_by) ON facilities_documents TO wf_app;
GRANT UPDATE (review_status, review, review_error, review_started_at, reviewed_at) ON facilities_documents TO wf_app;
GRANT DELETE ON facilities_documents TO wf_app;
GRANT INSERT (project_id, step, question, answer, quotes, escalated, reasons, asked_by) ON facilities_questions TO wf_app;
GRANT UPDATE (flagged, flag_note, flagged_by) ON facilities_questions TO wf_app;
GRANT UPDATE (playbook, disclaimer, source_doc, updated_by, updated_at) ON facilities_guidance TO wf_app;

-- The advice (document reviews and the question box) ships switched off: Admin > Beta access turns it on.
INSERT INTO feature_flags (key, name, description) VALUES
  ('facilities_ai', 'Facilities AI', 'In the facilities toolkit: reviews of an uploaded letter of intent or lease, and the question box on steps 6 and 7.')
ON CONFLICT (key) DO NOTHING;
