-- Board: members vote in the app, and new boards share with Wildflower unless they turn it off (Matt's feedback,
-- Dec 11 2026: "the app itself can record the vote. Every board member's meeting portal can ask them to vote", and
-- "default the share with wildflower checkbox to checked").
-- Runs after 006 in the same transaction (search_path = platform, public). Safe to re-run. Adds a table and a function.
--
-- A voting member votes yes, no or abstain on a decision or consent item of a meeting whose minutes aren't approved
-- yet, or on a draft resolution (as written consent). Each vote is the member's own; they can change or withdraw it
-- until the item is settled. The item's counts are kept in step with the votes cast, so the minutes show them.

ALTER TABLE board_boards ALTER COLUMN share_with_wildflower SET DEFAULT true;

CREATE TABLE IF NOT EXISTS board_votes (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id   uuid        NOT NULL REFERENCES board_boards(id) ON DELETE CASCADE,
  item_kind  text        NOT NULL CHECK (item_kind IN ('agenda', 'resolution')),
  item_id    uuid        NOT NULL,
  member_id  uuid        NOT NULL REFERENCES board_members(id) ON DELETE CASCADE,
  vote       text        NOT NULL CHECK (vote IN ('yes', 'no', 'abstain')),
  at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_kind, item_id, member_id)
);
CREATE INDEX IF NOT EXISTS board_votes_item ON board_votes(item_kind, item_id);
ALTER TABLE board_votes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bv_select ON board_votes;
CREATE POLICY bv_select ON board_votes FOR SELECT TO wf_app USING (wf_board_role(board_id) IS NOT NULL);
REVOKE ALL ON board_votes FROM wf_app;
GRANT SELECT ON board_votes TO wf_app;

-- Cast, change or (with p_vote null) withdraw the signed-in member's vote. Returns the member id, or null when this
-- person can't vote on it (not a voting member, or the item is settled).
CREATE OR REPLACE FUNCTION wf_board_vote(p_kind text, p_item uuid, p_vote text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE b uuid; mid uuid;
BEGIN
  IF p_kind NOT IN ('agenda', 'resolution') OR (p_vote IS NOT NULL AND p_vote NOT IN ('yes', 'no', 'abstain')) THEN
    RAISE EXCEPTION 'Vote yes, no or abstain.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_kind = 'agenda' THEN
    SELECT a.board_id INTO b FROM board_agenda_items a JOIN board_meetings m ON m.id = a.meeting_id
     WHERE a.id = p_item AND a.section IN ('decision', 'consent') AND m.minutes_status <> 'approved' AND m.status <> 'cancelled';
  ELSE
    SELECT r.board_id INTO b FROM board_resolutions r WHERE r.id = p_item AND r.status = 'draft';
  END IF;
  IF b IS NULL THEN RETURN NULL; END IF;
  SELECT m.id INTO mid FROM board_members m
   WHERE m.board_id = b AND m.voting AND m.status IN ('invited', 'active') AND m.email IN (SELECT wf_my_emails()) LIMIT 1;
  IF mid IS NULL THEN RETURN NULL; END IF;
  IF p_vote IS NULL THEN
    DELETE FROM board_votes WHERE item_kind = p_kind AND item_id = p_item AND member_id = mid;
  ELSE
    INSERT INTO board_votes (board_id, item_kind, item_id, member_id, vote) VALUES (b, p_kind, p_item, mid, p_vote)
      ON CONFLICT (item_kind, item_id, member_id) DO UPDATE SET vote = EXCLUDED.vote, at = now();
  END IF;
  -- The counts on the item follow the votes cast in the app.
  IF p_kind = 'agenda' THEN
    UPDATE board_agenda_items SET
      votes_yes = (SELECT count(*) FROM board_votes WHERE item_kind = 'agenda' AND item_id = p_item AND vote = 'yes'),
      votes_no = (SELECT count(*) FROM board_votes WHERE item_kind = 'agenda' AND item_id = p_item AND vote = 'no'),
      votes_abstain = (SELECT count(*) FROM board_votes WHERE item_kind = 'agenda' AND item_id = p_item AND vote = 'abstain')
     WHERE id = p_item;
  ELSE
    UPDATE board_resolutions SET
      votes_yes = (SELECT count(*) FROM board_votes WHERE item_kind = 'resolution' AND item_id = p_item AND vote = 'yes'),
      votes_no = (SELECT count(*) FROM board_votes WHERE item_kind = 'resolution' AND item_id = p_item AND vote = 'no'),
      votes_abstain = (SELECT count(*) FROM board_votes WHERE item_kind = 'resolution' AND item_id = p_item AND vote = 'abstain')
     WHERE id = p_item;
  END IF;
  RETURN mid::text;
END $$;
REVOKE ALL ON FUNCTION wf_board_vote(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_board_vote(text, uuid, text) TO wf_app;
