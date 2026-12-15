-- Wildflower staff: one definition for the whole app (decided Dec 15 2026).
-- A person is Wildflower staff when one of their verified sign-in addresses is on the staff list, program_staff.
-- The list is Field Guide's: every person with an active row in its central service table, with all of their
-- addresses. The server copies it from Field Guide at startup and every hour (server/platform/staff.ts); a failed
-- or empty answer leaves the list as it was. Nobody edits it row by row.
-- wf_is_staff() (facilities and board sharing, facilities guidance), wf_is_program_staff() (roadmap, feedback queue),
-- the Library's Staff tab and the Claude connector all read this list. MyWildflower administrators stay administrators.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.

ALTER TABLE program_staff ADD COLUMN IF NOT EXISTS fg_person_id text;

-- Whether this app user is on the staff list. For the server's own checks; not callable by the per-person role.
CREATE OR REPLACE FUNCTION wf_is_staff_user(u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT u IS NOT NULL AND EXISTS (
    SELECT 1 FROM platform_identities i JOIN program_staff s ON s.email = lower(i.email)
    WHERE i.user_id = u AND i.email_verified)
$$;
REVOKE ALL ON FUNCTION wf_is_staff_user(uuid) FROM PUBLIC;

-- The signed-in person is Wildflower staff.
CREATE OR REPLACE FUNCTION wf_is_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT wf_is_staff_user(wf_me())
$$;
REVOKE ALL ON FUNCTION wf_is_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_is_staff() TO wf_app;

-- Program staff (roadmap, feedback queue) are the same people.
CREATE OR REPLACE FUNCTION wf_is_program_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT wf_is_staff()
$$;
REVOKE ALL ON FUNCTION wf_is_program_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_is_program_staff() TO wf_app;
