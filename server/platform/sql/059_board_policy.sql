-- Keep the exact link and policy name associated with the vote, even if the document list changes.
ALTER TABLE platform.board_resolutions ADD COLUMN IF NOT EXISTS policy_url text;
ALTER TABLE platform.board_resolutions ADD COLUMN IF NOT EXISTS policy_key text;
ALTER TABLE platform.board_resolutions ADD COLUMN IF NOT EXISTS policy_title text;

CREATE OR REPLACE FUNCTION platform.wf_lock_policy_motion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.policy_url, NEW.policy_key, NEW.policy_title) IS DISTINCT FROM (OLD.policy_url, OLD.policy_key, OLD.policy_title)
     OR (OLD.policy_url IS NOT NULL AND (NEW.title, NEW.body, NEW.template_key, NEW.board_id)
         IS DISTINCT FROM (OLD.title, OLD.body, OLD.template_key, OLD.board_id)) THEN
    RAISE EXCEPTION 'The policy and resolution text are locked. Draft a new resolution to change them.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER lock_policy_motion BEFORE UPDATE ON platform.board_resolutions
  FOR EACH ROW EXECUTE FUNCTION platform.wf_lock_policy_motion();

-- Board members can identify a submitted plan without reading private Planning inputs.
CREATE OR REPLACE FUNCTION platform.wf_board_plan_vote(b uuid, rid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT platform.wf_board_role(b) IS NOT NULL AND EXISTS (
    SELECT FROM platform.plan_versions v WHERE v.board_id=b AND v.resolution_id=rid AND v.ratification IS NOT NULL
  )
$$;
REVOKE ALL ON FUNCTION platform.wf_board_plan_vote(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.wf_board_plan_vote(uuid,uuid) TO wf_app;
