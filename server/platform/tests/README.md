These run against a real Postgres (not the app's database), as a non-superuser that owns the database,
like Neon's owner role. Seed a `users` table with tl1@school.org, tl2@other.org and
staff.member@wildflowerschools.org, plus matching `platform_identities` rows. For Facilities, run `support.test.ts`, `calendar.test.ts` and
`menu.test.ts` first on that disposable database to install school and relationship fixtures.
Run `facilities-cleanup.test.ts` on disposable PostgreSQL for staging migration checks. It rolls back
its own fixture schema. `facilities-storage.test.ts` tests private analysis and field ownership without a database.
The shared `facilities-fixture.ts` helper serves fictional Field Guide listings in memory. Run
`DATABASE_URL=... npx tsx server/platform/tests/service.test.ts` and `connector.test.ts`. Wildflower staff are the
people on the staff list (`platform.program_staff`); the tests that need a staff member put staff.member on it.

`staff-list.test.ts` runs the same way. It covers the Wildflower staff list copied from Field Guide (a stand-in): every
address of every person, the old list kept when Field Guide fails or answers with an empty list, `wf_is_staff()` and
`wf_is_program_staff()` reading the list, facilities sharing with Wildflower, and the state card refresh being staff only.

`mywildflower-access.test.ts` runs the same way and needs no platform tables (it seeds its own MyWildflower tables in a
throwaway schema). It covers who may act for a school (allowed and refused cases, including another school's record,
checklist and steps), giving a step only to someone who may act for the school, refusing to complete a step whose
milestone waits on unfinished ones, the connector using the same rule, and staff-list addresses being set only by
administrators.

`testlogin.test.ts`, `retry.test.ts` and `modules.test.ts` run the same way. They cover the temporary
test sign-in (off whenever real sign-in is configured), the startup retry when the database is not
reachable yet, and connector tools added by other modules.

`roadmap.test.ts` runs the same way. It covers the roadmap and program staff rules: who can see, vote, comment and change
items, the Field Guide program staff sync (an empty list is refused), and program staff reading the feedback queue.
It adds a stub `mywildflower.users` table if the test database has none.

`features.test.ts` covers the beta switches (Admin > Beta access): adding and removing testers, on for
everyone, and the 404 a switched-off route gives. It seeds its own throwaway schema.

`board.test.ts` runs the same way. It covers the board tool (/board): the school-year plan and checks, the
"board" beta switch, planning meetings 18 months ahead, editing the calendar, Wildflower staff read access,
calendar invitations (sent, updated and cancelled, with the .ics checked), the treasurer rule, the emailed
sign-in link for board members, RSVPs and attendance, the custom agenda template, locked approved minutes,
resolutions, cross-board protection, documents and policies, the public page and the history. Mail is
captured, never sent. It adds a stub `mywildflower.users` table if the test database has none.

Run `board-financial-updates.test.ts` and `board-sources.test.ts` after support, calendar and menu
in a disposable database. They exercise the dated report, independent review, meeting-only access,
and plan and enrollment history. `finance-board-months.test.ts` and `board-projection.test.ts` run
without a database. No provider credentials are needed for these four tests.

`board-sharing.test.ts` runs after `board.test.ts`, the same way. It covers sharing a board document with the network
through the real Library code (it applies the Library's migrations and seed): up at once and in the staff queue, kept or
taken down by staff, stopped by the board, and refused when the file can't be read. Google is a stand-in.

`board-schedule.test.ts` runs after `board.test.ts`, the same way. It covers proposing meetings from a plain description
(the model is a stand-in) and accepting the list.

`board-fieldguide.test.ts` runs after `board.test.ts`, the same way. It covers the Field Guide link with a stand-in
Field Guide (no network): starting a board from a Field Guide school, updating from it again, and sending back a new
director, an officer change, a name correction, someone leaving, bylaws (with a retry when Field Guide can't be
reached), an adopted resolution, and a failure that is fixed and tried again.

`staging.test.ts` covers the staging switch (server/staging.ts): staff-only sign-in, the email allowlist, refused outside
writes and the background jobs. It needs no database: `npx tsx server/platform/tests/staging.test.ts`.

`filings.test.ts` covers the filing hand-offs (/school/:id/filings) with a stand-in Field Guide (no network): only the
school's people see its filings; questions start from Field Guide's school record, the school's facts, earlier filings and
School settings; answers and records are checked; a record is saved here and as a decided school fact in Field Guide,
keeping Field Guide's other entries of a list fact; it is saved here only when Field Guide refuses or can't be reached;
a school Field Guide doesn't place picks its own state; and only the support team changes the government links. Run
`support.test.ts`, `calendar.test.ts` and `menu.test.ts` first (their stub users, schools and workflows).

`finance-quickbooks.test.ts` covers reading QuickBooks (finance/quickbooks.ts) against a stand-in company: the reports
and queries the finance pages use, Intuit's token calls, the sealing of sign-ins, and staging letting only the sign-in
through. No database: `npx tsx server/platform/tests/finance-quickbooks.test.ts`.

`finance.test.ts` runs after `support.test.ts`, the same way. It covers the finance connections (finance/service.ts):
only the school's people connect, read and disconnect; the redirect back must carry a fresh state the same person
started; sign-ins are sealed and no person's query can read them; Intuit's rotating refresh token is kept, once, when two
reads race; a dead sign-in asks to connect again; disconnecting tells Intuit and leaves nothing behind.

`tc.test.ts` runs after `support.test.ts`, the same way. It covers Transparent Classroom with a stand-in TC (no network):
linking with a school's own token (kept encrypted, never readable through the app role) or through Wildflower's account
(administrators only), the sync into the enrollment records (current and incoming children, parents, applications, an
accepted application becoming the child's row, a child who left), TC-owned fields refused in MyWildflower, academics read
from TC, and a failed sync kept on the link.

`roles.test.ts` runs after `support.test.ts`, the same way. It covers the Roles tab under Staff: only the school's people,
Wildflower's list of roles (added once; startup tasks on request), holders and supporters from the current staff list,
"held since" restarting with a new holder, wishes saved one cell at a time, suggested holders that follow wishes and
spread the load, who divides the roles, and when the yearly review falls due.

`worksheets.test.ts` runs after `support.test.ts`, the same way. It covers Startup Journey worksheets (the school name
proposal and timeline reflection as screens: one name proposal per school, the opening year carried in from the School
profile, only the worksheet's own questions saved, who sees which school's, sending to Support@) and album prefill (the
Visioning and Planning Album templates seeded once, the Google Docs requests that write the school's facts into a new
copy without overwriting anything, and a copy still made when Google Docs fails). Google is a stub.


`finance-stripe.test.ts` covers reading Stripe (finance/stripe.ts) against a stand-in account: only restricted keys,
the sign-in calls, tuition by month, failed payments, open invoices, payouts, the connected-account header, and staging.
No database: `npx tsx server/platform/tests/finance-stripe.test.ts`. `finance.test.ts` also covers connecting Stripe by
key and by sign-in.

`finance-gusto.test.ts` covers reading Gusto (finance/gusto.ts) against a stand-in company: sign-in and the single-use
refresh, the company a token is for, payroll costs this fiscal year, the next payday, exclusion of employee data, and staging. No
database: `npx tsx server/platform/tests/finance-gusto.test.ts`. `finance.test.ts` also covers connecting Gusto.

`facilities-school.test.ts` and `facilities-shared-search.test.ts` use the same fixtures. They exercise
Teacher Leader access, simultaneous entry, web and connector confirmations, staff additions and withdrawals,
restorations, failures and new windows. They check the analysis and audit history for copied listings.

`facilities-working-plan.test.ts` needs a disposable database with the support, calendar and menu fixtures.
It covers the preview, confirmation, replacement and restoration of a school’s space costs through the
service and connector, including changes made while someone was reviewing the plan. Run
`node --import tsx shared/facilities/workingPlan.test.ts` for the companion calculations without a database.

`facilities-deal.test.ts` runs the same way as `service.test.ts`. It covers the deal tools on steps 6 to 8 of the facilities
toolkit: the letter of intent filled in from the toolkit (blanks kept and highlighted), saved versions and status, sharing
with facilities support (email captured), the Google Doc (a stand-in), the "facilities_ai" switch, uploaded documents and
their reviews, the question box with its net for high-stakes questions, flagged answers, and the staff-only guidance. It also
covers a review that can't hang: stopped at its deadline, run again once stuck, only the newest run saving, and one
left running marked failed when read and at startup. The model is a stand-in: nothing reaches the network.

`facilities-helpers.test.ts` runs the same way. It covers the toolkit's AI helpers: licensing answers read from the
city guide (kept with the guide until it is built again; the page fills only empty answers), a contractor quote split
into required to open and nice to have, the zoning first read and local funding (run in the background, kept for the
team, a stale run reads as failed), and the draft lease check: what it reads beyond the checklist (with the offer and the
negotiation tracker) and sharing it with facilities support. The model and mail are stand-ins.

`directory.test.ts` runs the same way. It covers the directory's link to Field Guide with a stand-in Field Guide (no
network): linking people and schools (dry run first), copying Field Guide's facts in and then only what changed, a school
that left the network, and directory edits sent to Field Guide (names to staff review, held from the copy meanwhile;
refusals marked failed). It adds stub `mywildflower.people` and `mywildflower.schools` tables if the database has none.

`mywildflower-tools.test.ts` runs the same way. It applies the platform SQL, adds a minimal `public.users` table if there
is none, and seeds its own MyWildflower tables in a throwaway schema. Through a real MCP client against the connector it
covers the MyWildflower tools that change things: each refuses another school's records and works on the person's own;
completing a step is refused while its milestone waits; next steps lists only milestones the server would accept (and
completes them to prove it); a decision, the team's own step, the profile and school profile; the school team and the
person's qualifications through a stand-in Field Guide (only their own record, as themselves); app feedback sent once;
app help; and which Library tools the connector exposes. It also covers the administrator tools (refused for everyone
else), the Library's staff tools (listed only for staff, refused at call time otherwise), the two-step preview and send
(board invitations and the letter of intent: made-up, used, expired, someone else's and out-of-date keys refused, the web
paths without a key), that no tool approves minutes, adopts, votes or records an outcome, school facts and the staffing
check (own school only), state rules and providers, starting a board, and the stage requests a finished milestone sends
to Field Guide (once per request key, and never holding up the milestone). It cleans up the board and project it makes.

`workflow-editor.test.ts` runs the same way and needs no platform tables (it seeds its own workflow tables in a throwaway
schema). It covers the workflow editor saving a milestone the way the editor screens send it (changed fields without a
`process` wrapper, as Rails accepted), a refused move answering with its reason, publishing a new version to a school,
and a rollout that breaks part-way being marked "Needs support" instead of staying "in progress".

`facilities-dealflow.test.ts` runs the same way as `facilities-deal.test.ts`. It covers the deal filling itself in on the
server: an LOI the school uploads for feedback (reviewed against the guideline, its must-haves and the lease checklist's
deal-breakers; sent to facilities support as the newest version of its letter, once), the tracker terms the landlord's
letter and signed lease reviews return, the uploaded LOI in the question box, upload links and lessons for the new kind,
and "Fill in from the listing" (editors only, the AI switch, a blocked site asking for the pasted text, nothing saved).

`facilities-listing.test.ts` needs no database or network: `npx tsx server/platform/tests/facilities-listing.test.ts`. It
covers reading a listing link safely: only public addresses (no localhost, private, link-local or cloud-metadata
addresses, including numeric and IPv6 spellings and names that resolve to them), only http(s) on the usual ports, no
credentials in the link, the page's words and structured data without its scripts, and the plain-language ask to paste
the listing's text when a site blocks automated reads.

`invite-fieldguide.test.ts` runs the same way and needs no platform tables (it seeds its own MyWildflower tables in a
throwaway schema, with a stand-in for Field Guide). It covers a school invite asking Field Guide first: the school and
founders linked to the records Field Guide finds or adds, the preview sending nothing, a second school for the same Field
Guide school refused, the choice when the founders lead more than one school, and nothing written when Field Guide fails.

`email-log.test.ts` runs the same way (it adds stand-in `public.users` and `mywildflower.users` tables if there are none,
and seeds its own MyWildflower tables in a throwaway schema). It covers the email log: each email logged per recipient
with SendGrid's message id, a failed send logged as failed, SendGrid's events moving the status forward only (a bounce
always wins, duplicates and other apps' events ignored), the signed webhook (refused without its key or a good
signature), invitations no longer copying support@, who sees a person's emails (administrators and the ops guide only),
and "Send invite again".
