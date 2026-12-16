# Board tool (/board)

A school board's year in one place: the calendar, meetings with agendas, invitations, plans to attend and
attendance, packets, minutes, resolutions, follow-ups, members and their onboarding, documents and policies,
and an optional public page for the school's website. Wildflower's board guidance (the Library's board
resources) is built into the defaults, and each step links to
the Library resource it comes from (`shared/board/content.ts`).

It runs as its own tool, like /facilities, behind the "board" beta switch (Admin > Beta access) for anyone
starting a board. Members someone invites can use their board without the switch.

## Pieces

- `shared/board/` — the guidance (`content.ts`), the school-year planner (`calendar.ts`) and the checks
  shown on the overview and each meeting (`checks.ts`). Pure functions, used by the server and the pages.
- `server/platform/sql/005_board.sql` — tables, row-level security and locks. Postgres decides who can see
  or change what: the board's managers and editors, view-only members, and Wildflower staff when the board
  shares with Wildflower. Approved minutes and adopted resolutions are locked in the database.
- `service.ts` — every change goes through here, from the web pages and from Claude's tools alike.
- `invites.ts` — calendar invitations (.ics, REQUEST and CANCEL) sent through SendGrid.
- `signin.ts` — the emailed sign-in link for board members, who get a board-only MyWildflower account
  (no person record, so they are not in the network directory).
- A board is part of its school: its id is the school's Field Guide id (`sql/044_board_is_the_school.sql`), one per
  school, with nothing to link. Older links with a board's former id find it (`GET /api/board/boards/:id/moved`).
- `fieldguide.ts` and `server/platform/sql/006_board_field_guide.sql` — the link to Field Guide, Wildflower's
  record of schools and people (Matt, Dec 11 2026: the board uses Field Guide's data, and board changes go back to
  update it). Starting a board from a Field Guide school fills in its details, teacher leaders and current board
  members (nobody is emailed). Then who joins or leaves the board, officers and terms, name corrections, approved
  minutes, adopted resolutions, and bylaws and policies are sent back through Field Guide's API for MyWildflower
  (Field Guide repo, `docs/mywildflower-board-api.md`). Each change waits in `board_fg_outbox`, written with the
  change itself, and is sent at once and again every few minutes until Field Guide takes it; the Settings tab
  shows what is waiting or failed. Name corrections land on Field Guide's Review queue for staff to accept.
- `routes.ts` — `/api/board`. `tools.ts` — the MyWildflower connector's `board_*` tools.
- `client/src/board/` — the pages.

## What it needs to run

- `SENDGRID_API_KEY` and `MW_MAIL_FROM` for invitations and sign-in links. Without a key, mail is only
  logged (subject line) and not sent.
- `APP_BASE_URL` so links in emails, and the links Field Guide keeps to minutes and resolutions, point at the right site.
- `FIELD_GUIDE_API_URL` (Field Guide's address) and `WFTLS_MYWILDFLOWER_API_TOKEN` (the same secret Field Guide
  has) for the Field Guide link. Without them the board works on its own and the Field Guide parts are hidden.
- The "board" beta switch turned on for the teacher leaders trying it.

## Rules Claude follows

Claude can plan the year, draft agendas, minutes and resolutions, record RSVPs for the signed-in person, and
update the calendar. It never approves minutes, adopts resolutions or invites people: those are the board's
own acts, done in the web app.

## Changes from Matt's first feedback (Dec 11 2026)

- A board is started by picking the school from Field Guide (when Field Guide is connected); a typed name isn't accepted.
- No meetings are made up. A new board is told no meetings are scheduled; managers add their own, or press
  "Propose a meeting schedule" to lay out Wildflower's rhythm for the planning horizon (unconfirmed until confirmed).
  A board whose meetings stop short of the horizon gets a reminder.
- Agenda items are reordered by dragging their handle.
- Voting members vote yes, no or abstain in the app on decision and consent items and on draft resolutions
  (`sql/007_board_votes.sql`); the item's counts follow the votes. Claude never votes.
- New boards share with Wildflower unless they turn it off.
