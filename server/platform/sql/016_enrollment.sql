-- Enrollment for schools that don't run admissions in Transparent Classroom. It follows the TC workflow Wildflower
-- built with teacher leaders: a family inquires, visits, applies (the Wildflower Sensible Default application), is
-- accepted or waitlisted, returns the enrollment forms, and is enrolled.
--
-- Children's and families' details are private to the school: only the school's own people (wf_my_school_keys) can
-- read or change them. Wildflower staff do not see them here. Families apply through a public page; the server
-- writes those applications itself (asSystem) after checking them.

CREATE TABLE IF NOT EXISTS enrollment_settings (
  school_key   text        PRIMARY KEY CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name  text        CHECK (length(school_name) <= 300),
  slug         text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,60}$'),
  accepting    boolean     NOT NULL DEFAULT false,
  sessions     text[]      NOT NULL DEFAULT '{}',
  programs     text[]      NOT NULL DEFAULT '{}',
  intro        text        CHECK (length(intro) <= 4000),
  notify_email text        CHECK (notify_email IS NULL OR (length(notify_email) <= 320 AND notify_email LIKE '%@%')),
  ask_equity   boolean     NOT NULL DEFAULT true,
  charter      boolean     NOT NULL DEFAULT false,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enrollment_children (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key       text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  stage            text        NOT NULL DEFAULT 'inquiry'
                   CHECK (stage IN ('inquiry', 'visit', 'applied', 'accepted', 'waitlist', 'enrolled', 'declined', 'withdrawn')),
  child_name       text        NOT NULL CHECK (length(btrim(child_name)) BETWEEN 1 AND 200),
  child_pronouns   text        CHECK (length(child_pronouns) <= 60),
  child_gender     text        CHECK (length(child_gender) <= 60),
  birthday         date,
  session          text        CHECK (length(session) <= 100),
  program          text        CHECK (length(program) <= 200),
  guardian1        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  guardian2        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  home_language    text        CHECK (length(home_language) <= 100),
  race_ethnicity   text[]      NOT NULL DEFAULT '{}',
  heard_from       text        CHECK (length(heard_from) <= 300),
  visit_on         date,
  start_on         date,
  notes            text        CHECK (length(notes) <= 20000),
  came_from        text        NOT NULL DEFAULT 'school' CHECK (came_from IN ('school', 'application')),
  stage_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS enrollment_children_school ON enrollment_children(school_key, stage, stage_changed_at DESC);

-- The forms an accepted family returns. Which ones a school needs depends on its licensing or charter rules.
CREATE TABLE IF NOT EXISTS enrollment_forms (
  child_id   uuid        NOT NULL REFERENCES enrollment_children(id) ON DELETE CASCADE,
  form_key   text        NOT NULL CHECK (form_key IN ('enrollment_agreement', 'before_after_care', 'media_release',
                            'emergency_contacts', 'authorized_pickups', 'health_immunizations', 'tuition_setup')),
  status     text        NOT NULL DEFAULT 'not_sent' CHECK (status IN ('not_sent', 'sent', 'received', 'not_needed')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (child_id, form_key)
);

CREATE TABLE IF NOT EXISTS enrollment_events (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id   uuid        NOT NULL REFERENCES enrollment_children(id) ON DELETE CASCADE,
  at         timestamptz NOT NULL DEFAULT now(),
  by_email   text,
  kind       text        NOT NULL CHECK (kind IN ('created', 'stage', 'note', 'form', 'edit')),
  detail     text        CHECK (length(detail) <= 4000)
);
CREATE INDEX IF NOT EXISTS enrollment_events_child ON enrollment_events(child_id, at);

CREATE OR REPLACE FUNCTION wf_enrollment_child_school(c uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT school_key FROM enrollment_children WHERE id = c
$$;

ALTER TABLE enrollment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollment_children ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollment_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollment_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS es_school ON enrollment_settings;
DROP POLICY IF EXISTS ec_school ON enrollment_children;
DROP POLICY IF EXISTS ef_school ON enrollment_forms;
DROP POLICY IF EXISTS ee_school ON enrollment_events;
CREATE POLICY es_school ON enrollment_settings FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY ec_school ON enrollment_children FOR ALL TO wf_app
  USING (school_key IN (SELECT wf_my_school_keys())) WITH CHECK (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY ef_school ON enrollment_forms FOR ALL TO wf_app
  USING (wf_enrollment_child_school(child_id) IN (SELECT wf_my_school_keys()))
  WITH CHECK (wf_enrollment_child_school(child_id) IN (SELECT wf_my_school_keys()));
CREATE POLICY ee_school ON enrollment_events FOR ALL TO wf_app
  USING (wf_enrollment_child_school(child_id) IN (SELECT wf_my_school_keys()))
  WITH CHECK (wf_enrollment_child_school(child_id) IN (SELECT wf_my_school_keys()));
REVOKE ALL ON enrollment_settings, enrollment_children, enrollment_forms, enrollment_events FROM wf_app;
GRANT SELECT, INSERT, UPDATE ON enrollment_settings, enrollment_children, enrollment_forms TO wf_app;
GRANT SELECT, INSERT ON enrollment_events TO wf_app;
REVOKE ALL ON FUNCTION wf_enrollment_child_school(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_enrollment_child_school(uuid) TO wf_app;
