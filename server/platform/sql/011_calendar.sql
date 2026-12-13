-- Your Wildflower calendar: a private feed (an .ics address) that Google Calendar, Apple Calendar or Outlook
-- subscribes to. It holds the open school checklist's due dates for your schools and your boards' meetings.
-- Anyone with the address can read the feed, so it is a long random token the person can replace.

CREATE TABLE IF NOT EXISTS calendar_feeds (
  user_id     uuid        PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  token       text        NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{32,64}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz
);

ALTER TABLE calendar_feeds ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cf_own ON calendar_feeds;
CREATE POLICY cf_own ON calendar_feeds FOR ALL TO wf_app USING (user_id = wf_me()) WITH CHECK (user_id = wf_me());
REVOKE ALL ON calendar_feeds FROM wf_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_feeds TO wf_app;

-- What goes on the signed-in person's calendar. Checklist items come from MyWildflower's tables (read
-- through dynamic SQL, since that schema is not always there) for schools the person is part of now.
CREATE OR REPLACE FUNCTION wf_my_calendar()
RETURNS TABLE (uid text, kind text, title text, starts_on date, start_time text, duration_minutes integer,
               time_zone text, location text, link_path text, school_name text, done boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
BEGIN
  RETURN QUERY
    SELECT 'board-meeting-' || m.id::text, 'board_meeting'::text, m.title, m.meets_on, m.start_time,
           coalesce(m.duration_minutes, 90), b.time_zone,
           nullif(concat_ws(' / ', nullif(m.location, ''), m.video_link), ''),
           '/board/' || b.id::text || '/meetings/' || m.id::text, nullif(b.school_name, ''), m.status = 'held'
      FROM board_meetings m JOIN board_boards b ON b.id = m.board_id
     WHERE m.status <> 'cancelled' AND m.meets_on >= current_date - 90 AND m.meets_on <= current_date + 400
       AND wf_board_role(b.id) IN ('manage', 'edit', 'view');

  IF wf_mw_user_id() IS NULL OR to_regclass('mywildflower.workflow_instance_processes') IS NULL THEN RETURN; END IF;
  RETURN QUERY EXECUTE
    'SELECT ''checklist-'' || p.id::text, ''checklist''::text, p.title::text, p.due_date::date, NULL::text, NULL::integer,
            NULL::text, NULL::text,
            ''/school/'' || s.external_identifier || CASE WHEN d.recurring
              THEN ''/open-school/'' || w.external_identifier || ''/checklist/'' || extract(year FROM p.due_date)::int || ''/'' || extract(month FROM p.due_date)::int
              ELSE ''/ssj/'' || w.external_identifier || ''/milestones'' END,
            s.name::text, p.completion_status = 3
       FROM mywildflower.users u
       JOIN mywildflower.school_relationships sr ON sr.person_id = u.person_id AND sr.deleted_at IS NULL
            AND (sr.end_date IS NULL OR sr.end_date >= current_date)
       JOIN mywildflower.schools s ON s.id = sr.school_id AND s.deleted_at IS NULL AND s.external_identifier IS NOT NULL
       JOIN mywildflower.workflow_instance_workflows w ON w.deleted_at IS NULL AND (w.school_id = s.id OR s.workflow_id = w.id)
       LEFT JOIN mywildflower.workflow_definition_workflows d ON d.id = w.definition_id
       JOIN mywildflower.workflow_instance_processes p ON p.workflow_id = w.id AND p.deleted_at IS NULL
      WHERE u.id = $1 AND u.deleted_at IS NULL AND p.due_date IS NOT NULL
        AND p.due_date >= current_date - 90 AND p.due_date <= current_date + 400'
    USING wf_mw_user_id();
END $$;
REVOKE ALL ON FUNCTION wf_my_calendar() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_my_calendar() TO wf_app;
