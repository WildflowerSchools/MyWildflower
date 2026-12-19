-- One-time retirement of the reviewed test workbooks in MyWF Staging.
-- Outside that staging copy, including any live database, do nothing.
-- Never use a name, address or school match to migrate a search.
DO $$
DECLARE
  targets uuid[];
  inventory text;
  removed integer;
BEGIN
  IF current_setting('app.staging_origin', true) IS DISTINCT FROM 'https://mywildflower-staging.replit.app'
     OR to_regclass('public.mw_staging_copy') IS NULL
     OR to_regclass('platform.facilities_members') IS NULL THEN RETURN; END IF;
  IF (SELECT count(*) FROM public.mw_staging_copy WHERE copied_at IS NOT NULL AND btrim(source_host) <> '') <> 1
     OR (SELECT count(*) FROM public.mw_staging_copy) <> 1 THEN
    RAISE EXCEPTION 'Facilities cleanup stopped. Check the staging copy marker.';
  END IF;

  -- Exclude concurrent edits, dependent inserts and changes to Planning
  -- between the inventory check and the delete. This file is one transaction.
  LOCK TABLE platform.facilities_projects IN ACCESS EXCLUSIVE MODE;
  LOCK TABLE platform.facilities_members, platform.facilities_events, platform.facilities_lois,
    platform.facilities_documents, platform.facilities_questions, platform.facilities_upload_links,
    platform.facilities_ai_helpers, platform.facilities_deal_terms, platform.facilities_lessons,
    platform.plan_exercises IN SHARE ROW EXCLUSIVE MODE;

  SELECT array_agg(id), md5(string_agg(id::text || ':' || version::text || ':' || md5(state::text), ',' ORDER BY id))
    INTO targets, inventory
    FROM platform.facilities_projects
    WHERE school_key IS NULL AND archived_at IS NULL AND fg_window_id IS NULL
      AND fg_search_school_id IS NULL AND fg_site_links = '{}'::jsonb;

  -- Development was already cleared. The only other eligible state is the
  -- exact published staging inventory. Reject even a single changed workbook.
  IF EXISTS (SELECT FROM platform.facilities_projects WHERE fg_window_id IS NULL) THEN
    IF inventory IS DISTINCT FROM '1a83f040a8e5d2d32f8e50152daea8fd'
       OR cardinality(targets) <> 7 OR (SELECT count(*) FROM platform.facilities_projects) <> 7
       OR (SELECT count(*) FROM platform.facilities_members WHERE project_id = ANY(targets)) <> 7
       OR (SELECT count(*) FROM platform.facilities_events WHERE project_id = ANY(targets)) <> 9
       OR (SELECT count(DISTINCT project_id) FROM platform.facilities_events
           WHERE project_id = ANY(targets) AND action = 'created' AND detail->>'sample' = 'true') <> 5
       OR EXISTS (SELECT FROM platform.plan_exercises WHERE facility_draft IS NOT NULL)
       OR EXISTS (SELECT FROM platform.facilities_lois WHERE project_id = ANY(targets))
       OR EXISTS (SELECT FROM platform.facilities_documents WHERE project_id = ANY(targets))
       OR EXISTS (SELECT FROM platform.facilities_questions WHERE project_id = ANY(targets))
       OR EXISTS (SELECT FROM platform.facilities_upload_links WHERE project_id = ANY(targets))
       OR EXISTS (SELECT FROM platform.facilities_ai_helpers WHERE project_id = ANY(targets))
       OR EXISTS (SELECT FROM platform.facilities_deal_terms WHERE project_id = ANY(targets))
       OR EXISTS (SELECT FROM platform.facilities_lessons WHERE project_id = ANY(targets)) THEN
      RAISE EXCEPTION 'Facilities cleanup stopped. Review the changed staging inventory before retrying.';
    END IF;
    DELETE FROM platform.facilities_projects WHERE id = ANY(targets);
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed <> 7 THEN RAISE EXCEPTION 'Unexpected Facilities cleanup count'; END IF;
    SET CONSTRAINTS facilities_members_keep_owner IMMEDIATE;
  END IF;

  -- Only empty legacy storage is removed. No CASCADE. Keep private analysis,
  -- the Field Guide references, guidance, lessons and the school directory.
  IF EXISTS (SELECT FROM platform.facilities_members)
     OR EXISTS (SELECT FROM platform.facilities_projects p WHERE to_jsonb(p)->>'name' IS NOT NULL) THEN
    RAISE EXCEPTION 'Facilities cleanup stopped. The old roster or names are still in use.';
  END IF;
  DROP TABLE platform.facilities_members;
  DROP FUNCTION IF EXISTS platform.wf_facilities_after_insert();
  DROP FUNCTION IF EXISTS platform.wf_facilities_keep_owner();
  ALTER TABLE platform.facilities_projects DROP COLUMN IF EXISTS name;
END $$;
