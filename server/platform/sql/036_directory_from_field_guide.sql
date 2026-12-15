-- The network directory from Field Guide (Dec 14 2026: Field Guide is the one source of truth for people and schools
-- before the live app opens). MyWildflower's directory keeps its own tables, so its pages and search work as before, but
-- each person and school is linked to its Field Guide record and the facts Field Guide keeps are copied from there and
-- not kept here: names, contact details, status, dates and the rest (directory/sync.ts). Edits to those facts in
-- MyWildflower are sent to Field Guide through directory_fg_writes. Additive only; safe to re-run.

DO $$ BEGIN
  IF to_regclass('mywildflower.people') IS NOT NULL THEN
    ALTER TABLE mywildflower.people ADD COLUMN IF NOT EXISTS fg_person_id uuid;
    ALTER TABLE mywildflower.people ADD COLUMN IF NOT EXISTS fg_synced_at timestamptz;
    CREATE UNIQUE INDEX IF NOT EXISTS people_fg_person_id ON mywildflower.people(fg_person_id) WHERE fg_person_id IS NOT NULL AND deleted_at IS NULL;
  END IF;
  IF to_regclass('mywildflower.schools') IS NOT NULL THEN
    ALTER TABLE mywildflower.schools ADD COLUMN IF NOT EXISTS fg_school_id uuid;
    ALTER TABLE mywildflower.schools ADD COLUMN IF NOT EXISTS fg_synced_at timestamptz;
    CREATE UNIQUE INDEX IF NOT EXISTS schools_fg_school_id ON mywildflower.schools(fg_school_id) WHERE fg_school_id IS NOT NULL AND deleted_at IS NULL;
  END IF;
-- Never let this stop the platform starting: without the columns the directory simply isn't linked yet.
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'directory links to Field Guide not added: %', SQLERRM;
END $$;

-- How far the copy has got: the change time of the last Field Guide record copied, and how the last run went.
CREATE TABLE IF NOT EXISTS directory_sync_state (
  kind          text        PRIMARY KEY CHECK (kind IN ('people', 'schools')),
  changed_since timestamptz,
  last_run_at   timestamptz,
  last_result   jsonb,
  last_error    text        CHECK (length(last_error) <= 1000)
);
ALTER TABLE directory_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON directory_sync_state FROM wf_app;

-- Directory edits on their way to Field Guide, with who made them. Sent at once and retried every few minutes; a refusal
-- that won't change on a retry is marked failed. A name, middle name or phone goes to Wildflower staff for review there
-- (in_review_at), and the copy leaves those fields alone for 30 days so the person's own edit doesn't flip back meanwhile.
CREATE TABLE IF NOT EXISTS directory_fg_writes (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind          text        NOT NULL CHECK (kind IN ('person', 'person_profile', 'school')),
  fg_id         uuid        NOT NULL,
  changes       jsonb       NOT NULL CHECK (jsonb_typeof(changes) = 'object'),
  acting_for    text        NOT NULL CHECK (length(acting_for) BETWEEN 3 AND 320),
  attempts      integer     NOT NULL DEFAULT 0,
  last_error    text        CHECK (length(last_error) <= 1000),
  written_at    timestamptz,
  in_review_at  timestamptz,
  failed_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS directory_fg_writes_waiting ON directory_fg_writes(created_at) WHERE written_at IS NULL AND failed_at IS NULL;
CREATE INDEX IF NOT EXISTS directory_fg_writes_target ON directory_fg_writes(fg_id, created_at);
ALTER TABLE directory_fg_writes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON directory_fg_writes FROM wf_app;
