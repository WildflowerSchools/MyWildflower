-- Support@: a school asks Wildflower for help, and the request is tracked until it is done.
-- One request belongs to one MyWildflower school (its external id, the one in /school/:id). Everyone
-- at that school can see it and add to it; Wildflower's support team works the queue. Each topic has
-- an owner (an email address, set by administrators), who is told about new requests on that topic.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what is decided here, not in route code:
--   a person at a school (a current relationship to it in MyWildflower) opens requests for it and
--   sees, replies to and closes that school's requests;
--   the support team (Wildflower staff, MyWildflower administrators, program staff) sees every request,
--   replies, writes internal notes, changes status and assigns;
--   internal notes are never shown to the school;
--   only MyWildflower administrators change who owns each topic.

CREATE TABLE IF NOT EXISTS support_requests (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  number           bigserial   UNIQUE,
  school_key       text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  school_name      text        CHECK (length(school_name) <= 300),
  created_by       uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  requester_email  text        NOT NULL,
  requester_name   text        CHECK (length(requester_name) <= 300),
  topic            text        NOT NULL CHECK (topic IN ('finance', 'enrollment', 'facilities', 'compliance', 'people', 'board', 'technology', 'startup', 'other')),
  title            text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  body             text        NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 20000),
  page_path        text        CHECK (length(page_path) <= 2000),
  status           text        NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'waiting_on_school', 'done')),
  assigned_email   text        CHECK (assigned_email IS NULL OR (length(assigned_email) <= 320 AND assigned_email LIKE '%@%')),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  done_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_requests_queue ON support_requests(status, last_activity_at DESC);
CREATE INDEX IF NOT EXISTS support_requests_school ON support_requests(school_key, last_activity_at DESC);

