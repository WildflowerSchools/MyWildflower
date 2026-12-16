-- A board is part of its school, not a thing of its own linked to one. The board's id is now its
-- school's Field Guide id: one board per school, nothing to link, and the school's own facts (name, state, stage, first
-- year, fiscal year) come from Field Guide. What stays in board_boards is the board's own rules (quorum, notice, terms,
-- agenda, invitations, public page, sharing), keyed by the school.
--
-- What this does, once (safe to run again):
--   every table that points at a board follows a change of its id (ON UPDATE CASCADE);
--   each school's board takes the school's Field Guide id (the oldest current one, if a school had two);
--   boards with no school, and second boards of a school, are archived: they stay in the record and drop out of the app;
--   the old id is kept (legacy_id), so links in emails and in Field Guide still find the board;
--   annual plans that name a board follow it;
--   from now on a new board must name its school, takes the school's id, and a current board can't change school.

ALTER TABLE board_boards ADD COLUMN IF NOT EXISTS legacy_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS board_boards_legacy ON board_boards(legacy_id) WHERE legacy_id IS NOT NULL;

-- Every foreign key to board_boards(id) follows an id change.
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT con.conname, con.conrelid::regclass AS tbl, pg_get_constraintdef(con.oid) AS def
             FROM pg_constraint con
            WHERE con.contype = 'f' AND con.confrelid = 'board_boards'::regclass AND con.confupdtype <> 'c' LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s ON UPDATE CASCADE', c.tbl, c.conname, c.def);
  END LOOP;
END $$;

-- Rewriting board ids touches rows the locks guard (approved agendas) and rows checked against their meeting's
-- board; nothing in them changes but the board id, so those checks are off while ids move.
ALTER TABLE board_agenda_items DISABLE TRIGGER board_agenda_items_lock;
ALTER TABLE board_calendar_items DISABLE TRIGGER board_calendar_items_same_board;
ALTER TABLE board_resolutions DISABLE TRIGGER board_resolutions_same_board;
ALTER TABLE board_action_items DISABLE TRIGGER board_action_items_same_board;

-- Boards with no school, and every board of a school but its oldest current one, are archived.
UPDATE board_boards SET archived_at = coalesce(archived_at, now()) WHERE fg_school_id IS NULL;
UPDATE board_boards b SET archived_at = coalesce(b.archived_at, now())
  FROM (SELECT id, row_number() OVER (PARTITION BY fg_school_id ORDER BY archived_at IS NOT NULL, created_at, id) AS n
          FROM board_boards WHERE fg_school_id IS NOT NULL) r
 WHERE r.id = b.id AND r.n > 1 AND b.id <> b.fg_school_id;

-- The school's board takes the school's id (unless something already has that id).
UPDATE board_boards b SET legacy_id = b.id, id = b.fg_school_id
  FROM (SELECT id, row_number() OVER (PARTITION BY fg_school_id ORDER BY archived_at IS NOT NULL, created_at, id) AS n
          FROM board_boards WHERE fg_school_id IS NOT NULL) r
 WHERE r.id = b.id AND r.n = 1 AND b.id <> b.fg_school_id
   AND NOT EXISTS (SELECT 1 FROM board_boards x WHERE x.id = b.fg_school_id);

ALTER TABLE board_agenda_items ENABLE TRIGGER board_agenda_items_lock;
ALTER TABLE board_calendar_items ENABLE TRIGGER board_calendar_items_same_board;
ALTER TABLE board_resolutions ENABLE TRIGGER board_resolutions_same_board;
ALTER TABLE board_action_items ENABLE TRIGGER board_action_items_same_board;

-- Annual plans keep the board they were sent to (no foreign key there).
DO $$ BEGIN
  IF to_regclass('plan_versions') IS NOT NULL THEN
    UPDATE plan_versions v SET board_id = b.id FROM board_boards b WHERE b.legacy_id IS NOT NULL AND v.board_id = b.legacy_id;
  END IF;
END $$;

-- A current board is its school's board. Archived leftovers keep their own ids and can't be brought back.
ALTER TABLE board_boards DROP CONSTRAINT IF EXISTS board_boards_is_school;
ALTER TABLE board_boards ADD CONSTRAINT board_boards_is_school CHECK (archived_at IS NOT NULL OR (fg_school_id IS NOT NULL AND id = fg_school_id));

-- A new board names its school and takes its id.
CREATE OR REPLACE FUNCTION wf_board_school_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.fg_school_id IS NULL THEN
    RAISE EXCEPTION 'A board belongs to a school in Field Guide: choose the school.' USING ERRCODE = 'check_violation';
  END IF;
  NEW.id := NEW.fg_school_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS board_boards_school_id ON board_boards;
CREATE TRIGGER board_boards_school_id BEFORE INSERT ON board_boards FOR EACH ROW EXECUTE FUNCTION wf_board_school_id();

-- Nobody moves a board to another school.
REVOKE UPDATE (fg_school_id) ON board_boards FROM wf_app;

-- Which Field Guide school each of the person's MyWildflower schools is (for the menu: a school's board is the
-- board with its Field Guide id). Only schools the person sees in their menu are asked about.
CREATE OR REPLACE FUNCTION wf_my_school_fg_ids() RETURNS TABLE (school_key text, fg_school_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  IF to_regclass('mywildflower.schools') IS NULL OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'mywildflower' AND table_name = 'schools' AND column_name = 'fg_school_id') THEN RETURN; END IF;
  RETURN QUERY EXECUTE
    'SELECT s.external_identifier::text, s.fg_school_id FROM mywildflower.schools s
      WHERE s.deleted_at IS NULL AND s.fg_school_id IS NOT NULL AND s.external_identifier::text IN (SELECT m.school_key FROM wf_my_menu_schools() m)';
END $$;
REVOKE ALL ON FUNCTION wf_my_school_fg_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_my_school_fg_ids() TO wf_app;

-- Removing a whole board (the server, never a person) takes its agendas with it, approved or not. The board row is
-- already gone when its agenda items are removed with it, whichever order the removal reaches them in.
CREATE OR REPLACE FUNCTION wf_board_agenda_lock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE m uuid := COALESCE(NEW.meeting_id, OLD.meeting_id);
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM board_boards WHERE id = OLD.board_id) THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM board_meetings WHERE id = m AND minutes_status = 'approved') THEN
    RAISE EXCEPTION 'This meeting''s minutes are approved, so its agenda and votes are locked.' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  -- An item always belongs to its meeting's board.
  NEW.board_id := (SELECT board_id FROM board_meetings WHERE id = NEW.meeting_id);
  RETURN NEW;
END $$;
