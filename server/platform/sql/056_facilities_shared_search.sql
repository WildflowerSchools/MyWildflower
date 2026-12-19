-- Field Guide owns the search and its candidates. Only the reviewed identity
-- of each record belongs here. Never match a private project by its name.
ALTER TABLE facilities_projects ADD COLUMN IF NOT EXISTS fg_search_school_id uuid;
ALTER TABLE facilities_projects ADD COLUMN IF NOT EXISTS fg_window_id uuid;
ALTER TABLE facilities_projects ADD COLUMN IF NOT EXISTS fg_site_links jsonb NOT NULL DEFAULT '{}'
  CHECK (jsonb_typeof(fg_site_links) = 'object' AND pg_column_size(fg_site_links) < 8000);

-- Match the same verified login and school as the Teacher Leader check.
-- Fail closed on old databases, ambiguous links or a changed login.
CREATE OR REPLACE FUNCTION wf_facilities_target(k text)
RETURNS TABLE (school_id uuid, acting_email text, school_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF k IS NULL OR NOT wf_facility_plan_tl(k) OR NOT EXISTS (
    SELECT FROM pg_attribute WHERE attrelid = to_regclass('mywildflower.schools')
      AND attname = 'fg_school_id' AND NOT attisdropped
  ) THEN RETURN; END IF;
  RETURN QUERY
    SELECT s.fg_school_id, lower(i.email)::text, s.name::text
      FROM mywildflower.schools s
      JOIN mywildflower.users u ON u.id = wf_mw_user_id() AND u.deleted_at IS NULL
      JOIN platform_identities i ON i.user_id = wf_me() AND i.provider = 'email'
        AND i.subject = u.id::text AND i.email_verified AND lower(i.email) = lower(u.email)
     WHERE s.external_identifier::text = k AND s.deleted_at IS NULL AND s.fg_school_id IS NOT NULL
       AND NOT EXISTS (SELECT FROM mywildflower.schools other
         WHERE other.deleted_at IS NULL AND other.id <> s.id
           AND (other.external_identifier = s.external_identifier OR other.fg_school_id = s.fg_school_id));
END $$;
REVOKE ALL ON FUNCTION wf_facilities_target(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_facilities_target(text) TO wf_app;

-- Existing unbound workbooks are preserved, never offered as searches, joined
-- by name, copied into Field Guide, or upgraded in place. All new analyses
-- are children of one exact Field Guide window and cannot be re-parented.
CREATE UNIQUE INDEX IF NOT EXISTS facilities_one_analysis_per_window
  ON facilities_projects (fg_window_id) WHERE fg_window_id IS NOT NULL;

-- A past invitation or a project creator's email cannot confer school access.
-- Support still sees material deliberately shared for review. Only a current
-- Teacher Leader can retrieve listings through the Field Guide integration.
CREATE OR REPLACE FUNCTION wf_facilities_role(p uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT CASE
    WHEN EXISTS (SELECT FROM wf_facilities_target(fp.school_key) t WHERE t.school_id = fp.fg_search_school_id)
      THEN CASE WHEN fp.created_by = wf_me() THEN 'owner' ELSE 'editor' END
    WHEN fp.share_with_wildflower AND wf_is_staff() THEN 'staff'
  END FROM facilities_projects fp
  WHERE fp.id = p AND fp.fg_window_id IS NOT NULL AND fp.archived_at IS NULL
$$;

CREATE OR REPLACE FUNCTION wf_facilities_before_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'created_by and created_at cannot change';
  END IF;
  -- The original sender grants review access. A current co-leader can revoke it too.
  IF NEW.share_with_wildflower IS DISTINCT FROM OLD.share_with_wildflower AND wf_facilities_role(OLD.id) IS DISTINCT FROM 'owner'
     AND (NEW.share_with_wildflower OR wf_facilities_role(OLD.id) IS DISTINCT FROM 'editor') THEN
    RAISE EXCEPTION 'only an owner can change sharing with Wildflower';
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  NEW.updated_by := wf_me();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION wf_guard_shared_search() RETURNS trigger
LANGUAGE plpgsql SET search_path = platform, public AS $$
DECLARE
  reviewed boolean := coalesce(current_setting('app.reviewed_facilities_project', true) = NEW.id::text, false);
  link record;
  idx integer;
BEGIN
  IF NEW.fg_window_id IS NULL OR NEW.fg_search_school_id IS NULL OR NEW.school_key IS NULL THEN
    RAISE EXCEPTION 'Choose a school search in Field Guide first';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    OLD.fg_window_id IS DISTINCT FROM NEW.fg_window_id OR OLD.fg_search_school_id IS DISTINCT FROM NEW.fg_search_school_id
    OR OLD.school_key IS DISTINCT FROM NEW.school_key OR OLD.archived_at IS DISTINCT FROM NEW.archived_at
    OR OLD.name IS DISTINCT FROM NEW.name OR NOT NEW.fg_site_links @> OLD.fg_site_links) THEN
    RAISE EXCEPTION 'A Field Guide search cannot change schools, windows or properties';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.fg_site_links IS DISTINCT FROM OLD.fg_site_links THEN
    IF NOT reviewed OR NEW.archived_at IS NOT NULL
      OR NOT EXISTS (SELECT FROM wf_facilities_target(NEW.school_key) t WHERE t.school_id = NEW.fg_search_school_id)
      OR EXISTS (SELECT FROM jsonb_each_text(NEW.fg_site_links) GROUP BY value HAVING count(*) > 1) THEN
      RAISE EXCEPTION 'Permission denied for this Field Guide search';
    END IF;
  END IF;
  -- No second address book, including through bulk edits, past spaces, AI
  -- suggestions or an old client. Addresses are projected into responses only.
  IF EXISTS (SELECT FROM jsonb_array_elements(NEW.state->'spaces') s WHERE coalesce(s->>'address','') <> '')
      OR coalesce(NEW.state#>'{properties,retired}', '{}'::jsonb) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Locations and addresses belong in Field Guide';
  END IF;
  FOR link IN SELECT * FROM jsonb_each_text(NEW.fg_site_links) LOOP
    IF link.key !~ '^space-[0-9]+-[0-9]+$' OR link.value IS NULL OR link.value::uuid IS NULL THEN
      RAISE EXCEPTION 'Invalid Field Guide property';
    END IF;
    idx := split_part(link.key, '-', 2)::integer;
    IF idx >= jsonb_array_length(NEW.state->'spaces')
       OR link.key <> concat('space-', idx, '-', coalesce(NEW.state->'properties'->'generations'->>idx, '0')) THEN
      RAISE EXCEPTION 'A comparison must stay with its original Field Guide property';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS facilities_shared_guard ON facilities_projects;
CREATE TRIGGER facilities_shared_guard BEFORE INSERT OR UPDATE ON facilities_projects
FOR EACH ROW EXECUTE FUNCTION wf_guard_shared_search();

-- Keep the original 052 access and version checks. A planning assumption
-- identifies the exact candidate and window, without copying the address.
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
      AND p.fg_window_id::text = NEW.facility_draft->>'windowId'
      AND (p.fg_site_links->>(NEW.facility_draft->>'propertyId')) = NEW.facility_draft->>'candidateId'
      AND NEW.facility_draft->>'address' = concat('Space ', split_part(NEW.facility_draft->>'propertyId','-',2)::int + 1)
  ) THEN
    RAISE EXCEPTION 'Choose a current space in an active school search you can edit' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION wf_guard_facility_draft() FROM PUBLIC;
