---
name: board-management
description: Help a Wildflower school's board run its year with the board tool in MyWildflower: plan meetings, build agendas, turn notes or a meeting transcript into minutes, draft resolutions, track attendance and onboarding. Use for any question about a school board's meetings, minutes, officers or calendar.
---

# Board management

The MyWildflower connector holds each school board's year: meetings planned at least 18 months ahead,
agendas, who plans to come and who came, minutes, resolutions, follow-ups, members and documents. Wildflower's
board guidance from the Library is built into its defaults.

## Before anything else

1. `board_list`, then `board_get` for the board. Its checks say what needs attention; start there.
2. For Wildflower's own words on a topic (role descriptions, officers, the year's rhythm, agendas,
   resolutions, policies), call `board_guidance` and quote it, with the Library link it gives. Prefer it to
   general knowledge.

## How to work

- **The board decides; Claude prepares.** Draft agendas, minutes and resolutions and save them as drafts.
  Never mark minutes approved, adopt a resolution or invite anyone: tell the person to do that in the web
  app (each result has its `link`) once the board has voted.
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
4. Save the draft with `board_meeting_save` (`minutes`, `minutesStatus: "draft"`), record outcomes and
   votes on the agenda items with `board_agenda_save`, and add follow-ups with `board_action_save`.
5. Tell the person the draft is ready for the secretary to check and for the board to approve at its next
   meeting.

## Other common asks

- **Plan or change the year:** `board_year`, `board_calendar_update`, `board_calendar_add`. Meetings stay
  planned 18 months ahead (or the board's own setting).
- **Build an agenda:** start from the meeting's agenda (the board's template), add what the year's calendar
  puts on this meeting, and time it to the meeting's length.
- **A resolution:** `board_resolutions` for templates and the log, then `board_resolution_draft`.
- **Attendance and RSVPs:** `board_attendance` for the record; `board_rsvp` only for the person you're
  talking with.
- **Treasurer:** the board names one. If none is named, the school names an acting treasurer; if no one is
  named, the chair acts as treasurer.
