-- An optional pointer to the school. Never cache Planning or Staff data in the
-- shared project JSON. No automatic linking, even when school names match.
ALTER TABLE facilities_projects ADD COLUMN IF NOT EXISTS school_key text
  CHECK (school_key IS NULL OR length(btrim(school_key)) BETWEEN 1 AND 100);

-- Project ownership and current school membership are independent. Enforce
-- both here too. Prior practice projects already carry a creation event.
CREATE OR REPLACE FUNCTION wf_facilities_school_link() RETURNS trigger
LANGUAGE plpgsql SET search_path = platform, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.school_key IS NOT DISTINCT FROM OLD.school_key THEN RETURN NEW; END IF;
    IF OLD.school_key IS NOT NULL OR OLD.archived_at IS NOT NULL
       OR wf_facilities_role(OLD.id) IS DISTINCT FROM 'owner'
       OR EXISTS (SELECT FROM facilities_events e WHERE e.project_id = OLD.id
                   AND e.action = 'created' AND e.detail->>'sample' = 'true') THEN
      RAISE EXCEPTION 'Only an owner can link an active, unlinked school project';
    END IF;
  END IF;
  IF NEW.school_key IS NOT NULL AND NOT EXISTS
    (SELECT FROM wf_my_school_keys() k WHERE k = NEW.school_key) THEN
    RAISE EXCEPTION 'Permission denied for this school';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS facilities_school_link ON facilities_projects;
CREATE TRIGGER facilities_school_link BEFORE INSERT OR UPDATE OF school_key ON facilities_projects
  FOR EACH ROW EXECUTE FUNCTION wf_facilities_school_link();
