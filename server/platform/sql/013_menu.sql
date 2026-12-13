-- The left menu, shared by every part of MyWildflower (the site, the board, facilities): which schools the
-- signed-in person is connected to (their own, ones they guide on the Startup Journey) and each school's
-- open school checklist and Startup Journey. Boards they sit on are added by the server from board_members.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.

CREATE OR REPLACE FUNCTION wf_my_menu_schools()
RETURNS TABLE (school_key text, school_name text, relation text, workflow_key text, recurring boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF wf_mw_user_id() IS NULL OR to_regclass('mywildflower.school_relationships') IS NULL OR to_regclass('mywildflower.taggings') IS NULL
     OR to_regclass('mywildflower.ssj_teams') IS NULL OR to_regclass('mywildflower.workflow_instance_workflows') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE
    'WITH me AS (SELECT u.person_id FROM mywildflower.users u WHERE u.id = $1 AND u.deleted_at IS NULL),
          rel AS (
            SELECT s.id, s.external_identifier::text AS k, s.name::text AS n, s.workflow_id,
                   CASE WHEN EXISTS (SELECT 1 FROM mywildflower.taggings tg JOIN mywildflower.tags t ON t.id = tg.tag_id
                                      WHERE tg.taggable_type = ''SchoolRelationship'' AND tg.taggable_id = sr.id AND tg.context = ''roles''
                                        AND t.name IN (''Teacher Leader'', ''Emerging Teacher Leader''))
                        THEN ''teacher_leader'' ELSE ''member'' END AS relation
              FROM mywildflower.school_relationships sr
              JOIN me ON me.person_id = sr.person_id
              JOIN mywildflower.schools s ON s.id = sr.school_id AND s.deleted_at IS NULL AND s.external_identifier IS NOT NULL
             WHERE sr.deleted_at IS NULL AND (sr.end_date IS NULL OR sr.end_date >= current_date)
            UNION
            SELECT s.id, s.external_identifier::text, s.name::text, s.workflow_id, ''guide''
              FROM mywildflower.ssj_teams t
              JOIN me ON true
              JOIN mywildflower.schools s ON s.workflow_id = t.workflow_id AND s.deleted_at IS NULL AND s.external_identifier IS NOT NULL
             WHERE t.deleted_at IS NULL AND (t.ops_guide_id = me.person_id OR t.regional_growth_lead_id = me.person_id))
     SELECT DISTINCT ON (rel.k, w.id) rel.k, rel.n, rel.relation, w.external_identifier::text, coalesce(d.recurring, false)
       FROM rel
       LEFT JOIN mywildflower.workflow_instance_workflows w ON w.deleted_at IS NULL AND (w.school_id = rel.id OR w.id = rel.workflow_id)
       LEFT JOIN mywildflower.workflow_definition_workflows d ON d.id = w.definition_id
      ORDER BY rel.k, w.id, CASE rel.relation WHEN ''teacher_leader'' THEN 0 WHEN ''member'' THEN 1 ELSE 2 END'
    USING wf_mw_user_id();
END $$;
REVOKE ALL ON FUNCTION wf_my_menu_schools() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_my_menu_schools() TO wf_app;
