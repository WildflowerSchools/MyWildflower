-- Startup Journey worksheets and album prefill.
--
-- 1. Worksheets: the fixed-structure Startup Journey templates (the school name proposal, the timeline reflection)
--    as screens with their own data, instead of Google Docs each team copies. The questions live in code
--    (server/platform/worksheets/model.ts); a row keeps one school's answers to one worksheet.
-- 2. Album prefill: a document template can say how MyWildflower fills a new copy from the school's facts
--    (the Visioning and Planning Albums start from what the school has already worked out).
--
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what (as school documents): a person at a school sees, starts, changes and removes that school's
-- worksheets; the support team sees and changes every school's.

CREATE TABLE IF NOT EXISTS school_worksheets (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key  text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name text        CHECK (length(school_name) <= 300),
  kind        text        NOT NULL CHECK (kind ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  title       text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  answers     jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) <= 200000),
  status      text        NOT NULL DEFAULT 'working' CHECK (status IN ('working', 'done')),
  sent_request_id uuid,
  created_by  uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  updated_by  uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS school_worksheets_school ON school_worksheets(school_key, kind, created_at DESC);

ALTER TABLE school_worksheets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sw_select ON school_worksheets;
DROP POLICY IF EXISTS sw_insert ON school_worksheets;
DROP POLICY IF EXISTS sw_update ON school_worksheets;
DROP POLICY IF EXISTS sw_delete ON school_worksheets;
CREATE POLICY sw_select ON school_worksheets FOR SELECT TO wf_app
  USING (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY sw_insert ON school_worksheets FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys())));
CREATE POLICY sw_update ON school_worksheets FOR UPDATE TO wf_app
  USING (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys()))
  WITH CHECK (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY sw_delete ON school_worksheets FOR DELETE TO wf_app
  USING (wf_is_support_team() OR school_key IN (SELECT wf_my_school_keys()));

REVOKE ALL ON school_worksheets FROM wf_app;
GRANT SELECT, DELETE ON school_worksheets TO wf_app;
GRANT INSERT (school_key, school_name, kind, title, answers, created_by, updated_by) ON school_worksheets TO wf_app;
GRANT UPDATE (title, answers, status, sent_request_id, updated_by, updated_at) ON school_worksheets TO wf_app;

-- How a new copy of a template is filled from the school's facts (null: copied as it is).
ALTER TABLE school_doc_templates ADD COLUMN IF NOT EXISTS prefill text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'school_doc_templates_prefill_check') THEN
    ALTER TABLE school_doc_templates ADD CONSTRAINT school_doc_templates_prefill_check
      CHECK (prefill IS NULL OR prefill IN ('visioning-album', 'planning-album'));
  END IF;
END $$;

-- The two albums, so School documents has them from the start. Seeded once only (every SQL file runs again whenever
-- any of them changes), so an album an administrator later changes, switches off or deletes at Admin > Document
-- templates stays that way. A template already saved under these keys is kept; only its prefill is set when it has none.
CREATE TABLE IF NOT EXISTS platform_meta (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM platform_meta WHERE key = 'seeded_album_templates') THEN
    INSERT INTO school_doc_templates (key, title, about, google_file_id, kind, stages, position, prefill) VALUES
      ('visioning-album', 'Visioning Album',
       'Your team''s story, your school vision and your Visioning Advice Process. Starts with your school''s facts filled in from your School profile.',
       '1LjxBvpcPT6-om9EpW4RKk5oA4EjVaVZKq2dy6i3Rgvs', 'document', ARRAY['visioning'], 10, 'visioning-album'),
      ('planning-album', 'Planning Album',
       'Your operational plans (team, timeline, budget, fundraising, place, facility, marketing) and your Planning Advice Process. Starts with your school''s facts filled in from your School profile.',
       '1R7Zp3kiBBCul1mKiGVIsLirYoK1CFPwlRrTdnPx5VnM', 'document', ARRAY['planning'], 20, 'planning-album')
    ON CONFLICT (key) DO NOTHING;
    UPDATE school_doc_templates SET prefill = key WHERE key IN ('visioning-album', 'planning-album') AND prefill IS NULL AND kind = 'document';
    INSERT INTO platform_meta (key, value) VALUES ('seeded_album_templates', '1') ON CONFLICT (key) DO NOTHING;
  END IF;
END $$;
