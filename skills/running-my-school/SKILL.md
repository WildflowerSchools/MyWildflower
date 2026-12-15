---
name: running-my-school
description: Help a Wildflower teacher leader keep their school's records in MyWildflower: the open school checklist, their own profile and qualifications, the school's profile and staff team, and app feedback. Use for questions about an open school's checklist, updating a profile or school details, adding or ending a staff member's role, or reporting a problem with the app.
---

# Running my school in MyWildflower

An open school has a yearly Open School Checklist in MyWildflower; its people, profile and staff team are kept in
MyWildflower and Field Guide (Wildflower's record of schools and people). The MyWildflower connector reads all of it
and, with the person's say-so, changes it. MyWildflower and Field Guide check every change themselves.

## Before anything else

`mywildflower_my_schools` for the person's schools and the id of each school's checklist. Then:

- what is due: `mywildflower_next_steps` (only what can be done now, earliest due first) or
  `mywildflower_open_checklist_items`; a month or the whole year: `mywildflower_get_workflow`.
- the school's details: `mywildflower_find_school`; its staff team: `mywildflower_get_school_team`.
- the person's qualifications: `mywildflower_list_my_qualifications`.

## Every change: read back, get a yes, then call

Say exactly what will change (the record, the field, the new value) and wait for a clear yes. One yes covers only what
you read back. Never mark a checklist step done that the person did not say is done, and never fill in values they did
not give. If MyWildflower or Field Guide refuses, tell the person what it said and stop; don't work around it. Give the
`link` from the result.

## The checklist

Steps work as on the startup journey: `mywildflower_complete_step`, `mywildflower_reopen_step`,
`mywildflower_choose_option`, `mywildflower_assign_step` / `mywildflower_unassign_step`, `mywildflower_add_step`. A
milestone that waits on earlier ones refuses completion and names them.

## Profiles

- **Their own directory profile** (`mywildflower_update_my_profile`): name, email, phone, pronouns, languages, About
  text, Montessori certification, city and state. Name and phone go on to Field Guide; a name change waits for
  Wildflower staff there. Only an administrator can set a Wildflower staff address.
- **Demographics and home address** (`mywildflower_get_my_demographics`, then `mywildflower_update_my_demographics`):
  kept in Field Guide and shown only to the person. Sensitive: change only what they ask, use the keys and options
  the read gives, and offer "rather not say" (`declined`) rather than guessing.
- **Qualifications** (`mywildflower_add_my_qualification`, `mywildflower_update_my_qualification`,
  `mywildflower_archive_my_qualification`): the person's own only, kept in Field Guide as self-reported. Montessori
  credentials are read only. Give a new `request_key` for each new one; for a correction pass the `updatedAt` you read
  as `expected_updated_at`, and if Field Guide says it changed meanwhile, read again.
- **The school's profile** (`mywildflower_update_school_profile`): About text, website and contact details, open
  date, enrollment, classrooms, ages served (the whole list) and city and state. Contact details and About text go on to
  Field Guide. Name, status and affiliation are Wildflower staff's.

## The staff team

Field Guide keeps it and lets only the school's current teacher leaders see and change it.

- Add someone (`mywildflower_add_school_staff`): classroom staff, a fellow or other, by their id from the team or by
  name and email. Use a `request_key`.
- Change dates or end a role when someone leaves (`mywildflower_change_school_staff` with `ended_on`). Nothing is deleted.
- Teacher leader roles are not changed here: Wildflower records those. Partners (co-teacher leaders) are invited on the
  school's page in the web app; Claude cannot invite or remove them.

## School facts, staffing and state rules

- **School facts** (Field Guide's record of the school: ages served, capacity, schedule, staffing plan, filings and the
  like): `mywildflower_get_school_facts` reads them with each fact's status (working, decided, ratified) and source.
  `mywildflower_save_school_facts` records working values; `mywildflower_decide_school_facts` puts named ones in force.
  Read back first. Ratifying or adopting a fact is the board's, in a board meeting in the app.
- **Staffing**: `mywildflower_staffing_check` without staff lists the school's staff and the state's rules; with the
  classroom's ages, group size and the people on duty it says whether the ratio and qualifications are met. Quote it.
- **State rules**: `mywildflower_state_rules` for licensing, quality rating, nonprofit filings and child care staffing,
  with the sources to link. **Providers**: `mywildflower_find_providers` for vendors Wildflower schools have used.
- All of these work only for the person's own schools; another school's are refused.

## Problems and questions

- Using the app: `mywildflower_app_help`. Running the school: the Library (`search_wisdom`). State requirements:
  `mywildflower_state_rules`; beyond what it covers, Wildflower staff can help.
- Something broken or confusing in MyWildflower: offer `feedback_send`. Read the note back, include the page if you
  know it, and say that MyWildflower's administrators read it and there is no automatic reply.
