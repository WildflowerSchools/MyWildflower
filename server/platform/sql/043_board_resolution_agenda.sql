-- Board: a draft resolution and the agenda item that puts it to a vote are linked, so a resolution can be moved to
-- another meeting from the Resolutions page, or added to a meeting's agenda from the meeting page, and its agenda
-- item follows. Adds one column; links the agenda items made when a resolution was drafted onto a meeting before
-- this (same meeting, motion "To adopt the resolution "<title>" as presented."). Safe to run again.

ALTER TABLE board_agenda_items ADD COLUMN IF NOT EXISTS resolution_id uuid REFERENCES board_resolutions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS board_agenda_items_resolution ON board_agenda_items(resolution_id) WHERE resolution_id IS NOT NULL;

-- The agenda lock refuses changes on meetings with approved minutes; leave those rows as they are.
UPDATE board_agenda_items a SET resolution_id = r.id
  FROM board_resolutions r, board_meetings m
 WHERE a.resolution_id IS NULL AND a.meeting_id = r.meeting_id AND m.id = a.meeting_id AND m.minutes_status <> 'approved'
   AND a.section = 'decision' AND a.motion = 'To adopt the resolution "' || r.title || '" as presented.'
   AND NOT EXISTS (SELECT 1 FROM board_agenda_items x WHERE x.resolution_id = r.id);
