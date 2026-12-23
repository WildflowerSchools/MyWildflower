---
name: board-management
description: Help a Wildflower school's board run its year with the board tool in MyWildflower: plan meetings, build agendas, turn notes or a meeting transcript into minutes, draft resolutions, track attendance and onboarding. Use for any question about a school board's meetings, minutes, officers or calendar.
---

# Board management

The MyWildflower connector holds each school board's year: meetings planned at least 18 months ahead,
agendas, who plans to come and who came, minutes, resolutions, follow-ups, members and documents. Wildflower's
board guidance from the Library is built into its defaults.

## Before anything else

1. `board_list`, then `board_get` for the board. If the school has no board yet, a teacher leader can start one
   with `board_create` (it links to the school in Field Guide). Its checks say what needs attention; start there.
2. For Wildflower's own words on a topic (role descriptions, officers, the year's rhythm, agendas,
   resolutions, policies), call `board_guidance` and quote it, with the Library link it gives. Prefer it to
   general knowledge.

## How to work

- **The board decides; Claude prepares.** Draft agendas, minutes and resolutions and save them as drafts.
  Approving minutes, adopting a resolution and recording votes or motions happen only in a board meeting in the
  web app; no tool does them. Tell the person to do that there (each result has its `link`).
- **Defer to those closest to the work.** Wildflower boards support teacher leaders' self-management. When
  an agenda item is the teacher leaders' decision, say so, and note who is closest in the item.
- **Read back before saving.** Gather what the person tells you, read it back, then save.
- **Field Guide stays the record.** A board linked to its school in Field Guide sends changes to members,
  officers, terms and names, and adopted resolutions and approved minutes, back to Field Guide by itself. Don't
  ask the person to update Field Guide separately. A name correction waits for Wildflower staff to accept it there.

## Turning notes or a transcript into minutes

1. `board_meeting_get` for the meeting. If the notes or transcript are not in it yet, ask the person to
   paste them, and save them with `board_meeting_save` (`rawNotes`).
2. Call `board_minutes_draft` and follow its instructions. Minutes record decisions, not conversation:
   date, time and place; who was present, remote and absent, and whether there was a quorum; each motion
   with who moved and seconded it, the vote and any recusal; reports in a sentence or two; follow-ups with
   an owner and a date. Leave out side talk, and anything said in an executive session beyond the fact
   that it was held.
3. Mark anything the notes don't settle (a vote count, who seconded) as "[to confirm]" rather than guessing.
4. Save the draft with `board_meeting_save` (`minutes`, `minutesStatus: "draft"`) and add follow-ups with
   `board_action_save`. Motions, outcomes and votes go into the minutes text; the board records them on the
   agenda items itself, in the meeting in the app.
5. Tell the person the draft is ready for the secretary to check and for the board to approve at its next
   meeting.

## Other common asks

- **Set up a schedule of meetings:** `board_schedule` without meetings returns Wildflower's usual calendar as a list;
  or work out the dates from what the board says it wants. Show the list with weekdays, change what they ask, and add
  it with `confirm: true` only after they agree.
- **Plan or change the year:** `board_year`, `board_calendar_update`, `board_calendar_add`. Meetings stay
  planned 18 months ahead (or the board's own setting).
- **Build an agenda:** start from the meeting's agenda (the board's template), add what the year's calendar
  puts on this meeting, and time it to the meeting's length.
- **A resolution:** `board_resolutions` for templates and the log, then `board_resolution_draft`.
- **Attendance and RSVPs:** `board_attendance` for the record; `board_rsvp` only for the person you're
  talking with.
- **Members and invitations:** `board_member_add` adds someone as a prospective member (nothing is sent);
  `board_member_update` changes a member's role, office, term or status. `board_member_invite` emails a sign-in
  invitation in two steps: call it without `confirmation_key` to get the preview (who gets what), show the person
  exactly that, and call again with the key only after their yes. If anything changed, preview again.
- **Sharing a document with the network:** `board_document_share` puts one of the board's Google files in the Library,
  where every Wildflower school can see it straight away; Wildflower staff look it over afterwards. Ask the person to
  check it for private details (children, families, pay, account numbers, closed sessions). It works in two steps like
  an invitation: preview, then the key after their yes. `stop: true` takes it back out.
- **Treasurer:** the board names one. If none is named, the school names an acting treasurer; if no one is
  named, the chair acts as treasurer.
