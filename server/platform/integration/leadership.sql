-- Install in one transaction after both schemas on the combined rehearsal only.
SET LOCAL search_path = platform, public;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM public.fg_staging_marker WHERE singleton)
    OR to_regclass('school_access.decisions') IS NULL THEN
   RAISE EXCEPTION 'Requires combined staging';
 END IF;
END $$;

CREATE TABLE IF NOT EXISTS school_access.motions (
 resolution_id uuid PRIMARY KEY REFERENCES platform.board_resolutions(id) ON DELETE CASCADE,
 board_id uuid NOT NULL, school_id uuid NOT NULL, person_id uuid NOT NULL,
 appointment uuid NOT NULL, started date, action text NOT NULL,
 proposed_by uuid NOT NULL, recorded_by uuid, recorded_at timestamptz
);
ALTER TABLE school_access.motions ADD COLUMN IF NOT EXISTS through_date date;
ALTER TABLE school_access.motions ADD COLUMN IF NOT EXISTS nominee_email text;
ALTER TABLE school_access.motions DROP CONSTRAINT IF EXISTS motions_action_check;
ALTER TABLE school_access.motions ADD CONSTRAINT motions_action_check CHECK (
 action IN ('remove','appoint','interim') AND (action='interim')=(through_date IS NOT NULL)
 AND (action='remove')=(nominee_email IS NULL));
