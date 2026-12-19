-- Earlier demo seeds linked the two fixture boards but left the directory
-- links empty. Fill only those two missing fixture links, without reseeding.
-- The fixed IDs are from Field Guide's scripts/dev-demo/mywildflower-demo-schools.sql.
DO $$
BEGIN
  IF current_setting('app.staging_origin', true) IS DISTINCT FROM 'https://mywildflower-staging.replit.app'
    OR to_regclass('public.mw_staging_copy') IS NULL
    OR to_regclass('mywildflower.schools') IS NULL THEN RETURN; END IF;
  IF (SELECT count(*) FROM public.mw_staging_copy) <> 1 OR NOT EXISTS (
    SELECT FROM public.mw_staging_copy WHERE copied_at IS NOT NULL AND btrim(source_host) <> ''
  ) THEN RETURN; END IF;

  WITH demo(name, fg_id) AS (VALUES
    ('Cloudflower Montessori (demo)', 'd3e30000-0000-4000-8000-0000000000c1'::uuid),
    ('Sprout House (demo)', 'd3e30000-0000-4000-8000-0000000000c2'::uuid)
  )
  UPDATE mywildflower.schools s SET fg_school_id = d.fg_id
    FROM demo d
    JOIN platform.board_boards b ON b.id = d.fg_id AND b.fg_school_id = d.fg_id AND b.archived_at IS NULL
      AND b.school_name = d.name AND b.name = d.name || ' board'
   WHERE s.name = d.name AND s.deleted_at IS NULL AND s.fg_school_id IS NULL
     AND nullif(btrim(s.external_identifier::text), '') IS NOT NULL
     AND NOT EXISTS (SELECT FROM mywildflower.schools other
       WHERE other.id <> s.id AND other.deleted_at IS NULL AND
         (other.name = d.name OR other.external_identifier = s.external_identifier OR other.fg_school_id = d.fg_id));
END $$;
