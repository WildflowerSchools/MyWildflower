-- Planning includes individual compensation and tuition. Generic support,
-- project and board membership do not grant access to those records.
CREATE OR REPLACE FUNCTION wf_plan_details(k text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = platform, public AS $$
  SELECT wf_facility_plan_tl(k) OR EXISTS (SELECT FROM wf_finance_packet_desk(k, NULL))
$$;
REVOKE ALL ON FUNCTION wf_plan_details(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_plan_details(text) TO wf_app;

-- Resolve the school itself, independently of a board, and fail closed if
-- either end of the mapping is ambiguous, even across schools I cannot see.
CREATE OR REPLACE FUNCTION wf_plan_sync_target(k text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_attribute WHERE attrelid = to_regclass('mywildflower.schools')
      AND attname = 'fg_school_id' AND NOT attisdropped
  ) THEN RETURN NULL; END IF;
  RETURN (SELECT s.fg_school_id FROM mywildflower.schools s
    WHERE s.external_identifier::text = k AND s.deleted_at IS NULL
      AND NOT EXISTS (SELECT FROM mywildflower.schools other WHERE other.deleted_at IS NULL
        AND other.id <> s.id AND (other.external_identifier = s.external_identifier OR other.fg_school_id = s.fg_school_id)));
END $$;
REVOKE ALL ON FUNCTION wf_plan_sync_target(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION wf_plan_target(k text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT CASE WHEN wf_plan_details(k) THEN wf_plan_sync_target(k) END
$$;
REVOKE ALL ON FUNCTION wf_plan_target(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_plan_target(text) TO wf_app;

DROP POLICY IF EXISTS pe_all ON plan_exercises;
DROP POLICY IF EXISTS pe_read ON plan_exercises;
CREATE POLICY pe_read ON plan_exercises FOR SELECT TO wf_app USING (wf_plan_details(school_key));
DROP POLICY IF EXISTS pe_create ON plan_exercises;
CREATE POLICY pe_create ON plan_exercises FOR INSERT TO wf_app WITH CHECK (wf_facility_plan_tl(school_key));
DROP POLICY IF EXISTS pe_update ON plan_exercises;
CREATE POLICY pe_update ON plan_exercises FOR UPDATE TO wf_app
  USING (wf_facility_plan_tl(school_key)) WITH CHECK (wf_facility_plan_tl(school_key));

-- Sync metadata only. Facts live in Field Guide. No automatic publication of
-- pre-existing answers. The next reviewed update retains the dated prior copy.
ALTER TABLE plan_exercises ADD COLUMN IF NOT EXISTS publication jsonb NOT NULL DEFAULT '{}'
  CHECK (jsonb_typeof(publication) = 'object' AND pg_column_size(publication) < 32000);

CREATE TABLE IF NOT EXISTS plan_exercise_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key text NOT NULL REFERENCES plan_exercises(school_key) ON DELETE CASCADE,
  answers jsonb NOT NULL,
  facility_draft jsonb,
  saved_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_history_school ON plan_exercise_history(school_key, saved_at DESC);
ALTER TABLE plan_exercise_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ph_read ON plan_exercise_history;
CREATE POLICY ph_read ON plan_exercise_history FOR SELECT TO wf_app USING (wf_plan_details(school_key));
REVOKE ALL ON plan_exercise_history FROM wf_app;
GRANT SELECT ON plan_exercise_history TO wf_app;

CREATE OR REPLACE FUNCTION wf_plan_remember() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF NEW.school_key IS DISTINCT FROM OLD.school_key THEN
    RAISE EXCEPTION 'A plan cannot move between schools' USING ERRCODE = '42501';
  END IF;
  IF NEW.answers IS DISTINCT FROM OLD.answers OR NEW.facility_draft IS DISTINCT FROM OLD.facility_draft THEN
    INSERT INTO plan_exercise_history (school_key, answers, facility_draft, saved_at)
      VALUES (OLD.school_key, OLD.answers, OLD.facility_draft, OLD.updated_at);
  END IF;
  -- Keep distinct revision stamps even when a browser rounds to milliseconds.
  NEW.updated_at := greatest(NEW.updated_at, OLD.updated_at + interval '1 millisecond');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION wf_plan_remember() FROM PUBLIC;
DROP TRIGGER IF EXISTS plan_remember ON plan_exercises;
CREATE TRIGGER plan_remember BEFORE UPDATE OF school_key, answers, facility_draft ON plan_exercises
  FOR EACH ROW EXECUTE FUNCTION wf_plan_remember();
