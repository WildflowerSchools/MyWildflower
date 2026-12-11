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
- `routes.ts` — `/api/board`. `tools.ts` — the MyWildflower connector's `board_*` tools.
- `client/src/board/` — the pages.

## What it needs to run

- `SENDGRID_API_KEY` and `MW_MAIL_FROM` for invitations and sign-in links. Without a key, mail is only
  logged (subject line) and not sent.
- `APP_BASE_URL` so links in emails point at the right site.
- The "board" beta switch turned on for the teacher leaders trying it.

## Rules Claude follows

Claude can plan the year, draft agendas, minutes and resolutions, record RSVPs for the signed-in person, and
update the calendar. It never approves minutes, adopts resolutions or invites people: those are the board's
own acts, done in the web app.
