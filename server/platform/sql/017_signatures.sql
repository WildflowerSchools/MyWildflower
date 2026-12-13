-- Signatures: agreements sent for e-signature through SignWell (the membership agreement first), from
-- SignWell templates. SignWell holds the document and emails the signers; these tables remember which
-- request belongs to which school, where it stands, and where the signed copy was filed.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what:
--   everyone signed in reads the template list; MyWildflower administrators change it;
--   the support team sends any template to any school; a person at a school sends the templates marked
--   for schools to send, for their own school;
--   a person at a school sees that school's requests; the support team sees every school's.
--   Status changes (from SignWell) are written by the server only.

CREATE TABLE IF NOT EXISTS signing_templates (
  key                 text        PRIMARY KEY CHECK (key ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  title               text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  about               text        NOT NULL DEFAULT '' CHECK (length(about) <= 1000),
  signwell_template_id text       NOT NULL CHECK (signwell_template_id ~ '^[A-Za-z0-9_-]{6,100}$'),
  placeholders        text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(placeholders) <= 10),
  school_name_field   text        CHECK (school_name_field ~ '^[A-Za-z0-9_.-]{1,100}$'),
  sent_by             text        NOT NULL DEFAULT 'wildflower' CHECK (sent_by IN ('wildflower', 'school')),
  position            integer     NOT NULL DEFAULT 100,
  active              boolean     NOT NULL DEFAULT true,
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS signature_requests (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key           text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name          text        CHECK (length(school_name) <= 300),
  template_key         text        REFERENCES signing_templates(key) ON DELETE SET NULL,
  title                text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  signwell_document_id text        UNIQUE CHECK (signwell_document_id ~ '^[A-Za-z0-9_-]{6,100}$'),
  test_mode            boolean     NOT NULL DEFAULT true,
  status               text        NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'viewed', 'signed', 'completed', 'declined', 'canceled', 'expired', 'failed')),
  recipients           jsonb       NOT NULL DEFAULT '[]'::jsonb,
  signed_file_id       text        CHECK (signed_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  requested_by         uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  completed_at         timestamptz
);
CREATE INDEX IF NOT EXISTS signature_requests_school ON signature_requests(school_key, created_at DESC);

ALTER TABLE signing_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS st_select ON signing_templates;
DROP POLICY IF EXISTS st_write ON signing_templates;
CREATE POLICY st_select ON signing_templates FOR SELECT TO wf_app USING (wf_me() IS NOT NULL);
CREATE POLICY st_write ON signing_templates FOR ALL TO wf_app USING (wf_is_feedback_admin()) WITH CHECK (wf_is_feedback_admin());

ALTER TABLE signature_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sr_select ON signature_requests;
DROP POLICY IF EXISTS sr_insert ON signature_requests;
CREATE POLICY sr_select ON signature_requests FOR SELECT TO wf_app
  USING (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY sr_insert ON signature_requests FOR INSERT TO wf_app
  WITH CHECK (requested_by = wf_me() AND (
    wf_is_support_team()
    OR (school_key IN (SELECT wf_my_school_keys())
        AND template_key IN (SELECT key FROM signing_templates WHERE sent_by = 'school' AND active))));

REVOKE ALL ON signing_templates, signature_requests FROM wf_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON signing_templates TO wf_app;
GRANT SELECT ON signature_requests TO wf_app;
GRANT INSERT (school_key, school_name, template_key, title, test_mode, recipients, requested_by) ON signature_requests TO wf_app;
