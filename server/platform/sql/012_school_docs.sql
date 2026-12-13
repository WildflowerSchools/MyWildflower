-- School documents: a school's own Google Docs, Sheets and Slides, made from Wildflower's templates (or
-- linked from Google Drive) and opened inside MyWildflower. The files live in Google Drive, shared with
-- the school's team; these tables only remember which file belongs to which school.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what:
--   everyone signed in reads the template list; MyWildflower administrators change it;
--   a person at a school (a current relationship to it) sees, adds and removes that school's documents;
--   the support team sees every school's documents and can add one for a school.

CREATE TABLE IF NOT EXISTS school_doc_templates (
  key            text        PRIMARY KEY CHECK (key ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  title          text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  about          text        NOT NULL DEFAULT '' CHECK (length(about) <= 1000),
  google_file_id text        NOT NULL CHECK (google_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  kind           text        NOT NULL DEFAULT 'document' CHECK (kind IN ('document', 'spreadsheets', 'presentation')),
  stages         text[]      NOT NULL DEFAULT '{}' CHECK (stages <@ ARRAY['visioning', 'planning', 'startup', 'open']::text[]),
  position       integer     NOT NULL DEFAULT 100,
  active         boolean     NOT NULL DEFAULT true,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS school_documents (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key     text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name    text        CHECK (length(school_name) <= 300),
  template_key   text        REFERENCES school_doc_templates(key) ON DELETE SET NULL,
  title          text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  google_file_id text        NOT NULL CHECK (google_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  kind           text        NOT NULL DEFAULT 'document' CHECK (kind IN ('document', 'spreadsheets', 'presentation', 'file')),
  made_by_app    boolean     NOT NULL DEFAULT false,
  created_by     uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_key, google_file_id)
);
CREATE INDEX IF NOT EXISTS school_documents_school ON school_documents(school_key, created_at DESC);

-- Drive folders the app made: one per school, under one top folder ('_root'). Server only.
CREATE TABLE IF NOT EXISTS school_doc_folders (
  school_key text        PRIMARY KEY,
  folder_id  text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The email addresses of a school's current people, for sharing its documents. Only for someone at
-- that school or on the support team.
CREATE OR REPLACE FUNCTION wf_school_team_emails(k text) RETURNS SETOF text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF NOT (wf_is_support_team() OR k IN (SELECT wf_my_school_keys())) THEN RETURN; END IF;
  IF to_regclass('mywildflower.school_relationships') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE
    'SELECT DISTINCT lower(u.email)::text
       FROM mywildflower.schools s
       JOIN mywildflower.school_relationships sr ON sr.school_id = s.id AND sr.deleted_at IS NULL
            AND (sr.end_date IS NULL OR sr.end_date >= current_date)
       JOIN mywildflower.users u ON u.person_id = sr.person_id AND u.deleted_at IS NULL AND u.email LIKE ''%@%''
      WHERE s.external_identifier::text = $1 AND s.deleted_at IS NULL'
    USING k;
END $$;
REVOKE ALL ON FUNCTION wf_school_team_emails(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_school_team_emails(text) TO wf_app;

ALTER TABLE school_doc_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sdt_select ON school_doc_templates;
DROP POLICY IF EXISTS sdt_write ON school_doc_templates;
CREATE POLICY sdt_select ON school_doc_templates FOR SELECT TO wf_app USING (wf_me() IS NOT NULL);
CREATE POLICY sdt_write ON school_doc_templates FOR ALL TO wf_app USING (wf_is_feedback_admin()) WITH CHECK (wf_is_feedback_admin());

ALTER TABLE school_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sd_select ON school_documents;
DROP POLICY IF EXISTS sd_insert ON school_documents;
DROP POLICY IF EXISTS sd_delete ON school_documents;
CREATE POLICY sd_select ON school_documents FOR SELECT TO wf_app
  USING (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY sd_insert ON school_documents FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys())));
CREATE POLICY sd_delete ON school_documents FOR DELETE TO wf_app
  USING (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys()));

ALTER TABLE school_doc_folders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON school_doc_templates, school_documents, school_doc_folders FROM wf_app;
GRANT SELECT ON school_doc_templates TO wf_app;
GRANT INSERT, UPDATE, DELETE ON school_doc_templates TO wf_app;
GRANT SELECT, DELETE ON school_documents TO wf_app;
GRANT INSERT (school_key, school_name, template_key, title, google_file_id, kind, made_by_app, created_by) ON school_documents TO wf_app;
