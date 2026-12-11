-- Board: a school's board of directors, run the Wildflower way. One board per school, with its people,
-- its year (the meetings and decisions Wildflower's guidance calls for), meetings from agenda to
-- approved minutes, a resolutions log, follow-ups and key documents.
-- Runs after 004 in the same transaction (search_path = platform, public). Safe to re-run. Adds tables only.
--
-- Who may do what is decided here, not in route code:
--   a board's people (by verified email) see it; their access is manage, edit or view;
--   manage changes the board's settings and its people; edit runs meetings, agendas, minutes,
--   resolutions, follow-ups and documents; view reads;
--   Foundation staff and MyWildflower administrators read a board only while it is shared with Wildflower;
--   approved minutes and adopted resolutions are locked: a correction is a new resolution or amended minutes;
--   starting a board needs the "board" beta switch; being invited to one does not;
--   a board's public page (for the school's website) is read by the server only, and shows only what the
--   board turned on: names, roles and terms, and optionally its meeting dates and approved minutes.

-- The App feedback button on /board files notes under "board".
ALTER TABLE app_feedback DROP CONSTRAINT IF EXISTS app_feedback_source_check;
ALTER TABLE app_feedback ADD CONSTRAINT app_feedback_source_check CHECK (source IN ('mywildflower', 'facilities', 'board'));

-- ---------- the beta switch ----------
INSERT INTO feature_flags (key, name, description) VALUES
  ('board', 'Board (/board)', 'The board tool at /board: board year, meetings, minutes, resolutions and board members.')
ON CONFLICT (key) DO NOTHING;

-- The MyWildflower user id this person signed in with, if any.
CREATE OR REPLACE FUNCTION wf_mw_user_id() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT CASE WHEN subject ~ '^[0-9]{1,9}$' THEN subject::integer END
  FROM platform_identities WHERE user_id = wf_me() AND provider = 'email' ORDER BY last_login_at DESC NULLS LAST LIMIT 1
$$;
REVOKE ALL ON FUNCTION wf_mw_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_mw_user_id() TO wf_app;

