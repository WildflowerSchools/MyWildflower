-- App feedback: notes people send from the "App feedback" button in MyWildflower and in facilities,
-- with an optional screenshot, and the review queue MyWildflower administrators work through.
-- Runs after 001_platform.sql in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what is decided here, not in route code:
--   anyone signed in can send a note, as themselves;
--   a person sees the notes they sent; MyWildflower administrators see every note;
--   only administrators change a note, and then only its status and admin notes.

CREATE TABLE IF NOT EXISTS app_feedback (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  source              text        NOT NULL CHECK (source IN ('mywildflower', 'facilities')),
  created_by          uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reporter_email      text        NOT NULL,
  reporter_name       text,
  category            text        NOT NULL CHECK (category IN ('bug', 'question', 'suggestion', 'other')),
  status              text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'dismissed')),
  message             text        NOT NULL CHECK (length(btrim(message)) > 0 AND length(message) <= 10000),
  page_url            text        CHECK (length(page_url) <= 2000),
  page_path           text        CHECK (length(page_path) <= 2000),
  page_title          text        CHECK (length(page_title) <= 500),
  screenshot_data_url text        CHECK (screenshot_data_url IS NULL OR (screenshot_data_url LIKE 'data:image/jpeg;base64,%' AND length(screenshot_data_url) <= 1000000)),
  context             jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (length(context::text) <= 20000),
  admin_notes         text        CHECK (length(admin_notes) <= 10000),
  resolved_by         uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  resolved_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_feedback_queue ON app_feedback(status, created_at DESC);
CREATE INDEX IF NOT EXISTS app_feedback_reporter ON app_feedback(created_by, created_at DESC);

-- A MyWildflower administrator: the person's MyWildflower sign-in (provider 'email', whose subject is the
-- MyWildflower user id) belongs to a current MyWildflower user with is_admin. plpgsql so this file still
-- runs in a database that has no mywildflower schema (the function then answers false).
CREATE OR REPLACE FUNCTION wf_is_feedback_admin() RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF wf_me() IS NULL OR to_regclass('mywildflower.users') IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM platform_identities i JOIN mywildflower.users u ON u.id::text = i.subject
    WHERE i.user_id = wf_me() AND i.provider = 'email' AND u.is_admin AND u.deleted_at IS NULL);
END $$;
REVOKE ALL ON FUNCTION wf_is_feedback_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_is_feedback_admin() TO wf_app;

-- Who resolved a note, and when, is recorded by the database, not sent by the app.
CREATE OR REPLACE FUNCTION wf_feedback_before_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('resolved', 'dismissed') AND OLD.status NOT IN ('resolved', 'dismissed') THEN
    NEW.resolved_by := wf_me(); NEW.resolved_at := now();
  ELSIF NEW.status NOT IN ('resolved', 'dismissed') THEN
    NEW.resolved_by := NULL; NEW.resolved_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS app_feedback_touch ON app_feedback;
CREATE TRIGGER app_feedback_touch BEFORE UPDATE ON app_feedback FOR EACH ROW EXECUTE FUNCTION wf_feedback_before_update();

ALTER TABLE app_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS af_insert ON app_feedback;
DROP POLICY IF EXISTS af_select ON app_feedback;
DROP POLICY IF EXISTS af_update ON app_feedback;
CREATE POLICY af_insert ON app_feedback FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND status = 'open' AND admin_notes IS NULL AND lower(reporter_email) IN (SELECT wf_my_emails()));
CREATE POLICY af_select ON app_feedback FOR SELECT TO wf_app USING (created_by = wf_me() OR wf_is_feedback_admin());
CREATE POLICY af_update ON app_feedback FOR UPDATE TO wf_app USING (wf_is_feedback_admin()) WITH CHECK (wf_is_feedback_admin());

REVOKE ALL ON app_feedback FROM wf_app;
GRANT SELECT ON app_feedback TO wf_app;
GRANT INSERT (source, created_by, reporter_email, reporter_name, category, message, page_url, page_path, page_title, screenshot_data_url, context) ON app_feedback TO wf_app;
GRANT UPDATE (status, admin_notes) ON app_feedback TO wf_app;
