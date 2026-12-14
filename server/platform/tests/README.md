These run against a real Postgres (not the app's database), as a non-superuser that owns the database,
like Neon's owner role. Seed a `users` table with tl1@school.org, tl2@other.org and
staff.member@wildflowerschools.org, plus matching `platform_identities` rows (the staff member's with hosted_domain
wildflowerschools.org), then: `DATABASE_URL=... npx tsx server/platform/tests/service.test.ts` and
`connector.test.ts`.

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

`roles.test.ts` runs after `support.test.ts`, the same way. It covers the Roles tab under Staff: only the school's people,
Wildflower's list of roles (added once; startup tasks on request), holders and supporters from the current staff list,
"held since" restarting with a new holder, wishes saved one cell at a time, suggested holders that follow wishes and
spread the load, who divides the roles, and when the yearly review falls due.