CREATE OR REPLACE FUNCTION wf_has_feature(k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT EXISTS (SELECT 1 FROM feature_flags f WHERE f.key = k AND f.enabled_for_everyone)
      OR EXISTS (SELECT 1 FROM feature_flag_members m WHERE m.flag_key = k AND m.mw_user_id = wf_mw_user_id())
$$;
REVOKE ALL ON FUNCTION wf_has_feature(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_has_feature(text) TO wf_app;

-- ---------- boards ----------
CREATE TABLE IF NOT EXISTS board_boards (
  id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                    text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  school_name             text        NOT NULL DEFAULT '' CHECK (length(school_name) <= 200),
  state                   text        CHECK (state IS NULL OR state ~ '^[A-Z]{2}$'),
  kind                    text        NOT NULL DEFAULT 'independent' CHECK (kind IN ('independent', 'charter')),
  stage                   text        NOT NULL DEFAULT 'open' CHECK (stage IN ('new', 'open')),
  first_school_year       integer     CHECK (first_school_year IS NULL OR first_school_year BETWEEN 2000 AND 2100),
  fiscal_year_start_month integer     NOT NULL DEFAULT 7 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  quorum_number           integer     CHECK (quorum_number IS NULL OR quorum_number BETWEEN 1 AND 50),
  notice_days             integer     NOT NULL DEFAULT 7 CHECK (notice_days BETWEEN 0 AND 60),
  term_years              integer     NOT NULL DEFAULT 2 CHECK (term_years BETWEEN 1 AND 6),
  min_directors           integer     NOT NULL DEFAULT 3 CHECK (min_directors BETWEEN 1 AND 50),
  max_directors           integer     CHECK (max_directors IS NULL OR max_directors BETWEEN 1 AND 50),
  written_consent         text        NOT NULL DEFAULT 'unanimous' CHECK (written_consent IN ('unanimous', 'majority', 'not_allowed')),
  open_meetings           boolean     NOT NULL DEFAULT false,
  role_description        text        NOT NULL DEFAULT 'traditional' CHECK (role_description IN ('traditional', 'teal', 'custom')),
  role_text               text        NOT NULL DEFAULT '' CHECK (length(role_text) <= 20000),
  acting_treasurer_id     uuid,
  agenda_template         jsonb       CHECK (agenda_template IS NULL OR (jsonb_typeof(agenda_template) = 'array' AND jsonb_array_length(agenda_template) <= 40)),
  plan_months             integer     NOT NULL DEFAULT 18 CHECK (plan_months BETWEEN 6 AND 36),
  time_zone               text        NOT NULL DEFAULT 'America/Chicago' CHECK (time_zone ~ '^[A-Za-z_]+(/[A-Za-z_+-]+){0,2}$'),
  video_link              text        CHECK (video_link IS NULL OR (video_link ~ '^https://[^\s]+$' AND length(video_link) <= 1000)),
  auto_invites            boolean     NOT NULL DEFAULT true,
  public_slug             text        UNIQUE CHECK (public_slug IS NULL OR public_slug ~ '^[a-z0-9][a-z0-9-]{2,60}$'),
  public_page             boolean     NOT NULL DEFAULT false,
  public_calendar         boolean     NOT NULL DEFAULT false,
  public_minutes          boolean     NOT NULL DEFAULT false,
  has_audit               boolean     NOT NULL DEFAULT false,
  has_loans               boolean     NOT NULL DEFAULT false,
  insurance_renewal_month integer     CHECK (insurance_renewal_month IS NULL OR insurance_renewal_month BETWEEN 1 AND 12),
  share_with_wildflower   boolean     NOT NULL DEFAULT false,
  creator_email           text        NOT NULL,
  creator_name            text,
  created_by              uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  archived_at             timestamptz
);

CREATE TABLE IF NOT EXISTS board_members (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id              uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  email                 text        NOT NULL CHECK (email = lower(btrim(email)) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name                  text        CHECK (name IS NULL OR length(name) <= 200),
  kind                  text        NOT NULL DEFAULT 'director' CHECK (kind IN ('director', 'teacher_leader', 'advisor')),
  voting                boolean     NOT NULL DEFAULT true,
  officer               text        CHECK (officer IS NULL OR officer IN ('chair', 'vice_chair', 'secretary', 'treasurer')),
  access                text        NOT NULL DEFAULT 'view' CHECK (access IN ('manage', 'edit', 'view')),
  status                text        NOT NULL DEFAULT 'active' CHECK (status IN ('prospect', 'invited', 'active', 'former')),
  term_start            date,
  term_end              date,
  skills                text[]      NOT NULL DEFAULT '{}',
  paid_staff            boolean     NOT NULL DEFAULT false,
  relative_of_tl        boolean     NOT NULL DEFAULT false,
  coi_disclosed_on      date,
  commitments_signed_on date,
  onboarding            text[]      NOT NULL DEFAULT '{}',
  notes                 text        NOT NULL DEFAULT '' CHECK (length(notes) <= 5000),
  role_note             text        NOT NULL DEFAULT '' CHECK (length(role_note) <= 5000),
  invited_at            timestamptz,
  joined_at             timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (board_id, email)
);
CREATE INDEX IF NOT EXISTS board_members_email ON board_members(email);

-- This person's access to a board: manage, edit, view, staff (read-only, shared boards), or null.
CREATE OR REPLACE FUNCTION wf_board_role(b uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT COALESCE(
    (SELECT CASE max(CASE m.access WHEN 'manage' THEN 3 WHEN 'edit' THEN 2 ELSE 1 END) WHEN 3 THEN 'manage' WHEN 2 THEN 'edit' WHEN 1 THEN 'view' END
       FROM board_members m WHERE m.board_id = b AND m.status IN ('invited', 'active') AND m.email IN (SELECT wf_my_emails())),
    (SELECT 'staff' FROM board_boards x WHERE x.id = b AND x.share_with_wildflower AND (wf_is_staff() OR wf_is_feedback_admin())))
$$;
REVOKE ALL ON FUNCTION wf_board_role(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_board_role(uuid) TO wf_app;
CREATE OR REPLACE FUNCTION wf_board_can_edit(b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT wf_board_role(b) IN ('manage', 'edit') $$;
CREATE OR REPLACE FUNCTION wf_board_can_manage(b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT wf_board_role(b) = 'manage' $$;
GRANT EXECUTE ON FUNCTION wf_board_can_edit(uuid), wf_board_can_manage(uuid) TO wf_app;

-- The person who starts a board joins it as its first manager (a teacher leader, not voting by default).
-- The app chooses the new board's id, because the row is only visible once this trigger has run.
CREATE OR REPLACE FUNCTION wf_board_after_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  INSERT INTO board_members(board_id, email, name, kind, voting, access, status, joined_at)
  VALUES (NEW.id, NEW.creator_email, NEW.creator_name, 'teacher_leader', false, 'manage', 'active', now());
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS board_boards_creator ON board_boards;
CREATE TRIGGER board_boards_creator AFTER INSERT ON board_boards FOR EACH ROW EXECUTE FUNCTION wf_board_after_insert();

-- A board always keeps at least one current manager.
CREATE OR REPLACE FUNCTION wf_board_keep_manager() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE b uuid := COALESCE(NEW.board_id, OLD.board_id);
BEGIN
  IF EXISTS (SELECT 1 FROM board_boards WHERE id = b) AND NOT EXISTS (
    SELECT 1 FROM board_members WHERE board_id = b AND access = 'manage' AND status IN ('invited', 'active')) THEN
    RAISE EXCEPTION 'A board needs at least one person who can manage it.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS board_members_keep_manager ON board_members;
CREATE CONSTRAINT TRIGGER board_members_keep_manager AFTER UPDATE OR DELETE ON board_members
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wf_board_keep_manager();

-- ---------- the year, meetings and decisions ----------
CREATE TABLE IF NOT EXISTS board_meetings (
  id                       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id                 uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  title                    text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  plan_key                 text,
  meets_on                 date        NOT NULL,
  start_time               text        CHECK (start_time IS NULL OR start_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  location                 text        NOT NULL DEFAULT '' CHECK (length(location) <= 500),
  video_link               text        CHECK (video_link IS NULL OR (video_link ~ '^https://[^\s]+$' AND length(video_link) <= 1000)),
  duration_minutes         integer     CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 15 AND 600),
  confirmed                boolean     NOT NULL DEFAULT false,
  invite_sequence          integer     NOT NULL DEFAULT 0,
  invites_sent_at          timestamptz,
  kind                     text        NOT NULL DEFAULT 'regular' CHECK (kind IN ('regular', 'special', 'annual')),
  status                   text        NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'held', 'cancelled')),
  topic                    text        NOT NULL DEFAULT '' CHECK (length(topic) <= 500),
  notice_sent_on           date,
  packet_sent_on           date,
  books_reconciled_through date,
  packet_links             jsonb       NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(packet_links) = 'array'),
  rsvp                     jsonb       NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(rsvp) = 'object'),
  attendance               jsonb       NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(attendance) = 'object'),
  guests                   text        NOT NULL DEFAULT '' CHECK (length(guests) <= 2000),
  raw_notes                text        NOT NULL DEFAULT '' CHECK (length(raw_notes) <= 300000),
  minutes                  text        NOT NULL DEFAULT '' CHECK (length(minutes) <= 100000),
  minutes_status           text        NOT NULL DEFAULT 'none' CHECK (minutes_status IN ('none', 'draft', 'approved')),
  minutes_approved_on      date,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_meetings_board ON board_meetings(board_id, meets_on);

CREATE TABLE IF NOT EXISTS board_agenda_items (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id    uuid        NOT NULL REFERENCES board_meetings(id) ON DELETE CASCADE,
  board_id      uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  position      integer     NOT NULL DEFAULT 0,
  section       text        NOT NULL DEFAULT 'discussion' CHECK (section IN ('opening', 'consent', 'report', 'discussion', 'decision', 'closing')),
  title         text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  minutes       integer     CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 600),
  presenter     text        NOT NULL DEFAULT '' CHECK (length(presenter) <= 200),
  notes         text        NOT NULL DEFAULT '' CHECK (length(notes) <= 20000),
  motion        text        NOT NULL DEFAULT '' CHECK (length(motion) <= 5000),
  closest       text        NOT NULL DEFAULT '' CHECK (length(closest) <= 500),
  source        text,
  outcome       text        CHECK (outcome IS NULL OR outcome IN ('approved', 'not_approved', 'tabled', 'discussed')),
  moved_by      text        NOT NULL DEFAULT '' CHECK (length(moved_by) <= 200),
  seconded_by   text        NOT NULL DEFAULT '' CHECK (length(seconded_by) <= 200),
  votes_yes     integer     CHECK (votes_yes IS NULL OR votes_yes BETWEEN 0 AND 50),
  votes_no      integer     CHECK (votes_no IS NULL OR votes_no BETWEEN 0 AND 50),
  votes_abstain integer     CHECK (votes_abstain IS NULL OR votes_abstain BETWEEN 0 AND 50),
  recused       text        NOT NULL DEFAULT '' CHECK (length(recused) <= 500),
  calendar_item_id uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_agenda_items_meeting ON board_agenda_items(meeting_id, position);

-- The board's year, made from Wildflower's calendar when a school year is planned; each line is done, open or skipped.
CREATE TABLE IF NOT EXISTS board_calendar_items (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  school_year integer     NOT NULL CHECK (school_year BETWEEN 2000 AND 2100),
  title       text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  kind        text        NOT NULL DEFAULT 'task' CHECK (kind IN ('decision', 'approval', 'review', 'report', 'task')),
  detail      text        NOT NULL DEFAULT '' CHECK (length(detail) <= 5000),
  source      text,
  due_on      date        NOT NULL,
  meeting_id  uuid        REFERENCES board_meetings(id) ON DELETE SET NULL,
  status      text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'skipped')),
  done_on     date,
  note        text        NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_calendar_items_board ON board_calendar_items(board_id, school_year, due_on);

CREATE TABLE IF NOT EXISTS board_resolutions (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id      uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  number        text        NOT NULL DEFAULT '' CHECK (length(number) <= 40),
  title         text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  body          text        NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 50000),
  template_key  text,
  method        text        NOT NULL DEFAULT 'meeting' CHECK (method IN ('meeting', 'written_consent')),
  meeting_id    uuid        REFERENCES board_meetings(id) ON DELETE SET NULL,
  status        text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'adopted', 'failed', 'rescinded')),
  adopted_on    date,
  votes_yes     integer     CHECK (votes_yes IS NULL OR votes_yes BETWEEN 0 AND 50),
  votes_no      integer     CHECK (votes_no IS NULL OR votes_no BETWEEN 0 AND 50),
  votes_abstain integer     CHECK (votes_abstain IS NULL OR votes_abstain BETWEEN 0 AND 50),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'adopted' OR adopted_on IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS board_resolutions_board ON board_resolutions(board_id, created_at);

