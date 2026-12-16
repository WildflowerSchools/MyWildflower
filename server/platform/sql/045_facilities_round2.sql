-- Facilities toolkit, second round (Dec 2026):
--
-- 1. Licensing guides by city: a team enters a city and state, and the toolkit builds a guide from the state's
--    licensing rules (Field Guide) and official city and state sources. Each city's guide is kept and reused, and
--    reads "draft, not yet reviewed" until Wildflower staff review it. Facts about public rules are not private:
--    every signed-in person may read a guide. Only the server writes a guide; staff mark it reviewed.
-- 2. Questions: facilities support can see every flagged answer (a team flags one to send it to them), mark it
--    handled with a note, and see where schools get stuck (counts only, from every project).
-- 3. Playbook lessons: after a review or a flagged answer, the model suggests a lesson for the playbook. Nothing
--    reaches the playbook until facilities support approves it (and may reword it first).
-- 4. Past deal terms: with a school owner's permission, the terms the school got (no names, no address) are kept,
--    so other schools can see what Wildflower schools got. Only counts and ranges over at least three schools are
--    ever shown. Only the server reads or writes this table.
--
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run. Adds only.

CREATE TABLE IF NOT EXISTS facilities_city_guides (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  place_key      text        NOT NULL UNIQUE CHECK (place_key ~ '^[a-z0-9 .''-]{1,100}\|[A-Z]{2}$'),
  city           text        NOT NULL CHECK (length(btrim(city)) BETWEEN 1 AND 100),
  state          text        NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  build_status   text        NOT NULL DEFAULT 'running' CHECK (build_status IN ('running', 'done', 'failed')),
  build_error    text        CHECK (build_error IS NULL OR length(build_error) <= 500),
  build_started_at timestamptz NOT NULL DEFAULT now(),
  guide          jsonb       CHECK (guide IS NULL OR (jsonb_typeof(guide) = 'object' AND pg_column_size(guide) < 400000)),
  model          text        NOT NULL DEFAULT '' CHECK (length(model) <= 100),
  state_rules_as_of text     NOT NULL DEFAULT '' CHECK (length(state_rules_as_of) <= 100),
  review_status  text        NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'reviewed')),
  review_note    text        NOT NULL DEFAULT '' CHECK (length(review_note) <= 2000),
  reviewed_by    uuid        REFERENCES public.users(id),
  reviewed_at    timestamptz,
  requested_by   uuid        REFERENCES public.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  built_at       timestamptz
);

ALTER TABLE facilities_city_guides ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fcg_select ON facilities_city_guides;
DROP POLICY IF EXISTS fcg_update ON facilities_city_guides;
CREATE POLICY fcg_select ON facilities_city_guides FOR SELECT TO wf_app USING (true);
CREATE POLICY fcg_update ON facilities_city_guides FOR UPDATE TO wf_app USING (wf_is_staff()) WITH CHECK (wf_is_staff());
REVOKE ALL ON facilities_city_guides FROM wf_app;
GRANT SELECT ON facilities_city_guides TO wf_app;
GRANT UPDATE (review_status, review_note, reviewed_by, reviewed_at) ON facilities_city_guides TO wf_app;

-- Flagged answers, as facilities support works through them.
ALTER TABLE facilities_questions ADD COLUMN IF NOT EXISTS flagged_at  timestamptz;
ALTER TABLE facilities_questions ADD COLUMN IF NOT EXISTS handled_at  timestamptz;
ALTER TABLE facilities_questions ADD COLUMN IF NOT EXISTS handled_by  uuid REFERENCES public.users(id);
ALTER TABLE facilities_questions ADD COLUMN IF NOT EXISTS staff_note  text NOT NULL DEFAULT '';
DO $$ BEGIN
  ALTER TABLE facilities_questions ADD CONSTRAINT facilities_questions_staff_note_len CHECK (length(staff_note) <= 2000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT UPDATE (flagged_at) ON facilities_questions TO wf_app;

CREATE TABLE IF NOT EXISTS facilities_lessons (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  source       text        NOT NULL CHECK (source IN ('landlord_loi', 'draft_lease', 'signed_lease', 'flagged_answer')),
  project_id   uuid        REFERENCES facilities_projects(id) ON DELETE SET NULL,
  lesson       text        NOT NULL CHECK (length(btrim(lesson)) BETWEEN 1 AND 2000),
  why          text        NOT NULL DEFAULT '' CHECK (length(why) <= 2000),
  status       text        NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested', 'approved', 'declined')),
  decided_by   uuid        REFERENCES public.users(id),
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS facilities_lessons_status ON facilities_lessons(status, created_at DESC);
ALTER TABLE facilities_lessons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fls_select ON facilities_lessons;
DROP POLICY IF EXISTS fls_update ON facilities_lessons;
CREATE POLICY fls_select ON facilities_lessons FOR SELECT TO wf_app USING (wf_is_staff());
CREATE POLICY fls_update ON facilities_lessons FOR UPDATE TO wf_app USING (wf_is_staff()) WITH CHECK (wf_is_staff());
REVOKE ALL ON facilities_lessons FROM wf_app;
GRANT SELECT ON facilities_lessons TO wf_app;
GRANT UPDATE (lesson, status, decided_by, decided_at) ON facilities_lessons TO wf_app;

CREATE TABLE IF NOT EXISTS facilities_deal_terms (
  project_id        uuid        PRIMARY KEY REFERENCES facilities_projects(id) ON DELETE CASCADE,
  state             text        NOT NULL DEFAULT '' CHECK (state = '' OR state ~ '^[A-Z]{2}$'),
  stage             text        NOT NULL CHECK (stage IN ('Agreed', 'Signed')),
  year              integer     NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  lease_type        text        NOT NULL DEFAULT '' CHECK (length(lease_type) <= 60),
  sqft              numeric     CHECK (sqft IS NULL OR sqft > 0),
  rent_per_sqft     numeric     CHECK (rent_per_sqft IS NULL OR rent_per_sqft >= 0),
  increase_pct      numeric     CHECK (increase_pct IS NULL OR increase_pct >= 0),
  free_months       numeric     CHECK (free_months IS NULL OR free_months >= 0),
  lease_years       numeric     CHECK (lease_years IS NULL OR lease_years > 0),
  ti_per_sqft       numeric     CHECK (ti_per_sqft IS NULL OR ti_per_sqft >= 0),
  costs_per_sqft    numeric     CHECK (costs_per_sqft IS NULL OR costs_per_sqft >= 0),
  deposit_months    numeric     CHECK (deposit_months IS NULL OR deposit_months >= 0),
  personal_guarantee boolean,
  consented_by      uuid        NOT NULL REFERENCES public.users(id),
  consented_at      timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE facilities_deal_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON facilities_deal_terms FROM wf_app;
