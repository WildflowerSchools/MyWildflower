-- Three append-only records. Correcting an update creates another revision.
-- No report, private note or URL goes into the meeting's packet_links or minutes.
CREATE TABLE IF NOT EXISTS finance_board_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES board_boards(id) ON UPDATE CASCADE ON DELETE CASCADE,
  school_key text NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  period text NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  revision integer NOT NULL CHECK (revision > 0),
  summary jsonb NOT NULL CHECK (jsonb_typeof(summary) = 'object' AND summary ? 'period'
    AND summary->>'period' = period AND pg_column_size(summary) < 200000),
  supporting jsonb NOT NULL CHECK (jsonb_typeof(supporting) = 'object' AND pg_column_size(supporting) < 64000),
  source text NOT NULL CHECK (source IN ('web', 'claude')),
  prepared_by uuid NOT NULL DEFAULT wf_me(),
  prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (board_id, period, revision)
);

CREATE TABLE IF NOT EXISTS finance_board_reviews (
  revision_id uuid PRIMARY KEY REFERENCES finance_board_revisions(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('review', 'return')),
  bank boolean NOT NULL,
  register boolean NOT NULL,
  payroll boolean NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  reviewer_id uuid NOT NULL,
  reviewer_role text NOT NULL CHECK (reviewer_role IN ('named', 'acting', 'chair')),
  source text NOT NULL CHECK (source IN ('web', 'claude')),
  reviewed_by uuid NOT NULL DEFAULT wf_me(),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (CASE WHEN decision = 'review' THEN bank AND register AND payroll ELSE btrim(note) <> '' END)
);