CREATE TABLE IF NOT EXISTS board_action_items (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  meeting_id  uuid        REFERENCES board_meetings(id) ON DELETE SET NULL,
  title       text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 500),
  owner       text        NOT NULL DEFAULT '' CHECK (length(owner) <= 200),
  due_on      date,
  done_on     date,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_action_items_board ON board_action_items(board_id, done_on, due_on);

-- Documents are links (Google Drive and the like), never uploaded files.
CREATE TABLE IF NOT EXISTS board_documents (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id      uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  kind          text        NOT NULL DEFAULT 'other' CHECK (kind IN ('articles', 'bylaws', 'irs_letter', 'membership_agreement', 'policy', 'budget', 'minutes', 'handbook', 'other')),
  title         text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  url           text        NOT NULL CHECK (url ~ '^https://[^\s]+$' AND length(url) <= 2000),
  policy_key    text,
  adopted_on    date,
  review_on     date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_documents_board ON board_documents(board_id, kind);

-- What changed, by whom, and whether through the web app or Claude. Written by the server only.
CREATE TABLE IF NOT EXISTS board_events (
  id         bigserial   PRIMARY KEY,
  board_id   uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  user_id    uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  who        text        NOT NULL,
  source     text        NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'claude')),
  action     text        NOT NULL,
  detail     jsonb,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_events_board ON board_events(board_id, at DESC);

