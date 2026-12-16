-- Roadmap: the big pieces of WildflowerOS (one card per capability), which program staff and
-- administrators can vote up or down and comment on. It sits above the App feedback queue: a feedback
-- note can be linked to the roadmap item it belongs to.
-- Runs after 003 in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what is decided here, not in route code:
--   program staff and MyWildflower administrators see the roadmap, vote (one vote each, up or down) and comment;
--   TLs, ETLs and everyone else see nothing;
--   only administrators add or change roadmap items, and link feedback notes to them;
--   a person can delete their own comment; administrators can delete any comment;
--   program staff can also read the feedback queue (but not change it).

-- ---------- program staff: followed from Field Guide ----------
-- Field Guide is the source of truth for who is staff. Since 038_staff_list.sql this table is the one Wildflower staff
-- list (everyone with an active row in Field Guide's central service table), copied from Field Guide by
-- server/platform/staff.ts; an empty or failed answer is refused, so a failed pull never wipes it. Nobody edits it row by row.
CREATE TABLE IF NOT EXISTS program_staff (
  email      text        PRIMARY KEY CHECK (email = lower(email) AND position('@' in email) > 1),
  fg_user_id text,
  name       text,
  source     text        NOT NULL DEFAULT 'field_guide',
  synced_at  timestamptz NOT NULL DEFAULT now()
);
-- Read only by the server's sync and by the helper below: no grants to wf_app.

-- Program staff: one of the person's verified sign-in addresses is on the list. Only verified identities
-- count (MyWildflower's email sign-in or Google), never the test sign-in.
CREATE OR REPLACE FUNCTION wf_is_program_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM platform_identities i JOIN program_staff s ON s.email = i.email
    WHERE i.user_id = wf_me() AND i.email_verified)
$$;
REVOKE ALL ON FUNCTION wf_is_program_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_is_program_staff() TO wf_app;

CREATE OR REPLACE FUNCTION wf_can_see_roadmap() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT wf_is_feedback_admin() OR wf_is_program_staff()
$$;
REVOKE ALL ON FUNCTION wf_can_see_roadmap() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_can_see_roadmap() TO wf_app;

-- ---------- roadmap items ----------
CREATE TABLE IF NOT EXISTS roadmap_items (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text        UNIQUE CHECK (code IS NULL OR code ~ '^[A-Z][0-9]{1,2}$'),
  area        text        NOT NULL CHECK (area IN ('S', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'X')),
  title       text        NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  summary     text        NOT NULL DEFAULT '' CHECK (length(summary) <= 5000),
  priority    text        NOT NULL DEFAULT 'later' CHECK (priority IN ('now', 'next', 'later')),
  status      text        NOT NULL DEFAULT 'planned' CHECK (status IN ('idea', 'planned', 'building', 'testing', 'live', 'paused')),
  sort_order  integer     NOT NULL DEFAULT 1000,
  created_by  uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roadmap_votes (
  item_id    uuid        NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  value      smallint    NOT NULL CHECK (value IN (-1, 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, user_id)
);

CREATE TABLE IF NOT EXISTS roadmap_comments (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id      uuid        NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
  created_by   uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  author_email text        NOT NULL,
  author_name  text,
  body         text        NOT NULL CHECK (length(btrim(body)) > 0 AND length(body) <= 5000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS roadmap_comments_item ON roadmap_comments(item_id, created_at);

-- A feedback note can belong to a roadmap item.
ALTER TABLE app_feedback ADD COLUMN IF NOT EXISTS roadmap_item_id uuid REFERENCES roadmap_items(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS app_feedback_roadmap ON app_feedback(roadmap_item_id) WHERE roadmap_item_id IS NOT NULL;

CREATE OR REPLACE FUNCTION wf_roadmap_touch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS roadmap_items_touch ON roadmap_items;
CREATE TRIGGER roadmap_items_touch BEFORE UPDATE ON roadmap_items FOR EACH ROW EXECUTE FUNCTION wf_roadmap_touch();
DROP TRIGGER IF EXISTS roadmap_votes_touch ON roadmap_votes;
CREATE TRIGGER roadmap_votes_touch BEFORE UPDATE ON roadmap_votes FOR EACH ROW EXECUTE FUNCTION wf_roadmap_touch();

ALTER TABLE roadmap_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE roadmap_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE roadmap_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ri_select ON roadmap_items;
DROP POLICY IF EXISTS ri_insert ON roadmap_items;
DROP POLICY IF EXISTS ri_update ON roadmap_items;
DROP POLICY IF EXISTS rv_select ON roadmap_votes;
DROP POLICY IF EXISTS rv_write ON roadmap_votes;
DROP POLICY IF EXISTS rc_select ON roadmap_comments;
DROP POLICY IF EXISTS rc_insert ON roadmap_comments;
DROP POLICY IF EXISTS rc_delete ON roadmap_comments;
CREATE POLICY ri_select ON roadmap_items FOR SELECT TO wf_app USING (wf_can_see_roadmap());
CREATE POLICY ri_insert ON roadmap_items FOR INSERT TO wf_app WITH CHECK (wf_is_feedback_admin() AND created_by = wf_me());
CREATE POLICY ri_update ON roadmap_items FOR UPDATE TO wf_app USING (wf_is_feedback_admin()) WITH CHECK (wf_is_feedback_admin());
-- Votes are counted for everyone who can see the roadmap; a person adds, changes or takes back only their own.
CREATE POLICY rv_select ON roadmap_votes FOR SELECT TO wf_app USING (wf_can_see_roadmap());
CREATE POLICY rv_write  ON roadmap_votes FOR ALL    TO wf_app USING (user_id = wf_me() AND wf_can_see_roadmap()) WITH CHECK (user_id = wf_me() AND wf_can_see_roadmap());
CREATE POLICY rc_select ON roadmap_comments FOR SELECT TO wf_app USING (wf_can_see_roadmap());
CREATE POLICY rc_insert ON roadmap_comments FOR INSERT TO wf_app
  WITH CHECK (created_by = wf_me() AND wf_can_see_roadmap() AND lower(author_email) IN (SELECT wf_my_emails()));
CREATE POLICY rc_delete ON roadmap_comments FOR DELETE TO wf_app USING ((created_by = wf_me() AND wf_can_see_roadmap()) OR wf_is_feedback_admin());

REVOKE ALL ON roadmap_items, roadmap_votes, roadmap_comments FROM wf_app;
GRANT SELECT ON roadmap_items TO wf_app;
GRANT INSERT (area, title, summary, priority, status, sort_order, created_by) ON roadmap_items TO wf_app;
GRANT UPDATE (area, title, summary, priority, status, sort_order) ON roadmap_items TO wf_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON roadmap_votes TO wf_app;
GRANT SELECT, DELETE ON roadmap_comments TO wf_app;
GRANT INSERT (item_id, created_by, author_email, author_name, body) ON roadmap_comments TO wf_app;

-- Program staff read the whole feedback queue; changing a note stays with administrators.
DROP POLICY IF EXISTS af_select ON app_feedback;
CREATE POLICY af_select ON app_feedback FOR SELECT TO wf_app USING (created_by = wf_me() OR wf_is_feedback_admin() OR wf_is_program_staff());
GRANT UPDATE (status, admin_notes, roadmap_item_id) ON app_feedback TO wf_app;

-- ---------- first items: the Key Capabilities tab of the WildflowerOS plan (December 2026) ----------
-- Added once; later edits made in the app are kept (an existing code is never overwritten).
INSERT INTO roadmap_items (code, area, title, summary, priority, sort_order) VALUES
  ('S1', 'S', 'One school record and sign-in', 'The school, its people, board and systems, anchored on Field Guide, with one sign-in for everyone. App and Claude. Now.', 'now', 10),
  ('S2', 'S', 'Workflow engine', 'MyWildflower''s engine, generalized to run any guided process before or after opening. App, Claude and automatic. Now.', 'now', 20),
  ('S3', 'S', 'Connections', 'QuickBooks, Stripe, Gusto, Transparent Classroom, Google and bank feeds, read-only first. Automatic. Integrate. Now for QuickBooks and Google.', 'now', 30),
  ('S4', 'S', 'Permissions and privacy', 'Role and school scoping, consent for Foundation visibility, and a clear rule for child data. Everywhere. Now.', 'now', 40),
  ('S5', 'S', 'Wildflower connector and skills', 'Every capability as a tool Claude can call, plus skills that carry Wildflower practice. Claude. Now.', 'now', 50),
  ('S6', 'S', 'Propose, decide, learn', 'AI proposes, a person decides, the outcome is logged. Automatic. Now.', 'now', 60),
  ('S7', 'S', 'Template library', 'Network templates for letters, handbooks, forms, posts and schedules. A school can adapt one and save its own, and share it back to the network. App and Claude. Now.', 'now', 70),
  ('A1', 'A', 'Financial picture', 'Cash, budget against actual, runway and what-ifs, from QuickBooks and the budget. Claude and app. Now.', 'now', 80),
  ('A2', 'A', 'Bookkeeping', 'Automatic reconciliation, a ten-minute weekly review, month-end close, a bookkeeper''s and auditor''s judgment built in, an early cash warning, and guided cleanup when books fall behind. Claude and automatic. Learning now, pilot Next.', 'now', 90),
  ('A3', 'A', 'Tuition, billing and collections', 'A tuition schedule set against the program schedule (a rate for each program and schedule), sliding-scale tuition plans, invoices and autopay on Stripe, kind, aid-aware reminders, and financial aid applications with income checks. App and automatic. Next, ready for fall 2027.', 'next', 100),
  ('A4', 'A', 'Public funding', 'Tracks subsidy, UPK, voucher, ESA and tax credit money, and coaches TLs through claims. Claude and automatic. Next.', 'next', 110),
  ('A5', 'A', 'Foundation loans and grants', 'Applications and reports pre-filled from live data. Claude. Next.', 'next', 120),
  ('A6', 'A', 'Fundraising and outside grants', 'Donors and gift receipts, campaigns, and finding, applying for and reporting on outside grants, with restricted money tracked in the books. Claude and app. Integrate where a donation tool exists. Next.', 'next', 130),
  ('A7', 'A', 'Spending and bill pay', 'Approvals, bills, cards, receipts and reimbursements, feeding bookkeeping. App and Claude. Integrate. Later.', 'later', 140),
  ('B1', 'B', 'Board management', 'Annual rhythm, agendas, packets from live data, minutes, resolutions and onboarding. Claude and app. Now.', 'now', 150),
  ('B2', 'B', 'Compliance calendar and document vault', 'Filings, licensing, insurance and policies with reminders. Automatic. Next.', 'next', 160),
  ('B3', 'B', 'Advice process', 'The shared advice package, used for school decisions too. Claude and app. Next.', 'next', 170),
  ('B4', 'B', 'Daily licensing, health and safety records', 'Incident and accident reports, medication logs, drills, inspections, ratios through the day and facility upkeep, kept ready for a licensing visit. App. Next.', 'next', 180),
  ('B5', 'B', 'Charter and public school requirements', 'State student systems, authorizer reporting, special education records, lotteries and required assessments. Integrate. Later, scoped with the charter schools.', 'later', 190),
  ('C1', 'C', 'Enrollment pipeline and forecast', 'Inquiry to re-enrollment, with the waitlist, feeding the forecast and billing. App and Claude. Integrate first. Next.', 'next', 200),
  ('C2', 'C', 'Enrollment forms and processes', 'Applications, agreements, required forms and re-enrollment, signed online. App. Next.', 'next', 210),
  ('C3', 'C', 'Child and family record', 'Contacts, authorized pickup, allergies and health. App. Next.', 'next', 220),
  ('C4', 'C', 'Attendance and daily check-in', 'Feeds subsidy claims and licensing records. App. Next.', 'next', 230),
  ('C5', 'C', 'Family portal', 'One page for a family: forms, bills, calendar, messages and conference sign-up. App. Next.', 'next', 240),
  ('C6', 'C', 'Programs beyond the core day', 'Extended day, summer and camps with registration and billing, the food program with meal counts and reimbursement, and field trips. App. Next.', 'next', 250),
  ('C7', 'C', 'Marketing and the front door', 'The website, inquiry forms, listings, reviews, open houses and social posts that create inquiries. Claude and app. Integrate. Later.', 'later', 260),
  ('C8', 'C', 'Programs and schedules', 'The school defines its classrooms and programs once (age levels, half day, full day, extended day, summer), each with its days and hours, starting from a network template. Enrollment, attendance, staffing, ratios and the tuition schedule all read from it. App. Next.', 'next', 270),
  ('D1', 'D', 'TL network community', 'A place for TLs and ETLs to ask each other, with Claude routing questions. App and Claude. Next.', 'next', 280),
  ('D2', 'D', 'Communication inside a school', 'Announcements and coordination among TLs, guides and assistants. App. Later.', 'later', 290),
  ('D3', 'D', 'School-to-family communication', 'One family directory and message history, delivered by email, text and WhatsApp, not a new app. App and Claude. Next, tested with design partners.', 'next', 300),
  ('D4', 'D', 'School calendar', 'Set each year from a network template: term dates, closures, events and conferences, feeding the family portal and reminders. App. Next.', 'next', 310),
  ('E1', 'E', 'Ask Wildflower', 'Answers from the library and from past answers, with the source and the person behind them. Claude. Now (in flight).', 'now', 320),
  ('E2', 'E', 'Templates that learn', 'Start from a network template and end with the school''s own document; what schools change becomes choices for the next school. Built on the template library (S7). Claude. Now.', 'next', 330),
  ('E3', 'E', 'Guided toolkits', 'Claude walks a TL through rare, high-stakes processes that happen mostly outside the software. Recurring know-how is built into the capabilities instead. Claude and app. Facilities Now, ported from Amy''s existing spreadsheet.', 'now', 340),
  ('E4', 'E', 'Startup journey and monthly checklist', 'MyWildflower''s journey for ETLs on the workflow engine, then a monthly checklist that reads live data. App, Claude and automatic. Now.', 'now', 350),
  ('E5', 'E', 'People who know', 'Which TL has done this before, and who to ask. Claude. Names on answers Now; directory Next.', 'now', 360),
  ('E6', 'E', 'Social media post generator', 'A teacher''s photo and voice note become a specific, story-led post in the school''s own voice, with a posting calendar and an account health check. Claude and app. Now; scheduling Next.', 'now', 370),
  ('E7', 'E', 'The monthly note', 'What a school like yours needs this month, with the templates for it. Automatic. Now.', 'now', 380),
  ('F1', 'F', 'Montessori records', 'Transparent Classroom (or a partner like MMAP) stays the record; AI helps on top. Claude. Integrate. Later.', 'later', 390),
  ('F2', 'F', 'Staff and roles', 'Offers and contracts, onboarding and offboarding, benefits, schedules, and the staff file licensing checks (background checks, credentials, training hours). App. Next.', 'next', 400),
  ('F3', 'F', 'Parent-teacher conferences', 'Sign-up, reminders and a report drafted from classroom records. App and Claude. Scheduling Next.', 'next', 410),
  ('F4', 'F', 'Payroll', 'All pay runs through the payroll provider (Gusto), linked to the books and the cash forecast, with a flag on any pay outside it. Automatic and Claude. Integrate. Next.', 'next', 420),
  ('F5', 'F', 'Time off and substitute coverage', 'Requests, balances and finding a substitute. App. Later.', 'later', 430),
  ('F6', 'F', 'Student support plans', 'Support plans, observations and incident notes for children who need them. Special education records for charters are in B5. App. Later.', 'later', 440),
  ('F7', 'F', 'School IT and devices', 'Accounts, devices, phones and assessment rostering, with a named owner. Claude and app. Later.', 'later', 450),
  ('G1', 'G', 'School health signals', 'With consent, early signs of trouble shown to the ops guide. Automatic. Next.', 'next', 460),
  ('G2', 'G', 'Gentle benchmarking', '"Schools your size typically..." as opt-in support. Claude. Later.', 'later', 470),
  ('G3', 'G', 'Annual data and surveys', 'The school''s yearly data and the family and TL surveys, sent to the Foundation from records already held, not retyped. Automatic. Later.', 'later', 480)
ON CONFLICT (code) DO NOTHING;