CREATE TABLE IF NOT EXISTS finance_board_attachments (
  revision_id uuid PRIMARY KEY REFERENCES finance_board_revisions(id) ON DELETE CASCADE,
  -- Keep the receipt if the board removes the meeting. A replacement meeting
  -- cannot inherit the receipt, even if a deleted meeting id is reused.
  meeting_id uuid NOT NULL,
  meeting_created_at timestamptz NOT NULL,
  source text NOT NULL CHECK (source IN ('web', 'claude')),
  attached_by uuid NOT NULL DEFAULT wf_me(),
  attached_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS finance_board_attachments_meeting ON finance_board_attachments(meeting_id);

-- Only current terms and verified sign-ins count. Generic board and support
-- privileges also cover invitees and staff, so they are insufficient here.
-- Use the existing school's exact Field Guide id in both directions.
CREATE OR REPLACE FUNCTION wf_finance_packet_access(k text, b uuid)
RETURNS TABLE (school_key text, board_id uuid, can_prepare boolean, can_review boolean,
               is_chair boolean, reviewer_role text, reviewer_id uuid, is_member boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF (k IS NULL AND b IS NULL) OR wf_me() IS NULL OR NOT EXISTS (
    SELECT FROM pg_attribute WHERE attrelid = to_regclass('mywildflower.schools') AND attname = 'fg_school_id' AND NOT attisdropped
  ) THEN RETURN; END IF;
  RETURN QUERY
    WITH school AS (
      SELECT s.external_identifier::text AS key, x.id, x.acting_treasurer_id
        FROM mywildflower.schools s
        JOIN board_boards x ON x.id = s.fg_school_id
       WHERE x.archived_at IS NULL AND x.fg_school_id = x.id AND s.deleted_at IS NULL
         AND s.external_identifier IS NOT NULL
         AND (b IS NULL OR x.id = b) AND (k IS NULL OR s.external_identifier::text = k)
         AND NOT EXISTS (SELECT FROM mywildflower.schools other WHERE other.deleted_at IS NULL AND other.id <> s.id
               AND (other.external_identifier = s.external_identifier OR other.fg_school_id = x.id))
    ), members AS (
      SELECT m.id, m.officer, m.board_id, m.created_at,
             EXISTS (SELECT FROM platform_identities i WHERE i.user_id = wf_me() AND i.email_verified AND i.email = m.email) AS mine
        FROM board_members m JOIN school s ON s.id = m.board_id
       WHERE m.status = 'active' AND (m.term_start IS NULL OR m.term_start <= current_date)
         AND (m.term_end IS NULL OR m.term_end >= current_date)
    ), reviewer AS (
      -- Same order as treasurerOf in shared/board/checks.ts.
      SELECT m.id, m.mine,
             CASE WHEN m.officer = 'treasurer' THEN 'named' WHEN m.id = s.acting_treasurer_id THEN 'acting' ELSE 'chair' END AS role
        FROM members m JOIN school s ON m.board_id = s.id
       WHERE m.officer IN ('treasurer','chair') OR m.id = s.acting_treasurer_id
       ORDER BY CASE WHEN m.officer = 'treasurer' THEN 1 WHEN m.id = s.acting_treasurer_id THEN 2 ELSE 3 END, m.created_at, m.id
       LIMIT 1
    )
    SELECT s.key, s.id, wf_facility_plan_tl(s.key), coalesce(r.mine, false),
           EXISTS (SELECT FROM members m WHERE m.mine AND m.officer = 'chair'),
           r.role, r.id, EXISTS (SELECT FROM members m WHERE m.mine)
      FROM school s LEFT JOIN reviewer r ON true;
END $$;
REVOKE ALL ON FUNCTION wf_finance_packet_access(text, uuid) FROM PUBLIC;

-- Only the teacher leaders, current reviewer and current chair see the desk.
CREATE OR REPLACE FUNCTION wf_finance_packet_desk(k text, b uuid)
RETURNS TABLE (school_key text, board_id uuid, can_prepare boolean, can_review boolean,
               is_chair boolean, reviewer_role text, reviewer_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT school_key, board_id, can_prepare, can_review, is_chair, reviewer_role, reviewer_id
    FROM wf_finance_packet_access(k, b) WHERE can_prepare OR can_review OR is_chair
$$;
REVOKE ALL ON FUNCTION wf_finance_packet_desk(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_finance_packet_desk(text, uuid) TO wf_app;

-- An exact-school teacher leader can choose a meeting without broader access
-- to the calendar, guest list, invitation details, notes, or minutes.
CREATE OR REPLACE FUNCTION wf_finance_packet_meetings(b uuid)
RETURNS TABLE (id uuid, title text, meets_on date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT m.id, m.title, m.meets_on FROM board_meetings m
   WHERE m.board_id = b AND m.archived_at IS NULL AND m.status = 'planned' AND m.minutes_status <> 'approved'
     AND EXISTS (SELECT FROM wf_finance_packet_desk(NULL, b) d WHERE d.can_prepare)
   ORDER BY m.meets_on, m.id
$$;
REVOKE ALL ON FUNCTION wf_finance_packet_meetings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_finance_packet_meetings(uuid) TO wf_app;

-- Recheck the reviewer both when offering attachment and at the write.
-- A change of reviewer or loss of verified identity calls for a fresh review.
CREATE OR REPLACE FUNCTION wf_finance_review_current(rid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT EXISTS (
    SELECT FROM finance_board_reviews v JOIN finance_board_revisions r ON r.id = v.revision_id
      JOIN board_members m ON m.id = v.reviewer_id
      JOIN platform_identities i ON i.user_id = v.reviewed_by AND i.email_verified AND i.email = m.email
      JOIN LATERAL wf_finance_packet_desk(r.school_key, r.board_id) d
        ON d.reviewer_id = v.reviewer_id AND d.reviewer_role = v.reviewer_role
     WHERE v.revision_id = rid AND v.decision = 'review' AND d.can_prepare
  )
$$;
REVOKE ALL ON FUNCTION wf_finance_review_current(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_finance_review_current(uuid) TO wf_app;

-- Every transition is an insert. Serialize against the same board, check the
-- latest revision in that period, and derive identities inside the database.
CREATE OR REPLACE FUNCTION wf_finance_packet_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE
  r finance_board_revisions%ROWTYPE;
  d record;
  latest integer;
BEGIN
  IF TG_TABLE_NAME = 'finance_board_revisions' THEN
    r := NEW;
  ELSE
    SELECT * INTO r FROM finance_board_revisions WHERE id = NEW.revision_id;
  END IF;
  IF NOT EXISTS (SELECT FROM wf_finance_packet_desk(r.school_key, r.board_id)) THEN
    RAISE EXCEPTION 'This financial update is unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM FROM board_boards WHERE id = r.board_id FOR UPDATE;
  SELECT * INTO d FROM wf_finance_packet_desk(r.school_key, r.board_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This financial update is unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(max(revision),0) INTO latest FROM finance_board_revisions
   WHERE board_id = r.board_id AND period = r.period;
  IF TG_TABLE_NAME = 'finance_board_revisions' THEN
    IF NOT d.can_prepare THEN RAISE EXCEPTION 'Only teacher leaders prepare updates' USING ERRCODE = '42501'; END IF;
    IF r.revision <> latest + 1 THEN
      RAISE EXCEPTION 'An update already exists for this revision' USING ERRCODE = '40001';
    END IF;
    RETURN NEW;
  END IF;
  IF r.revision <> latest THEN
    RAISE EXCEPTION 'A newer revision is available' USING ERRCODE = '40001';
  END IF;
  IF TG_TABLE_NAME = 'finance_board_reviews' THEN
    IF NOT d.can_review OR wf_me() = r.prepared_by OR EXISTS (
      SELECT FROM board_members m JOIN platform_identities i ON i.email = m.email AND i.email_verified
       WHERE m.id = d.reviewer_id AND i.user_id = r.prepared_by
    ) THEN
      RAISE EXCEPTION 'An independent current treasurer must review this revision' USING ERRCODE = '42501';
    END IF;
    NEW.reviewer_id := d.reviewer_id;
    NEW.reviewer_role := d.reviewer_role;
    RETURN NEW;
  END IF;
  IF NOT d.can_prepare THEN RAISE EXCEPTION 'Only teacher leaders attach updates' USING ERRCODE = '42501'; END IF;
  IF NOT wf_finance_review_current(r.id) THEN
    RAISE EXCEPTION 'The current treasurer has not reviewed this revision' USING ERRCODE = '40001';
  END IF;
  SELECT m.created_at INTO NEW.meeting_created_at FROM board_meetings m
   WHERE m.id = NEW.meeting_id AND m.board_id = r.board_id AND m.archived_at IS NULL
     AND m.status = 'planned' AND m.minutes_status <> 'approved' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a current meeting on this board' USING ERRCODE = '40001'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION wf_finance_packet_transition() FROM PUBLIC;

-- Table reads are private. INSERT policies constrain the acting user, and the
-- trigger above also checks the current role, board, meeting and revision.
ALTER TABLE finance_board_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_board_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_board_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_updates_read ON finance_board_revisions;
CREATE POLICY financial_updates_read ON finance_board_revisions FOR SELECT TO wf_app
  USING (EXISTS (SELECT FROM wf_finance_packet_desk(school_key, board_id)));
DROP POLICY IF EXISTS financial_reviews_read ON finance_board_reviews;
CREATE POLICY financial_reviews_read ON finance_board_reviews FOR SELECT TO wf_app
  USING (EXISTS (SELECT FROM finance_board_revisions r WHERE r.id = revision_id));
DROP POLICY IF EXISTS financial_attachments_read ON finance_board_attachments;
CREATE POLICY financial_attachments_read ON finance_board_attachments FOR SELECT TO wf_app
  USING (EXISTS (SELECT FROM finance_board_revisions r WHERE r.id = revision_id));
DROP POLICY IF EXISTS financial_updates_create ON finance_board_revisions;
CREATE POLICY financial_updates_create ON finance_board_revisions FOR INSERT TO wf_app
  WITH CHECK (prepared_by = wf_me());
DROP POLICY IF EXISTS financial_reviews_create ON finance_board_reviews;
CREATE POLICY financial_reviews_create ON finance_board_reviews FOR INSERT TO wf_app
  WITH CHECK (reviewed_by = wf_me());
DROP POLICY IF EXISTS financial_attachments_create ON finance_board_attachments;
CREATE POLICY financial_attachments_create ON finance_board_attachments FOR INSERT TO wf_app
  WITH CHECK (attached_by = wf_me());

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['finance_board_revisions','finance_board_reviews','finance_board_attachments'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS finance_board_transition ON %I', t);
    EXECUTE format('CREATE TRIGGER finance_board_transition BEFORE INSERT ON %I
      FOR EACH ROW EXECUTE FUNCTION wf_finance_packet_transition()', t);
  END LOOP;
END $$;
REVOKE ALL ON finance_board_revisions, finance_board_reviews, finance_board_attachments FROM PUBLIC, wf_app;
GRANT SELECT ON finance_board_revisions, finance_board_reviews, finance_board_attachments TO wf_app;
GRANT INSERT (board_id, school_key, period, revision, summary, supporting, source) ON finance_board_revisions TO wf_app;
GRANT INSERT (revision_id, decision, bank, register, payroll, note, source) ON finance_board_reviews TO wf_app;
GRANT INSERT (revision_id, meeting_id, source) ON finance_board_attachments TO wf_app;

-- This is the only packet read for other members. A later correction appears
-- only after it is also reviewed and explicitly attached to this same meeting.
CREATE OR REPLACE FUNCTION wf_finance_meeting_packets(b uuid, meeting uuid)
RETURNS TABLE (id uuid, period text, revision integer, summary jsonb, reviewed_at timestamptz,
               meeting_id uuid, attached_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE
  k text;
  created timestamptz;
BEGIN
  SELECT d.school_key INTO k FROM wf_finance_packet_access(NULL, b) d WHERE d.is_member OR d.can_prepare;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only current board members can read this packet' USING ERRCODE = '42501'; END IF;
  SELECT m.created_at INTO created FROM board_meetings m
   WHERE m.id = meeting AND m.board_id = b AND m.archived_at IS NULL AND m.status <> 'cancelled';
  IF NOT FOUND THEN RAISE EXCEPTION 'No such meeting' USING ERRCODE = 'P0002'; END IF;
  RETURN QUERY
    SELECT DISTINCT ON (r.period) r.id, r.period, r.revision, r.summary, v.reviewed_at, a.meeting_id, a.attached_at
      FROM finance_board_attachments a
      JOIN finance_board_revisions r ON r.id = a.revision_id
      JOIN finance_board_reviews v ON v.revision_id = r.id AND v.decision = 'review'
     WHERE a.meeting_id = meeting AND a.meeting_created_at = created AND r.board_id = b AND r.school_key = k
     ORDER BY r.period DESC, r.revision DESC;
END $$;
REVOKE ALL ON FUNCTION wf_finance_meeting_packets(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_finance_meeting_packets(uuid, uuid) TO wf_app;