-- Emailed sign-in links for board members. Only the hash is kept. Server only: no grants.
CREATE TABLE IF NOT EXISTS board_sign_in_tokens (
  hash       text        PRIMARY KEY,
  email      text        NOT NULL,
  board_id   uuid        REFERENCES board_boards(id) ON DELETE CASCADE,
  purpose    text        NOT NULL CHECK (purpose IN ('invite', 'sign_in')),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS board_sign_in_tokens_email ON board_sign_in_tokens(email, created_at);

-- ---------- timestamps and locks ----------
CREATE OR REPLACE FUNCTION wf_board_touch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['board_boards', 'board_members', 'board_meetings', 'board_agenda_items', 'board_calendar_items', 'board_resolutions', 'board_action_items', 'board_documents'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_touch', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION wf_board_touch()', t || '_touch', t);
  END LOOP;
END $$;

-- Approved minutes are the legal record: once approved, the minutes, attendance and decisions stay as they are.
-- Only a manager can take approval back (to correct a mistake), and that is logged.
CREATE OR REPLACE FUNCTION wf_board_meeting_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.minutes_status = 'approved' THEN
    IF NEW.minutes_status = 'approved' AND (NEW.minutes IS DISTINCT FROM OLD.minutes OR NEW.attendance IS DISTINCT FROM OLD.attendance
        OR NEW.meets_on IS DISTINCT FROM OLD.meets_on OR NEW.status IS DISTINCT FROM OLD.status) THEN
      RAISE EXCEPTION 'These minutes are approved and locked.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.minutes_status <> 'approved' AND current_user = 'wf_app' AND NOT wf_board_can_manage(OLD.board_id) THEN
      RAISE EXCEPTION 'Only a board manager can reopen approved minutes.' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  IF NEW.minutes_status = 'approved' AND OLD.minutes_status <> 'approved' THEN
    IF btrim(NEW.minutes) = '' THEN RAISE EXCEPTION 'Write the minutes before approving them.' USING ERRCODE = 'check_violation'; END IF;
    NEW.minutes_approved_on := COALESCE(NEW.minutes_approved_on, current_date);
  ELSIF NEW.minutes_status <> 'approved' THEN
    NEW.minutes_approved_on := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS board_meetings_lock ON board_meetings;
CREATE TRIGGER board_meetings_lock BEFORE UPDATE ON board_meetings FOR EACH ROW EXECUTE FUNCTION wf_board_meeting_lock();

CREATE OR REPLACE FUNCTION wf_board_agenda_lock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE m uuid := COALESCE(NEW.meeting_id, OLD.meeting_id);
BEGIN
  IF EXISTS (SELECT 1 FROM board_meetings WHERE id = m AND minutes_status = 'approved') THEN
    RAISE EXCEPTION 'This meeting''s minutes are approved, so its agenda and votes are locked.' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  -- An item always belongs to its meeting's board.
  NEW.board_id := (SELECT board_id FROM board_meetings WHERE id = NEW.meeting_id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS board_agenda_items_lock ON board_agenda_items;
CREATE TRIGGER board_agenda_items_lock BEFORE INSERT OR UPDATE OR DELETE ON board_agenda_items FOR EACH ROW EXECUTE FUNCTION wf_board_agenda_lock();

-- An adopted resolution is not edited; it is rescinded or amended by a new one.
CREATE OR REPLACE FUNCTION wf_board_resolution_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Removing a whole board (the server, never a person) takes its resolutions with it.
    IF OLD.status <> 'draft' AND current_user = 'wf_app' THEN RAISE EXCEPTION 'Only a draft resolution can be deleted.' USING ERRCODE = 'check_violation'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'adopted' AND (NEW.body IS DISTINCT FROM OLD.body OR NEW.title IS DISTINCT FROM OLD.title
      OR NEW.adopted_on IS DISTINCT FROM OLD.adopted_on OR NEW.status NOT IN ('adopted', 'rescinded')) THEN
    RAISE EXCEPTION 'This resolution was adopted and is locked. Rescind it, or adopt a new one that amends it.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('failed', 'rescinded') AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'This resolution is closed.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS board_resolutions_lock ON board_resolutions;
CREATE TRIGGER board_resolutions_lock BEFORE UPDATE OR DELETE ON board_resolutions FOR EACH ROW EXECUTE FUNCTION wf_board_resolution_lock();

-- Things that belong to a meeting must belong to the same board.
CREATE OR REPLACE FUNCTION wf_board_same_board() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF NEW.meeting_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM board_meetings WHERE id = NEW.meeting_id AND board_id = NEW.board_id) THEN
    RAISE EXCEPTION 'That meeting belongs to another board.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['board_calendar_items', 'board_resolutions', 'board_action_items'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_same_board', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION wf_board_same_board()', t || '_same_board', t);
  END LOOP;
END $$;

-- ---------- row-level security ----------
ALTER TABLE board_boards ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_agenda_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_calendar_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_resolutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_action_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE board_sign_in_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bb_select ON board_boards;
DROP POLICY IF EXISTS bb_insert ON board_boards;
DROP POLICY IF EXISTS bb_update ON board_boards;
CREATE POLICY bb_select ON board_boards FOR SELECT TO wf_app USING (wf_board_role(id) IS NOT NULL);
CREATE POLICY bb_insert ON board_boards FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND wf_has_feature('board') AND creator_email IN (SELECT wf_my_emails()));
CREATE POLICY bb_update ON board_boards FOR UPDATE TO wf_app USING (wf_board_can_manage(id)) WITH CHECK (wf_board_can_manage(id));

