-- A draft can refer to a particular five-year calculation. Only new whole-plan
-- submissions get a ratification record. Older votes and pending items stay as-is.
ALTER TABLE plan_versions ADD COLUMN IF NOT EXISTS outlook jsonb
  CHECK (outlook IS NULL OR (jsonb_typeof(outlook) = 'object' AND jsonb_array_length(outlook->'years') = 5));
ALTER TABLE plan_versions ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
ALTER TABLE plan_versions ADD COLUMN IF NOT EXISTS ratification jsonb;
ALTER TABLE plan_versions ADD COLUMN IF NOT EXISTS decided_on date;
ALTER TABLE plan_fact_writes ADD COLUMN IF NOT EXISTS sending_since timestamptz;
GRANT INSERT (outlook), UPDATE (outlook) ON plan_versions TO wf_app;

-- The version number also changes on a withdrawal. An old browser can never
-- resubmit, record or edit the newly reopened draft using its earlier number.
CREATE OR REPLACE FUNCTION wf_plan_bump_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS plan_versions_revision ON plan_versions;
CREATE TRIGGER plan_versions_revision BEFORE UPDATE ON plan_versions
  FOR EACH ROW EXECUTE FUNCTION wf_plan_bump_revision();

-- One transition covers both adoption columns and one existing outbox entry.
-- The payload is calculated once from the version submitted for review.
CREATE OR REPLACE FUNCTION wf_plan_finish(v plan_versions, choice text, voted date, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF choice NOT IN ('approved','not_approved') OR voted IS NULL OR v.ratification IS NULL THEN
    RAISE EXCEPTION 'Review a complete plan before recording this decision.' USING ERRCODE = 'check_violation';
  END IF;
  IF choice = 'approved' THEN
    UPDATE plan_versions
       SET status = CASE WHEN status = 'approved' THEN 'replaced' ELSE status END,
           tuition_status = CASE WHEN tuition_status = 'approved' THEN 'replaced' ELSE tuition_status END,
           updated_at = now()
     WHERE school_key = v.school_key AND fiscal_year = v.fiscal_year AND id <> v.id
       AND (status = 'approved' OR tuition_status = 'approved');
    INSERT INTO plan_fact_writes(version_id, school_key, scope, facts, effective_from, source)
      VALUES (v.id, v.school_key, 'budget', v.ratification->'facts',
        greatest(voted, (v.ratification->>'startsOn')::date), v.ratification->>'source');
  END IF;
  UPDATE plan_versions SET status = choice, tuition_status = choice, decided_on = voted,
    approved_on = CASE WHEN choice = 'approved' THEN voted END,
    tuition_approved_on = CASE WHEN choice = 'approved' THEN voted END,
    approval_note = note, updated_at = now()
    WHERE id = v.id;
END $$;
REVOKE ALL ON FUNCTION wf_plan_finish(plan_versions, text, date, text) FROM PUBLIC;

-- Called in the transaction that creates the resolution, or directly for
-- a vote held outside this app. Only the school's current teacher leaders.
CREATE OR REPLACE FUNCTION wf_plan_submit(
  vid uuid, expected integer, packet jsonb, bid uuid, rid uuid,
  choice text, voted date, note text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE v plan_versions;
BEGIN
  SELECT * INTO v FROM plan_versions WHERE id = vid;
  IF NOT FOUND OR NOT wf_facility_plan_tl(v.school_key) THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(v.school_key), v.fiscal_year);
  SELECT * INTO v FROM plan_versions WHERE id = vid AND revision = expected FOR UPDATE;
  IF NOT FOUND OR v.status <> 'draft' OR v.tuition_status <> 'draft'
     OR v.resolution_id IS NOT NULL OR v.tuition_resolution_id IS NOT NULL
     OR v.outlook IS NULL OR v.ratification IS NOT NULL OR packet IS NULL
     OR (packet->'facts'->>'planFiscalYear')::integer IS DISTINCT FROM v.fiscal_year
     OR NOT EXISTS (SELECT FROM jsonb_array_elements(v.outlook->'years') y WHERE (y->>'fiscalYear')::integer = v.fiscal_year)
     OR NOT wf_facility_plan_tl(v.school_key) THEN RETURN false; END IF;
  IF rid IS NOT NULL THEN
    IF choice IS NOT NULL OR NOT EXISTS (
      SELECT FROM board_resolutions r JOIN wf_finance_packet_desk(v.school_key, bid) d ON d.board_id = r.board_id
        WHERE r.id = rid AND r.board_id = bid AND r.status = 'draft' AND d.can_prepare
          AND wf_board_role(bid) IN ('manage','edit')
    ) THEN RETURN false; END IF;
  ELSIF choice IS NULL OR voted IS NULL OR voted > current_date OR bid IS NOT NULL THEN
    RETURN false;
  ELSE
    -- The school may have a board here even when the actual vote was held offline.
    SELECT board_id INTO bid FROM wf_finance_packet_desk(v.school_key, NULL) WHERE can_prepare;
  END IF;
  UPDATE plan_versions SET status = 'proposed', tuition_status = 'proposed', scope = 'budget',
    board_id = bid, resolution_id = rid, tuition_resolution_id = rid, updated_at = now(),
    ratification = packet || jsonb_build_object('reviewedRevision', expected, 'submittedAt', now(), 'target', wf_plan_target(v.school_key))
    WHERE id = vid RETURNING * INTO v;
  IF rid IS NULL THEN PERFORM wf_plan_finish(v, choice, voted, note); END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION wf_plan_submit(uuid, integer, jsonb, uuid, uuid, text, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_plan_submit(uuid, integer, jsonb, uuid, uuid, text, date, text) TO wf_app;

-- The board service still checks roles, votes, date and minutes. Reflect
-- the vote now, in the same transaction, even if nobody opens Planning.
CREATE OR REPLACE FUNCTION wf_plan_resolution() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE v plan_versions;
BEGIN
  SELECT * INTO v FROM plan_versions WHERE resolution_id = OLD.id AND board_id = OLD.board_id AND ratification IS NOT NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.title, NEW.body, NEW.board_id) IS DISTINCT FROM (OLD.title, OLD.body, OLD.board_id) THEN
    RAISE EXCEPTION 'Withdraw the proposal in Planning before changing its text.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'draft' THEN
    IF TG_OP = 'UPDATE' AND NEW.status <> OLD.status THEN
      RAISE EXCEPTION 'This plan is a board record. Propose a revision in Planning.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status = 'draft' THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(v.school_key), v.fiscal_year);
  SELECT * INTO v FROM plan_versions WHERE resolution_id = OLD.id AND status = 'proposed'
    AND ratification IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' THEN
    UPDATE plan_versions SET status = 'draft', tuition_status = 'draft', updated_at = now(),
      board_id = NULL, resolution_id = NULL, tuition_resolution_id = NULL, ratification = NULL WHERE id = v.id;
  ELSE
    IF NEW.status = 'adopted' AND wf_plan_sync_target(v.school_key) IS DISTINCT FROM v.board_id THEN
      RAISE EXCEPTION 'Check the school link before ratifying this plan.' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM wf_plan_finish(v, CASE WHEN NEW.status = 'adopted' THEN 'approved' ELSE 'not_approved' END,
      coalesce(NEW.adopted_on, current_date), NULL);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION wf_plan_resolution() FROM PUBLIC;
DROP TRIGGER IF EXISTS board_resolution_plan ON board_resolutions;
CREATE TRIGGER board_resolution_plan AFTER UPDATE OR DELETE ON board_resolutions
  FOR EACH ROW EXECUTE FUNCTION wf_plan_resolution();

-- These rows include named positions and their pay. Use the same exact-school
-- role checks as the five-year worksheet. An officer reviews, teachers edit.
ALTER POLICY pv_select ON plan_versions USING (wf_plan_details(school_key));
ALTER POLICY pv_insert ON plan_versions WITH CHECK (
  created_by = wf_me() AND status = 'draft' AND tuition_status = 'draft' AND wf_facility_plan_tl(school_key));
ALTER POLICY pv_update ON plan_versions
  USING (status = 'draft' AND tuition_status IN ('draft','approved') AND wf_facility_plan_tl(school_key))
  WITH CHECK (status = 'draft' AND tuition_status IN ('draft','approved') AND wf_facility_plan_tl(school_key));
ALTER POLICY pv_delete ON plan_versions
  USING (status = 'draft' AND tuition_status = 'draft' AND wf_facility_plan_tl(school_key));
CREATE INDEX IF NOT EXISTS plan_resolution_lookup ON plan_versions (resolution_id) WHERE ratification IS NOT NULL;