REVOKE ALL ON school_access.motions FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform.wf_leadership_options(b uuid)
RETURNS TABLE(action text, appointment uuid, person uuid, started date, label text, school uuid)
LANGUAGE sql SECURITY DEFINER SET timezone='America/Chicago' SET search_path=pg_catalog AS $$
 WITH school AS (
   SELECT s.id FROM platform.board_boards x JOIN public.schools s ON s.id=x.fg_school_id
   WHERE x.id=b AND x.id=s.id AND x.archived_at IS NULL AND s.archived_at IS NULL
     AND platform.wf_board_role(b) IN ('manage','edit')
 ), roles AS (
   SELECT 'remove' AS kind,r.id,r.person_id,r.started_on,r.school_id
   FROM public.people_schools r JOIN school s ON s.id=r.school_id
   WHERE r.archived_at IS NULL AND r.role='TL' AND public.school_role_is_current(r.started_on,r.ended_on)
 )
 SELECT r.kind,r.id,r.person_id,r.started_on,
   'Remove '||concat_ws(' ',p.first_name,p.last_name)||' as Teacher Leader',r.school_id
 FROM roles r JOIN public.people p ON p.id=r.person_id AND p.archived_at IS NULL
 WHERE EXISTS (SELECT FROM mywildflower.schools ms WHERE ms.fg_school_id=r.school_id
                 AND ms.deleted_at IS NULL AND ms.external_identifier IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION wf_leadership_options(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_leadership_options(uuid) TO wf_app;

CREATE OR REPLACE FUNCTION platform.wf_propose_leadership(b uuid, target uuid, who uuid, kind text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET timezone='America/Chicago' SET search_path=pg_catalog AS $$
DECLARE opt record; rid uuid;
BEGIN
 SELECT * INTO opt FROM platform.wf_leadership_options(b)
 WHERE appointment=target AND person=who AND action=kind;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'That school role has changed. Refresh the list.' USING ERRCODE='23514';
 END IF;
 INSERT INTO platform.board_resolutions(board_id,title,body,template_key)
 VALUES (b,opt.label, opt.label || '. This ends the named Teacher Leader role and its management access at this school immediately upon adoption. It does not terminate employment.',
 'school-access-'||kind) RETURNING id INTO rid;
 INSERT INTO school_access.motions(resolution_id,board_id,school_id,person_id,appointment,started,action,proposed_by)
 VALUES(rid,b,opt.school,who,target,opt.started,kind,platform.wf_me());
 RETURN rid;
END $$;
REVOKE ALL ON FUNCTION wf_propose_leadership(uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_propose_leadership(uuid,uuid,uuid,text) TO wf_app;

-- An exact verified account is sufficient. No prior link to this school is required.
CREATE OR REPLACE FUNCTION school_access.nominee(b uuid, address text, until_day date)
RETURNS TABLE(person uuid, label text)
LANGUAGE sql SECURITY DEFINER SET timezone='America/Chicago' SET search_path=pg_catalog AS $$
 WITH candidates AS (
   SELECT p.id,concat_ws(' ',p.first_name,p.last_name) full_name,count(*) OVER() matches
   FROM platform.platform_identities i
   JOIN mywildflower.users u ON u.id::text=i.subject AND u.deleted_at IS NULL AND lower(trim(u.email))=i.email
   JOIN mywildflower.people mp ON mp.id=u.person_id AND mp.deleted_at IS NULL
   JOIN public.people p ON p.id=mp.fg_person_id AND p.archived_at IS NULL
   WHERE i.provider='email' AND i.email_verified AND i.email=address AND address<>''
 )
 SELECT c.id,'Appoint '||c.full_name||CASE WHEN until_day IS NULL THEN ' as Teacher Leader'
   ELSE ' as interim Teacher Leader through '||to_char(until_day,'YYYY-MM-DD') END
 FROM candidates c JOIN platform.board_boards x ON x.id=b AND x.fg_school_id=b AND x.archived_at IS NULL
 JOIN public.schools s ON s.id=b AND s.archived_at IS NULL
 WHERE c.matches=1 AND platform.wf_board_role(b) IN ('manage','edit')
   AND (until_day IS NULL OR (isfinite(until_day) AND until_day>=current_date))
   AND EXISTS (SELECT FROM mywildflower.schools ms WHERE ms.fg_school_id=b
     AND ms.deleted_at IS NULL AND ms.external_identifier IS NOT NULL)
   AND NOT EXISTS (SELECT FROM public.people_schools r WHERE r.person_id=c.id AND r.school_id=b
     AND r.role='TL' AND r.archived_at IS NULL AND (r.ended_on IS NULL OR r.ended_on>=current_date)
     AND (until_day IS NULL OR r.started_on IS NULL OR r.started_on<=until_day))
$$;
REVOKE ALL ON FUNCTION school_access.nominee(uuid,text,date) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform.wf_appoint_leader(b uuid, address text, until_day date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET timezone='America/Chicago' SET search_path=pg_catalog AS $$
DECLARE opt record; rid uuid; kind text := CASE WHEN until_day IS NULL THEN 'appoint' ELSE 'interim' END;
BEGIN
 address := lower(trim(address));
 SELECT * INTO opt FROM school_access.nominee(b,address,until_day);
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Check the verified MyWildflower email, dates and any overlapping TL role.' USING ERRCODE='23514';
 END IF;
 INSERT INTO platform.board_resolutions(board_id,title,body,template_key)
 VALUES (b,opt.label,opt.label||'. Full Teacher Leader permissions at this school begin on adoption. '
   ||'This appointment does not create an employment record.','school-access-'||kind) RETURNING id INTO rid;
 INSERT INTO school_access.motions(resolution_id,board_id,school_id,person_id,appointment,action,proposed_by,nominee_email,through_date)
 VALUES(rid,b,b,opt.person,gen_random_uuid(),kind,platform.wf_me(),address,until_day);
 RETURN rid;
END $$;
REVOKE ALL ON FUNCTION platform.wf_appoint_leader(uuid,text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.wf_appoint_leader(uuid,text,date) TO wf_app;

CREATE OR REPLACE FUNCTION school_access.apply_motion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET timezone='America/Chicago' SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE m school_access.motions%ROWTYPE; yes_count int; no_count int; abstentions int; eligible int;
BEGIN
 SELECT * INTO m FROM school_access.motions WHERE resolution_id=OLD.id FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF (OLD.id,OLD.board_id,OLD.template_key,OLD.title,OLD.body,OLD.method,OLD.meeting_id)
   IS DISTINCT FROM (NEW.id,NEW.board_id,NEW.template_key,NEW.title,NEW.body,NEW.method,NEW.meeting_id)
   OR OLD.status='adopted' THEN
   RAISE EXCEPTION 'Leadership votes are locked. Draft a new removal or appointment.' USING ERRCODE='23514';
 END IF;
 IF NEW.status<>'adopted' THEN RETURN NEW; END IF;
 IF OLD.status<>'draft' OR NEW.adopted_on IS DISTINCT FROM current_date OR m.recorded_at IS NOT NULL THEN
   RAISE EXCEPTION 'Record the vote on the day it passes.' USING ERRCODE='23514';
 END IF;
 IF m.action='remove' THEN
   PERFORM FROM public.people_schools WHERE id=m.appointment FOR UPDATE;
   IF NOT EXISTS (SELECT FROM platform.wf_leadership_options(NEW.board_id) o
     WHERE o.school=m.school_id AND o.appointment=m.appointment AND o.person=m.person_id
     AND o.started IS NOT DISTINCT FROM m.started AND o.label=NEW.title) THEN
     RAISE EXCEPTION 'The role or school changed. Draft again.' USING ERRCODE='23514';
   END IF;
 ELSE
   PERFORM FROM public.people WHERE id=m.person_id FOR UPDATE;
   IF NOT EXISTS (SELECT FROM school_access.nominee(NEW.board_id,m.nominee_email,m.through_date) n
     WHERE n.person=m.person_id AND n.label=NEW.title AND m.school_id=NEW.board_id) THEN
     RAISE EXCEPTION 'The appointment is no longer valid. Draft again.' USING ERRCODE='23514';
   END IF;
 END IF;
 SELECT count(*),count(*) FILTER(WHERE v.vote='yes'),count(*) FILTER(WHERE v.vote='no'),
   count(*) FILTER(WHERE v.vote='abstain') INTO eligible,yes_count,no_count,abstentions
 FROM platform.board_members a LEFT JOIN platform.board_votes v
   ON v.board_id=a.board_id AND v.member_id=a.id AND v.item_kind='resolution' AND v.item_id=NEW.id
 WHERE a.board_id=m.board_id AND a.status='active' AND a.voting
   AND (a.term_start IS NULL OR a.term_start<=current_date) AND (a.term_end IS NULL OR a.term_end>=current_date);
 IF yes_count*2<=eligible OR (NEW.votes_yes,NEW.votes_no,NEW.votes_abstain)
    IS DISTINCT FROM (yes_count,no_count,abstentions) THEN
   RAISE EXCEPTION 'A majority of current voting members must vote yes here. Check your bylaws before recording adoption.' USING ERRCODE='23514';
 END IF;
 PERFORM set_config('app.school_role_reason','Board resolution '||NEW.id::text,true);
 IF m.action IN ('appoint','interim') THEN
   INSERT INTO public.people_schools(id,school_id,person_id,role,started_on,ended_on,founder,primary_contact,notes,source_evidence)
   VALUES(m.appointment,m.school_id,m.person_id,'TL',current_date,m.through_date,false,false,NEW.title,
     jsonb_build_object('boardResolutionId',NEW.id,'appointmentType',CASE WHEN m.action='interim' THEN 'interim' ELSE 'regular' END));
 ELSE
   -- End dates are inclusive. Preserve same-day appointments in the archive.
   UPDATE public.people_schools SET ended_on=greatest(current_date-1,started_on),
     archived_at=CASE WHEN started_on=current_date THEN now() END
   WHERE id=m.appointment AND school_id=m.school_id AND person_id=m.person_id AND role='TL';
   IF EXISTS (SELECT FROM public.people_schools WHERE person_id=m.person_id AND school_id=m.school_id
     AND role='TL' AND archived_at IS NULL AND public.school_role_is_current(started_on,ended_on)) THEN
     RAISE EXCEPTION 'Resolve duplicate appointments before recording removal.' USING ERRCODE='23514';
   END IF;
 END IF;
 UPDATE school_access.motions SET recorded_by=platform.wf_me(),recorded_at=clock_timestamp() WHERE resolution_id=NEW.id;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER leadership_action AFTER UPDATE ON platform.board_resolutions
 FOR EACH ROW EXECUTE FUNCTION school_access.apply_motion();

-- Resolve the signed-in person on each request. Never create staff or employment records.
CREATE OR REPLACE FUNCTION platform.wf_leadership_access(k text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET timezone='America/Chicago' SET search_path=pg_catalog AS $$
DECLARE actor uuid; school uuid;
BEGIN
 SELECT p.fg_person_id,s.fg_school_id INTO actor,school FROM mywildflower.users u
 JOIN mywildflower.people p ON p.id=u.person_id AND p.deleted_at IS NULL
 JOIN platform.platform_identities i ON i.subject=u.id::text AND i.user_id=platform.wf_me()
   AND i.provider='email' AND i.email_verified
 JOIN mywildflower.schools s ON s.external_identifier::text=k AND s.deleted_at IS NULL
 WHERE u.id=platform.wf_mw_user_id() AND u.deleted_at IS NULL;
 IF actor IS NULL OR school IS NULL THEN RETURN NULL; END IF;
 IF EXISTS (SELECT FROM public.people_schools r JOIN public.people p ON p.id=r.person_id AND p.archived_at IS NULL
   JOIN public.schools s ON s.id=r.school_id AND s.archived_at IS NULL
   WHERE r.school_id=school AND r.person_id=actor AND r.role='TL' AND r.archived_at IS NULL
     AND public.school_role_is_current(r.started_on,r.ended_on)) THEN RETURN 'leader'; END IF;
 IF EXISTS (SELECT FROM school_access.motions m WHERE m.person_id=actor AND m.school_id=school
   AND recorded_at IS NOT NULL) THEN RETURN 'removed'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION wf_leadership_access(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION wf_my_school_keys() RETURNS SETOF text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET timezone='America/Chicago' SET search_path = platform, public AS $$
BEGIN
  IF wf_mw_user_id() IS NULL OR to_regclass('mywildflower.school_relationships') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE
    'SELECT DISTINCT s.external_identifier::text
       FROM mywildflower.users u
       JOIN mywildflower.school_relationships sr ON sr.person_id = u.person_id AND sr.deleted_at IS NULL
            AND (sr.end_date IS NULL OR sr.end_date >= current_date)
       JOIN mywildflower.schools s ON s.id = sr.school_id AND s.deleted_at IS NULL
      WHERE u.id = $1 AND u.deleted_at IS NULL AND s.external_identifier IS NOT NULL AND platform.wf_leadership_access(s.external_identifier::text) IS DISTINCT FROM ''removed''
      UNION SELECT s.external_identifier::text FROM mywildflower.schools s WHERE s.deleted_at IS NULL AND platform.wf_leadership_access(s.external_identifier::text) = ''leader'''
    USING wf_mw_user_id();
END $$;

CREATE OR REPLACE FUNCTION wf_my_menu_schools()
RETURNS TABLE (school_key text, school_name text, relation text, workflow_key text, recurring boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET timezone='America/Chicago' SET search_path = platform, public AS $$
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
             WHERE platform.wf_leadership_access(s.external_identifier::text) IS DISTINCT FROM ''removed'' AND sr.deleted_at IS NULL AND (sr.end_date IS NULL OR sr.end_date >= current_date)
            UNION SELECT s.id,s.external_identifier::text,s.name::text,s.workflow_id,''teacher_leader''
              FROM mywildflower.schools s WHERE s.deleted_at IS NULL AND platform.wf_leadership_access(s.external_identifier::text) = ''leader''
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

CREATE OR REPLACE FUNCTION wf_facility_plan_tl(k text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET timezone='America/Chicago' SET search_path = platform, public AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM wf_my_menu_schools() m WHERE m.school_key = k AND m.relation = 'teacher_leader')
    OR NOT EXISTS (SELECT FROM wf_my_school_keys() AS s(key) WHERE s.key = k) THEN
    RETURN false;
  END IF;
  IF platform.wf_leadership_access(k)='leader' THEN RETURN true; END IF;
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

-- Combined staging only. The legacy API passes the session's account AND person.
-- A null account is for eligibility checks of a proposed assignee only.
CREATE OR REPLACE FUNCTION school_access.journey_role(account bigint, person bigint, school bigint, reviewing boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='America/Chicago' AS $$
DECLARE actor uuid; destination uuid;
BEGIN
 SELECT p.fg_person_id,s.fg_school_id INTO actor,destination
 FROM mywildflower.people p JOIN mywildflower.schools s ON s.id=school AND s.deleted_at IS NULL
 JOIN public.people fp ON fp.id=p.fg_person_id AND fp.archived_at IS NULL
 JOIN public.schools fs ON fs.id=s.fg_school_id AND fs.archived_at IS NULL
 WHERE p.id=person AND p.deleted_at IS NULL
 AND EXISTS (SELECT FROM mywildflower.users u JOIN platform.platform_identities i
   ON i.subject=u.id::text AND i.provider='email' AND i.email_verified
   WHERE u.deleted_at IS NULL AND u.person_id=p.id AND (account IS NULL OR u.id=account));
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF EXISTS (SELECT FROM public.people_schools r WHERE r.person_id=actor AND r.school_id=destination
   AND r.role='TL' AND r.archived_at IS NULL AND public.school_role_is_current(r.started_on,r.ended_on))
 THEN RETURN 'Teacher Leader'; END IF;
 IF reviewing AND account IS NOT NULL AND EXISTS (
   SELECT FROM school_access.current_support a WHERE a.school_id=destination
     AND a.person_id=actor AND a.scope='school' AND a.allowed
 ) THEN RETURN 'School support'; END IF;
 IF EXISTS (SELECT FROM school_access.motions m WHERE m.person_id=actor AND m.school_id=destination
   AND m.recorded_at IS NOT NULL) THEN RETURN NULL; END IF;
 IF EXISTS (SELECT FROM mywildflower.ssj_teams t JOIN mywildflower.ssj_team_members m ON m.ssj_team_id=t.id
   JOIN mywildflower.workflow_instance_workflows w ON w.id=t.workflow_id AND w.deleted_at IS NULL
   JOIN mywildflower.schools s ON s.id=school AND (s.workflow_id=w.id OR w.school_id=s.id)
   WHERE t.deleted_at IS NULL AND m.deleted_at IS NULL AND m.person_id=person AND m.status='active'
   AND (w.school_id IS NULL OR w.school_id=school))
 THEN RETURN 'Startup team member'; END IF;
 IF EXISTS (SELECT FROM mywildflower.school_relationships sr
   JOIN mywildflower.taggings tg ON tg.taggable_type='SchoolRelationship' AND tg.taggable_id=sr.id AND tg.context='roles'
   JOIN mywildflower.tags tt ON tt.id=tg.tag_id
   WHERE sr.school_id=school AND sr.person_id=person AND sr.deleted_at IS NULL
   AND (sr.end_date IS NULL OR sr.end_date>CURRENT_DATE) AND lower(tt.name)='emerging teacher leader'
   AND coalesce((to_jsonb(sr)->>'start_date')::date,current_date)<=current_date
   AND to_jsonb(tg)->>'deleted_at' IS NULL AND to_jsonb(tt)->>'deleted_at' IS NULL)
 THEN RETURN 'Emerging Teacher Leader'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION school_access.journey_role(bigint,bigint,bigint,boolean) FROM PUBLIC;

CREATE OR REPLACE FUNCTION school_access.journey_allowed(account bigint, person bigint, workflow bigint, reviewing boolean)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN count(*)=1 AND bool_and(w.school_id IS NULL OR w.school_id=s.id) THEN school_access.journey_role(account,person,min(s.id),reviewing) IS NOT NULL ELSE false END
 FROM mywildflower.workflow_instance_workflows w JOIN mywildflower.schools s ON (s.id=w.school_id OR s.workflow_id=w.id)
 WHERE w.id=workflow AND w.deleted_at IS NULL AND s.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION school_access.journey_allowed(bigint,bigint,bigint,boolean) FROM PUBLIC;

-- School document links and signature records share the same school boundary.
-- Read permission never authorizes sharing, signature requests or external writes.
CREATE OR REPLACE FUNCTION platform.wf_document_access(k text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN count(*)=1 THEN
   CASE min(school_access.journey_role(u.id,u.person_id,s.id,true))
     WHEN 'School support' THEN 'review'
     WHEN 'Teacher Leader' THEN 'manage'
     WHEN 'Emerging Teacher Leader' THEN 'manage'
     WHEN 'Startup team member' THEN 'manage'
   END END
 FROM mywildflower.schools s CROSS JOIN mywildflower.users u
 JOIN platform.platform_identities i ON i.subject=u.id::text AND i.provider='email'
   AND i.user_id=platform.wf_me() AND i.email_verified
 WHERE s.external_identifier::text=k AND s.deleted_at IS NULL
   AND u.id=platform.wf_mw_user_id() AND u.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION wf_document_access(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_document_access(text) TO wf_app;

ALTER POLICY sd_select ON school_documents USING (platform.wf_document_access(school_key) IS NOT NULL);
ALTER POLICY sd_insert ON school_documents WITH CHECK
  (created_by=platform.wf_me() AND platform.wf_document_access(school_key)='manage');
ALTER POLICY sd_delete ON school_documents USING (platform.wf_document_access(school_key)='manage');
ALTER POLICY sr_select ON signature_requests USING (platform.wf_document_access(school_key) IS NOT NULL);
ALTER POLICY sr_insert ON signature_requests WITH CHECK
  (requested_by=platform.wf_me() AND platform.wf_document_access(school_key)='manage'
   AND template_key IN (SELECT key FROM platform.signing_templates WHERE sent_by='school' AND active));

-- Never convert temporary access into a permanent Google editor grant.
-- Require an independent current school relationship and a verified address.
CREATE OR REPLACE FUNCTION platform.wf_school_team_emails(k text) RETURNS SETOF text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='America/Chicago' AS $$
BEGIN
 IF platform.wf_document_access(k) IS DISTINCT FROM 'manage' THEN RETURN; END IF;
 RETURN QUERY
 SELECT DISTINCT i.email::text FROM mywildflower.schools s
 JOIN mywildflower.school_relationships r ON r.school_id=s.id AND r.deleted_at IS NULL
 JOIN mywildflower.users u ON u.person_id=r.person_id AND u.deleted_at IS NULL
 JOIN platform.platform_identities i ON i.subject=u.id::text AND i.provider='email' AND i.email_verified
 WHERE s.external_identifier::text=k AND s.deleted_at IS NULL
   AND coalesce((to_jsonb(r)->>'start_date')::date,current_date)<=current_date
   AND (r.end_date IS NULL OR r.end_date>current_date)
   AND i.email=lower(to_jsonb(u)->>'email')
   AND school_access.journey_role(u.id,u.person_id,s.id,false)
     IN ('Teacher Leader','Emerging Teacher Leader','Startup team member');
END $$;

-- Authenticated school settings. Reuse the existing consent ledger and current assignments.
CREATE OR REPLACE FUNCTION school_access.approver(k text)
RETURNS TABLE(school uuid, actor uuid, authority text, vote uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='America/Chicago' AS $$
 WITH linked AS (
   SELECT s.fg_school_id sid,p.fg_person_id pid,count(*) OVER() matches
   FROM mywildflower.users u JOIN mywildflower.people p ON p.id=u.person_id AND p.deleted_at IS NULL
   JOIN platform.platform_identities i ON i.subject=u.id::text AND i.user_id=platform.wf_me()
      AND i.provider='email' AND i.email_verified
   JOIN public.people fp ON fp.id=p.fg_person_id AND fp.archived_at IS NULL
   JOIN mywildflower.schools s ON s.external_identifier::text=k AND s.deleted_at IS NULL
   JOIN public.schools fs ON fs.id=s.fg_school_id AND fs.archived_at IS NULL
   WHERE u.id=platform.wf_mw_user_id() AND u.deleted_at IS NULL
 ), checked AS MATERIALIZED (
   SELECT sid,pid,EXISTS(SELECT FROM public.people_schools r WHERE r.school_id=sid AND r.person_id=pid
     AND r.role='TL' AND r.archived_at IS NULL AND public.school_role_is_current(r.started_on,r.ended_on)) tl FROM linked WHERE matches=1
 )
 SELECT sid,pid,'TL'::text,NULL::uuid FROM checked WHERE tl
$$;
REVOKE ALL ON FUNCTION school_access.approver(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION platform.wf_support_choices(k text)
RETURNS TABLE(assignment uuid,school uuid,person uuid,name text,role text,scope text,allowed boolean,revision text,self boolean)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT a.id,a.school_id,a.person_id,concat_ws(' ',p.first_name,p.last_name),a.type::text,a.scope,
   a.allowed,a.revision,a.person_id=b.actor
 FROM school_access.approver(k) b JOIN school_access.current_support a ON a.school_id=b.school
 JOIN public.people p ON p.id=a.person_id WHERE a.scope IS NOT NULL ORDER BY a.type,p.last_name,p.first_name,a.id
$$;
REVOKE ALL ON FUNCTION wf_support_choices(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_support_choices(text) TO wf_app;

CREATE OR REPLACE FUNCTION platform.wf_support_decide(k text,sid uuid,aid uuid,pid uuid,expected_role text,expected_revision text,decision text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF decision IS NULL OR decision NOT IN ('allow','revoke') THEN RETURN false; END IF;
 PERFORM FROM public.partner_school_support_assignments a
 WHERE a.id=aid AND a.school_id=sid AND a.person_id=pid AND a.type=expected_role
   AND EXISTS(SELECT FROM school_access.approver(k) b WHERE b.school=sid) FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO school_access.decisions(assignment_id,school_id,recipient,role,actor,authority,action)
 SELECT a.id,a.school_id,a.person_id,a.type,b.actor,b.authority,decision
 FROM school_access.approver(k) b JOIN school_access.current_support a ON a.school_id=b.school
 WHERE a.school_id=sid AND a.id=aid AND a.person_id=pid AND a.type=expected_role
   AND a.scope IS NOT NULL AND a.revision=expected_revision
   AND ((decision='allow' AND NOT a.allowed AND b.actor<>a.person_id) OR (decision='revoke' AND a.allowed));
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION wf_support_decide(text,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_support_decide(text,uuid,uuid,uuid,text,text,text) TO wf_app;

-- Financial review never confers permission to change provider connections.
CREATE OR REPLACE FUNCTION platform.wf_finance_access(k text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='America/Chicago' AS $$
 WITH linked AS (
   SELECT s.fg_school_id sid,p.fg_person_id pid,count(*) OVER() matches
   FROM mywildflower.users u JOIN mywildflower.people p ON p.id=u.person_id AND p.deleted_at IS NULL
   JOIN platform.platform_identities i ON i.subject=u.id::text AND i.user_id=platform.wf_me()
      AND i.provider='email' AND i.email_verified
   JOIN public.people fp ON fp.id=p.fg_person_id AND fp.archived_at IS NULL
   JOIN mywildflower.schools s ON s.external_identifier::text=k AND s.deleted_at IS NULL
   JOIN public.schools fs ON fs.id=s.fg_school_id AND fs.archived_at IS NULL
   WHERE u.id=platform.wf_mw_user_id() AND u.deleted_at IS NULL
 )
 SELECT CASE WHEN EXISTS(SELECT FROM school_access.approver(k)) THEN 'manage'
 WHEN EXISTS(SELECT FROM school_access.current_support a WHERE a.school_id=sid AND a.person_id=pid
   AND a.allowed AND a.scope IN ('finance','school'))
 OR EXISTS(SELECT FROM public.board_service b WHERE b.school_id=sid AND b.person_id=pid
   AND lower(trim(b.role)) IN ('treasurer','board treasurer') AND b.archived_at IS NULL
   AND b.term_start<=current_date AND (b.term_end IS NULL OR b.term_end>=current_date)
   AND (b.actual_service_end IS NULL OR b.actual_service_end>=current_date) AND NOT coalesce(b.end_date_unknown,false))
 THEN 'review' END FROM linked WHERE matches=1
$$;
REVOKE ALL ON FUNCTION platform.wf_finance_access(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.wf_finance_access(text) TO wf_app;
ALTER POLICY fc_school ON platform.finance_connections USING (platform.wf_finance_access(school_key) IS NOT NULL);
ALTER POLICY fs_school ON platform.finance_snapshots USING (platform.wf_finance_access(school_key) IS NOT NULL);