DROP POLICY IF EXISTS bm_select ON board_members;
DROP POLICY IF EXISTS bm_write ON board_members;
CREATE POLICY bm_select ON board_members FOR SELECT TO wf_app USING (wf_board_role(board_id) IS NOT NULL);
CREATE POLICY bm_write  ON board_members FOR ALL    TO wf_app USING (wf_board_can_manage(board_id)) WITH CHECK (wf_board_can_manage(board_id));

-- Meetings and everything hanging off them: read by anyone on the board, changed by edit and manage.
DO $$ DECLARE t text; p text; BEGIN
  FOREACH t IN ARRAY ARRAY['board_meetings', 'board_agenda_items', 'board_calendar_items', 'board_resolutions', 'board_action_items', 'board_documents'] LOOP
    p := replace(t, 'board_', 'b_');
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', p || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', p || '_write', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO wf_app USING (wf_board_role(board_id) IS NOT NULL)', p || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO wf_app USING (wf_board_can_edit(board_id)) WITH CHECK (wf_board_can_edit(board_id))', p || '_write', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS be_select ON board_events;
DROP POLICY IF EXISTS be_insert ON board_events;
CREATE POLICY be_select ON board_events FOR SELECT TO wf_app USING (wf_board_role(board_id) IS NOT NULL);
CREATE POLICY be_insert ON board_events FOR INSERT TO wf_app WITH CHECK (user_id = wf_me() AND wf_board_role(board_id) IS NOT NULL);

