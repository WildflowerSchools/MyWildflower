These run against a real Postgres (not the app's database), as a non-superuser that owns the database,
like Neon's owner role. Seed a `users` table with tl1@school.org, tl2@other.org and
staff.member@wildflowerschools.org, plus matching `platform_identities` rows, then:
`DATABASE_URL=... npx tsx server/platform/tests/service.test.ts` and `connector.test.ts`. Wildflower staff are the
people on the staff list (`platform.program_staff`); the tests that need a staff member put staff.member on it.

`staff.test.ts` runs the same way. It covers the Wildflower staff list copied from Field Guide (a stand-in): every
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

`board-sharing.test.ts` runs after `board.test.ts`, the same way. It covers sharing a board document with the network
through the real Library code (it applies the Library's migrations and seed): up at once and in the staff queue, kept or
taken down by staff, stopped by the board, and refused when the file can't be read. Google is a stand-in.

`board-fieldguide.test.ts` runs after `board.test.ts`, the same way. It covers the Field Guide link with a stand-in
Field Guide (no network): starting a board from a Field Guide school, updating from it again, and sending back a new
director, an officer change, a name correction, someone leaving, bylaws (with a retry when Field Guide can't be
reached), an adopted resolution, and a failure that is fixed and tried again.

`staging.test.ts` covers the staging switch (server/staging.ts): staff-only sign-in, the email allowlist, refused outside
writes and the background jobs. It needs no database: `npx tsx server/platform/tests/staging.test.ts`.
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

`your-schools.test.ts` needs no database or network: `npx tsx server/platform/tests/your-schools.test.ts`. It covers Your
Schools (server/mywildflower/api/supported.ts) with a stand-in Field Guide: only current support assignments count,
every status and stage is listed, schools are found in MyWildflower by Field Guide id or Airtable id to link their
dashboards, and a person already linked to Field Guide skips the match.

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

`invite-fieldguide.test.ts` runs the same way and needs no platform tables (it seeds its own MyWildflower tables in a
throwaway schema, with a stand-in for Field Guide). It covers a school invite asking Field Guide first: the school and
founders linked to the records Field Guide finds or adds, the preview sending nothing, a second school for the same Field
Guide school refused, the choice when the founders lead more than one school, and nothing written when Field Guide fails.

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

`email-log.test.ts` runs the same way (it adds stand-in `public.users` and `mywildflower.users` tables if there are none,
and seeds its own MyWildflower tables in a throwaway schema). It covers the email log: each email logged per recipient
with SendGrid's message id, a failed send logged as failed, SendGrid's events moving the status forward only (a bounce
always wins, duplicates and other apps' events ignored), the signed webhook (refused without its key or a good
signature), invitations no longer copying support@, who sees a person's emails (administrators and the ops guide only),
and "Send invite again".