CREATE TABLE IF NOT EXISTS support_messages (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id   uuid        NOT NULL REFERENCES support_requests(id) ON DELETE CASCADE,
  created_by   uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  author_email text        NOT NULL,
  author_name  text        CHECK (length(author_name) <= 300),
  from_team    boolean     NOT NULL DEFAULT false,
  internal     boolean     NOT NULL DEFAULT false,
  body         text        NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 20000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_messages_request ON support_messages(request_id, created_at);

-- Who owns each topic: told about new requests, and the default person to assign. 'default' covers any
-- topic without its own owner.
CREATE TABLE IF NOT EXISTS support_owners (
  topic      text        PRIMARY KEY CHECK (topic IN ('default', 'finance', 'enrollment', 'facilities', 'compliance', 'people', 'board', 'technology', 'startup', 'other')),
  email      text        NOT NULL CHECK (length(email) <= 320 AND email LIKE '%@%'),
  name       text        CHECK (length(name) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The MyWildflower schools the signed-in person currently belongs to (external ids). plpgsql so this
-- file still runs in a database without the mywildflower schema (the list is then empty).
CREATE OR REPLACE FUNCTION wf_my_school_keys() RETURNS SETOF text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF wf_mw_user_id() IS NULL OR to_regclass('mywildflower.school_relationships') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE
    'SELECT DISTINCT s.external_identifier::text
       FROM mywildflower.users u
       JOIN mywildflower.school_relationships sr ON sr.person_id = u.person_id AND sr.deleted_at IS NULL
            AND (sr.end_date IS NULL OR sr.end_date >= current_date)
       JOIN mywildflower.schools s ON s.id = sr.school_id AND s.deleted_at IS NULL
      WHERE u.id = $1 AND u.deleted_at IS NULL AND s.external_identifier IS NOT NULL'
    USING wf_mw_user_id();
END $$;
REVOKE ALL ON FUNCTION wf_my_school_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_my_school_keys() TO wf_app;

-- The support team: Wildflower staff (Google), MyWildflower administrators and program staff.
CREATE OR REPLACE FUNCTION wf_is_support_team() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT wf_is_staff() OR wf_is_feedback_admin() OR wf_is_program_staff()
$$;
REVOKE ALL ON FUNCTION wf_is_support_team() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_is_support_team() TO wf_app;

CREATE OR REPLACE FUNCTION wf_can_see_support_request(r uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT wf_is_support_team() OR EXISTS (
    SELECT 1 FROM support_requests x WHERE x.id = r AND (x.created_by = wf_me() OR x.school_key IN (SELECT wf_my_school_keys())))
$$;
REVOKE ALL ON FUNCTION wf_can_see_support_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_can_see_support_request(uuid) TO wf_app;

-- A school can only mark its request done (or reopen it); status otherwise, and assignment, are the team's.
-- Timestamps are kept by the database.
CREATE OR REPLACE FUNCTION wf_support_before_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT wf_is_support_team() AND coalesce(current_setting('app.support_reply', true), '') <> '1' THEN
    IF NEW.assigned_email IS DISTINCT FROM OLD.assigned_email THEN
      RAISE EXCEPTION 'Only the support team assigns requests.' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (NEW.status = 'done' OR (OLD.status = 'done' AND NEW.status = 'new')) THEN
      RAISE EXCEPTION 'A school can mark its request done or reopen it.' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  NEW.updated_at := now();
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.assigned_email IS DISTINCT FROM OLD.assigned_email THEN NEW.last_activity_at := now(); END IF;
  IF NEW.status = 'done' AND OLD.status <> 'done' THEN NEW.done_at := now();
  ELSIF NEW.status <> 'done' THEN NEW.done_at := NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS support_requests_touch ON support_requests;
CREATE TRIGGER support_requests_touch BEFORE UPDATE ON support_requests FOR EACH ROW EXECUTE FUNCTION wf_support_before_update();

-- Who wrote a message is recorded by the database; only the team writes internal notes. A school's reply
-- to a request waiting on it (or done) puts it back in the team's queue.
CREATE OR REPLACE FUNCTION wf_support_message_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.from_team := wf_is_support_team();
  IF NEW.internal AND NOT NEW.from_team THEN
    RAISE EXCEPTION 'Only the support team writes internal notes.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS support_messages_author ON support_messages;
CREATE TRIGGER support_messages_author BEFORE INSERT ON support_messages FOR EACH ROW EXECUTE FUNCTION wf_support_message_before_insert();

CREATE OR REPLACE FUNCTION wf_support_message_after_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF NOT NEW.internal THEN
    -- Marks this update as the database's own (a school's reply reopening its request), not the school's.
    PERFORM set_config('app.support_reply', '1', true);
    UPDATE support_requests SET last_activity_at = now(),
      status = CASE WHEN NOT NEW.from_team AND status IN ('waiting_on_school', 'done') THEN 'in_progress' ELSE status END
    WHERE id = NEW.request_id;
    PERFORM set_config('app.support_reply', '', true);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS support_messages_activity ON support_messages;
CREATE TRIGGER support_messages_activity AFTER INSERT ON support_messages FOR EACH ROW EXECUTE FUNCTION wf_support_message_after_insert();

CREATE OR REPLACE FUNCTION wf_support_owners_touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS support_owners_touch ON support_owners;
CREATE TRIGGER support_owners_touch BEFORE INSERT OR UPDATE ON support_owners FOR EACH ROW EXECUTE FUNCTION wf_support_owners_touch();

ALTER TABLE support_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sr_insert ON support_requests;
DROP POLICY IF EXISTS sr_select ON support_requests;
DROP POLICY IF EXISTS sr_update ON support_requests;
CREATE POLICY sr_insert ON support_requests FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND status = 'new' AND assigned_email IS NULL
    AND lower(requester_email) IN (SELECT wf_my_emails())
    AND (school_key IN (SELECT wf_my_school_keys()) OR wf_is_support_team()));
CREATE POLICY sr_select ON support_requests FOR SELECT TO wf_app
  USING (wf_is_support_team() OR created_by = wf_me() OR school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY sr_update ON support_requests FOR UPDATE TO wf_app
  USING (wf_is_support_team() OR created_by = wf_me() OR school_key IN (SELECT wf_my_school_keys()))
  WITH CHECK (wf_is_support_team() OR created_by = wf_me() OR school_key IN (SELECT wf_my_school_keys()));

ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sm_insert ON support_messages;
DROP POLICY IF EXISTS sm_select ON support_messages;
CREATE POLICY sm_insert ON support_messages FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND lower(author_email) IN (SELECT wf_my_emails()) AND wf_can_see_support_request(request_id));
CREATE POLICY sm_select ON support_messages FOR SELECT TO wf_app
  USING (wf_can_see_support_request(request_id) AND (NOT internal OR wf_is_support_team()));

ALTER TABLE support_owners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS so_select ON support_owners;
DROP POLICY IF EXISTS so_write ON support_owners;
CREATE POLICY so_select ON support_owners FOR SELECT TO wf_app USING (wf_is_support_team());
CREATE POLICY so_write ON support_owners FOR ALL TO wf_app USING (wf_is_feedback_admin()) WITH CHECK (wf_is_feedback_admin());

REVOKE ALL ON support_requests, support_messages, support_owners FROM wf_app;
GRANT SELECT ON support_requests, support_messages, support_owners TO wf_app;
GRANT INSERT (school_key, school_name, created_by, requester_email, requester_name, topic, title, body, page_path) ON support_requests TO wf_app;
GRANT UPDATE (status, assigned_email) ON support_requests TO wf_app;
GRANT USAGE ON SEQUENCE support_requests_number_seq TO wf_app;
GRANT INSERT (request_id, created_by, author_email, author_name, internal, body) ON support_messages TO wf_app;
GRANT INSERT, UPDATE, DELETE ON support_owners TO wf_app;