-- A board member keeps their own onboarding, disclosure and commitments up to date, whatever their access.
CREATE OR REPLACE FUNCTION wf_board_update_me(b uuid, p_onboarding text[], p_coi date, p_commitments date) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE n integer;
BEGIN
  UPDATE board_members SET
    onboarding = COALESCE(p_onboarding, onboarding),
    coi_disclosed_on = COALESCE(p_coi, coi_disclosed_on),
    commitments_signed_on = COALESCE(p_commitments, commitments_signed_on)
  WHERE board_id = b AND status IN ('invited', 'active') AND email IN (SELECT wf_my_emails());
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION wf_board_update_me(uuid, text[], date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_board_update_me(uuid, text[], date, date) TO wf_app;

-- A board member says whether they plan to come (yes, no, maybe), whatever their access.
CREATE OR REPLACE FUNCTION wf_board_rsvp(p_meeting uuid, p_answer text, p_note text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE mid uuid;
BEGIN
  IF p_answer NOT IN ('yes', 'no', 'maybe') OR length(coalesce(p_note, '')) > 500 THEN
    RAISE EXCEPTION 'Answer yes, no or maybe.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT m.id INTO mid FROM board_members m JOIN board_meetings x ON x.board_id = m.board_id
    WHERE x.id = p_meeting AND x.status = 'planned' AND m.status IN ('invited', 'active') AND m.email IN (SELECT wf_my_emails())
    ORDER BY m.voting DESC LIMIT 1;
  IF mid IS NULL THEN RETURN NULL; END IF;
  UPDATE board_meetings SET rsvp = rsvp || jsonb_build_object(mid::text, jsonb_build_object('answer', p_answer, 'note', coalesce(p_note, ''), 'at', now()))
    WHERE id = p_meeting;
  RETURN mid::text;
END $$;
REVOKE ALL ON FUNCTION wf_board_rsvp(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_board_rsvp(uuid, text, text) TO wf_app;

REVOKE ALL ON board_boards, board_members, board_meetings, board_agenda_items, board_calendar_items, board_resolutions,
  board_action_items, board_documents, board_events, board_sign_in_tokens FROM wf_app;
GRANT SELECT ON board_boards TO wf_app;
GRANT INSERT (id, name, school_name, state, kind, stage, first_school_year, fiscal_year_start_month, quorum_number, notice_days, term_years,
  min_directors, max_directors, written_consent, open_meetings, role_description, role_text, acting_treasurer_id, agenda_template, plan_months, time_zone, video_link, auto_invites,
  has_audit, has_loans, insurance_renewal_month, share_with_wildflower, public_slug, public_page, public_calendar, public_minutes,
  creator_email, creator_name, created_by) ON board_boards TO wf_app;
GRANT UPDATE (name, school_name, state, kind, stage, first_school_year, fiscal_year_start_month, quorum_number, notice_days, term_years,
  min_directors, max_directors, written_consent, open_meetings, role_description, role_text, acting_treasurer_id, agenda_template, plan_months, time_zone, video_link, auto_invites,
  has_audit, has_loans, insurance_renewal_month, share_with_wildflower, public_slug, public_page, public_calendar, public_minutes, archived_at) ON board_boards TO wf_app;
GRANT SELECT, INSERT, DELETE ON board_members TO wf_app;
GRANT UPDATE (name, kind, voting, officer, access, status, term_start, term_end, skills, paid_staff, relative_of_tl, coi_disclosed_on,
  commitments_signed_on, onboarding, notes, role_note, invited_at, joined_at) ON board_members TO wf_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON board_meetings, board_agenda_items, board_calendar_items, board_resolutions, board_action_items, board_documents TO wf_app;
GRANT SELECT, INSERT ON board_events TO wf_app;
GRANT USAGE ON SEQUENCE board_events_id_seq TO wf_app;
