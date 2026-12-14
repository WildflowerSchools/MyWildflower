-- Transparent Classroom (TC) for schools that use it. Families stay in TC; MyWildflower reads them so the Families
-- section, tuition and next year's class work the same for TC schools as for everyone else. Safe to run again.
--
-- The link from a MyWildflower school to its TC school. Either the school's own TC API token (kept encrypted by the
-- server, see server/platform/tc/crypto.ts) or, with no token, Wildflower's network token (TC_API_TOKEN) for that TC
-- school, which only MyWildflower administrators may set. Nobody reads this table through the app role: the server
-- reads and writes it after checking the person (tc/service.ts), so the token never reaches a browser.
CREATE TABLE IF NOT EXISTS tc_links (
  school_key     text        PRIMARY KEY CHECK (length(school_key) BETWEEN 1 AND 100),
  tc_school_id   bigint      NOT NULL CHECK (tc_school_id > 0),
  tc_school_name text        CHECK (length(tc_school_name) <= 300),
  token_enc      text        CHECK (length(token_enc) <= 2000),
  linked_by      text        CHECK (length(linked_by) <= 320),
  linked_at      timestamptz NOT NULL DEFAULT now(),
  synced_at      timestamptz,
  sync_error     text        CHECK (length(sync_error) <= 1000),
  sync_counts    jsonb       CHECK (sync_counts IS NULL OR (jsonb_typeof(sync_counts) = 'object' AND pg_column_size(sync_counts) < 2000))
);
ALTER TABLE tc_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tc_links FROM wf_app;

-- Children and applications that came from TC. tc_child_id is TC's child; tc_application_id its online application.
-- An accepted application and the child TC made from it end up as one row (the server matches them by name and
-- birthday). The fields TC owns (name, birthday, guardians, program, session, stage) are changed in TC, not here.
ALTER TABLE enrollment_children ADD COLUMN IF NOT EXISTS tc_child_id bigint;
ALTER TABLE enrollment_children ADD COLUMN IF NOT EXISTS tc_application_id bigint;
ALTER TABLE enrollment_children ADD COLUMN IF NOT EXISTS tc_classroom text CHECK (length(tc_classroom) <= 200);
CREATE UNIQUE INDEX IF NOT EXISTS enrollment_children_tc_child ON enrollment_children(school_key, tc_child_id) WHERE tc_child_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS enrollment_children_tc_app ON enrollment_children(school_key, tc_application_id) WHERE tc_application_id IS NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enrollment_children_came_from_check'
      AND conrelid = 'enrollment_children'::regclass AND pg_get_constraintdef(oid) LIKE '%transparent_classroom%') THEN
    ALTER TABLE enrollment_children DROP CONSTRAINT IF EXISTS enrollment_children_came_from_check;
    ALTER TABLE enrollment_children ADD CONSTRAINT enrollment_children_came_from_check
      CHECK (came_from IN ('school', 'application', 'transparent_classroom'));
  END IF;
END $$;
