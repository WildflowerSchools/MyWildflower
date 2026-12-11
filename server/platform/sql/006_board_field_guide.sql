-- Board and Field Guide: a board is linked to its school in Field Guide, Wildflower's record of schools and people.
-- Starting a board from a Field Guide school fills in what Field Guide knows (the school's details, its teacher
-- leaders and its current board), and what changes on the board goes back to Field Guide: people joining or
-- leaving the board, officers and terms, name corrections, approved minutes, adopted resolutions and policies.
-- Runs after 005 in the same transaction (search_path = platform, public). Safe to re-run. Adds columns and one table.
--
-- Changes for Field Guide wait in board_fg_outbox, written in the same transaction as the change itself, and the
-- server sends them (server/platform/board/fieldguide.ts), trying again later when Field Guide can't be reached.
-- A board's people can see what is waiting and what failed; only the server marks a change sent.

ALTER TABLE board_boards  ADD COLUMN IF NOT EXISTS fg_school_id uuid;
ALTER TABLE board_members ADD COLUMN IF NOT EXISTS fg_person_id uuid;
ALTER TABLE board_members ADD COLUMN IF NOT EXISTS fg_board_service_id uuid;
CREATE INDEX IF NOT EXISTS board_boards_fg_school ON board_boards(fg_school_id) WHERE fg_school_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS board_fg_outbox (
  id              bigserial   PRIMARY KEY,
  board_id        uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  -- member: send this member's board service as it stands; person: a name correction; document: minutes, a resolution or a policy
  kind            text        NOT NULL CHECK (kind IN ('member', 'person', 'document')),
  ref_id          uuid        NOT NULL,
  payload         jsonb       NOT NULL DEFAULT '{}'::jsonb,
  label           text        NOT NULL DEFAULT '' CHECK (length(label) <= 300),
  acting_for      text        NOT NULL CHECK (length(acting_for) BETWEEN 3 AND 320),
  status          text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts        integer     NOT NULL DEFAULT 0,
  last_error      text        CHECK (last_error IS NULL OR length(last_error) <= 1000),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz
);
CREATE INDEX IF NOT EXISTS board_fg_outbox_due ON board_fg_outbox(next_attempt_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS board_fg_outbox_board ON board_fg_outbox(board_id, created_at DESC);

ALTER TABLE board_fg_outbox ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bfo_select ON board_fg_outbox;
DROP POLICY IF EXISTS bfo_insert ON board_fg_outbox;
CREATE POLICY bfo_select ON board_fg_outbox FOR SELECT TO wf_app USING (wf_board_role(board_id) IS NOT NULL);
CREATE POLICY bfo_insert ON board_fg_outbox FOR INSERT TO wf_app WITH CHECK (wf_board_can_edit(board_id) AND status = 'pending' AND attempts = 0);

REVOKE ALL ON board_fg_outbox FROM wf_app;
GRANT SELECT ON board_fg_outbox TO wf_app;
GRANT INSERT (board_id, kind, ref_id, payload, label, acting_for) ON board_fg_outbox TO wf_app;
GRANT USAGE ON SEQUENCE board_fg_outbox_id_seq TO wf_app;
-- Managers link a board to its Field Guide school, and members to Field Guide people (005 granted the other columns).
GRANT INSERT (fg_school_id) ON board_boards TO wf_app;
GRANT UPDATE (fg_school_id) ON board_boards TO wf_app;
GRANT UPDATE (fg_person_id, fg_board_service_id) ON board_members TO wf_app;
