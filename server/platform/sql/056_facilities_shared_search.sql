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

-- Even bulk edits, listing imports and Claude use the same property identity.
-- A general edit may never clear a linked address, reuse its slot, or silently
-- redirect a project's private analysis to a different school, search or site.
CREATE OR REPLACE FUNCTION wf_guard_shared_search() RETURNS trigger LANGUAGE plpgsql
SET search_path = platform, public AS $$
DECLARE
  reviewed boolean := coalesce(current_setting('app.reviewed_facilities_project', true) = NEW.id::text, false);
  link record;
  idx integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.fg_search_school_id IS NOT NULL OR NEW.fg_window_id IS NOT NULL OR NEW.fg_site_links <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Start a project before connecting a search';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.fg_window_id IS NOT NULL AND
    (OLD.fg_window_id IS DISTINCT FROM NEW.fg_window_id OR OLD.fg_search_school_id IS DISTINCT FROM NEW.fg_search_school_id
     OR NOT NEW.fg_site_links @> OLD.fg_site_links) THEN
    RAISE EXCEPTION 'A connected search cannot change schools, windows or properties';
  END IF;
  IF reviewed OR NEW.fg_search_school_id IS DISTINCT FROM OLD.fg_search_school_id
    OR NEW.fg_window_id IS DISTINCT FROM OLD.fg_window_id OR NEW.fg_site_links IS DISTINCT FROM OLD.fg_site_links THEN
    IF NOT reviewed OR NEW.fg_window_id IS NULL OR NEW.archived_at IS NOT NULL
      OR NOT EXISTS (SELECT FROM wf_facilities_target(NEW.school_key) t WHERE t.school_id = NEW.fg_search_school_id)
      OR EXISTS (SELECT FROM facilities_events WHERE project_id = NEW.id AND action = 'created' AND detail->>'sample' = 'true')
      OR EXISTS (SELECT FROM jsonb_each_text(NEW.fg_site_links) GROUP BY value HAVING count(*) > 1) THEN
      RAISE EXCEPTION 'Permission denied for this shared search';
    END IF;
  END IF;
  FOR link IN SELECT * FROM jsonb_each_text(NEW.fg_site_links) LOOP
    IF link.key !~ '^space-[0-9]+-[0-9]+$' OR link.value IS NULL OR link.value::uuid IS NULL THEN
      RAISE EXCEPTION 'Invalid shared property';
    END IF;
    idx := split_part(link.key, '-', 2)::integer;
    IF link.key <> concat('space-', idx, '-', coalesce(NEW.state->'properties'->'generations'->>idx, '0'))
      OR nullif(btrim(NEW.state->'spaces'->idx->>'address'), '') IS NULL
      OR (NOT reviewed AND NEW.state->'spaces'->idx->>'address' IS DISTINCT FROM OLD.state->'spaces'->idx->>'address') THEN
      RAISE EXCEPTION 'Review the shared address in Our search before changing it';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS facilities_shared_guard ON facilities_projects;
CREATE TRIGGER facilities_shared_guard BEFORE INSERT OR UPDATE ON facilities_projects
FOR EACH ROW EXECUTE FUNCTION wf_guard_shared_search();
