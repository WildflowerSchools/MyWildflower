-- The saved choice overrides the cost estimates only while it is in use.
-- Keep answers, annual plan versions, board records and search status untouched.
ALTER TABLE plan_exercises ADD COLUMN IF NOT EXISTS facility_draft jsonb
  CHECK (facility_draft IS NULL OR
    (jsonb_typeof(facility_draft) = 'object' AND pg_column_size(facility_draft) < 32000));

-- Use the same identity and relationship as the school menu. A board role,
-- support access or a role at a different school cannot grant this right.
-- Some older installations lack start_date. A future assignment is not active.
CREATE OR REPLACE FUNCTION wf_facility_plan_tl(k text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM wf_my_menu_schools() m WHERE m.school_key = k AND m.relation = 'teacher_leader')
    OR NOT EXISTS (SELECT FROM wf_my_school_keys() AS s(key) WHERE s.key = k) THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT FROM mywildflower.users u
    JOIN mywildflower.school_relationships sr ON sr.person_id = u.person_id
    JOIN mywildflower.schools s ON s.id = sr.school_id
    JOIN mywildflower.taggings tg ON tg.taggable_type = 'SchoolRelationship'
      AND tg.taggable_id = sr.id AND tg.context = 'roles'
    JOIN mywildflower.tags t ON t.id = tg.tag_id
    WHERE u.id = wf_mw_user_id() AND s.external_identifier::text = k
      AND EXISTS (SELECT FROM platform_identities i WHERE i.user_id = wf_me()
                  AND i.provider = 'email' AND i.subject = u.id::text AND i.email_verified)
      AND u.deleted_at IS NULL AND sr.deleted_at IS NULL AND s.deleted_at IS NULL
      AND (sr.end_date IS NULL OR sr.end_date >= current_date)
      AND coalesce((to_jsonb(sr)->>'start_date')::date, current_date) <= current_date
      AND to_jsonb(tg)->>'deleted_at' IS NULL AND to_jsonb(t)->>'deleted_at' IS NULL
      AND t.name IN ('Teacher Leader', 'Emerging Teacher Leader')
  );
END $$;
REVOKE ALL ON FUNCTION wf_facility_plan_tl(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_facility_plan_tl(text) TO wf_app;

-- 018 grants the app role ordinary exercise writes, protected by school RLS.
-- This narrower check applies only to the facility choice. A teacher leader
-- can restore the estimates even if the search was archived or removed.
CREATE OR REPLACE FUNCTION wf_guard_facility_draft() RETURNS trigger
LANGUAGE plpgsql SET search_path = platform, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.school_key IS DISTINCT FROM OLD.school_key AND OLD.facility_draft IS NOT NULL THEN
      RAISE EXCEPTION 'A facility draft cannot move between schools' USING ERRCODE = '42501';
    END IF;
    IF NEW.facility_draft IS NOT DISTINCT FROM OLD.facility_draft THEN RETURN NEW; END IF;
  ELSIF NEW.facility_draft IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT wf_facility_plan_tl(NEW.school_key) THEN
    RAISE EXCEPTION 'Only a current teacher leader of this school can change its facility draft' USING ERRCODE = '42501';
  END IF;
  IF NEW.facility_draft IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (
    SELECT FROM facilities_projects p
    WHERE p.id::text = NEW.facility_draft->>'projectId' AND p.school_key = NEW.school_key
      AND p.version::text = NEW.facility_draft->>'projectVersion'
      AND p.archived_at IS NULL AND wf_facilities_role(p.id) IN ('owner', 'editor')
      AND NOT EXISTS (SELECT FROM facilities_events e WHERE e.project_id = p.id
                       AND e.action = 'created' AND e.detail->>'sample' = 'true')
      AND EXISTS (
        SELECT FROM jsonb_array_elements(p.state->'spaces') WITH ORDINALITY AS sp(space, n)
        WHERE NEW.facility_draft->>'propertyId' = concat('space-', sp.n - 1, '-',
          coalesce(p.state->'properties'->'generations'->>((sp.n - 1)::int), '0'))
          AND btrim(sp.space->>'address') <> ''
          AND btrim(sp.space->>'address') = btrim(NEW.facility_draft->>'address')
      )
  ) THEN
    RAISE EXCEPTION 'Choose a current space in an active school search you can edit' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION wf_guard_facility_draft() FROM PUBLIC;
DROP TRIGGER IF EXISTS facility_draft_guard ON plan_exercises;
CREATE TRIGGER facility_draft_guard BEFORE INSERT OR UPDATE OF school_key, facility_draft ON plan_exercises
  FOR EACH ROW EXECUTE FUNCTION wf_guard_facility_draft();
