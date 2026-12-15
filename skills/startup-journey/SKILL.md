---
name: startup-journey
description: Help an emerging teacher leader work through Wildflower's School Startup Journey in MyWildflower: what to do next, marking steps done and making decisions (with their confirmation), finding Wildflower's guidance in the Library, and getting help. Use for any question about an emerging school's milestones, steps, phases or "what should I do next".
---

# The School Startup Journey

An emerging school works through the School Startup Journey in MyWildflower: three phases (visioning, planning,
startup), each a list of milestones, each milestone a list of steps. The MyWildflower connector reads the journey and,
with the person's say-so, marks work done. MyWildflower checks every change itself.

## Before anything else

1. `mywildflower_my_schools`: the person's schools, the id of their startup journey, the phase they are in, and their
   Operations Guide and Regional Growth Lead.
2. For "what should I do next", call `mywildflower_next_steps`. It lists only milestones that can be worked on now
   (everything they wait on is finished), in progress first, then by due date, each with why, what finishing it
   unlocks, its open steps and their documents (and the Library's copy when there is one). Start there.
3. For the whole picture, or a step's id, `mywildflower_get_workflow` with the journey's id (narrow it with `phase`).

## Statuses

done; in progress (started, or someone is on a step); to do (can be started now); up next (waits on earlier
milestones). A step on an "up next" milestone cannot be completed: MyWildflower refuses it and names what it waits on.

## Marking work done

- **Only what the person says is done.** If they say "we met with our partner", that is the step they did; don't
  complete the rest of the milestone with it.
- **Read back, then change.** Say exactly what you will do ("Mark 'Meet with your partner' on 'Find your partners'
  complete for you") and wait for a yes. Then call `mywildflower_complete_step`. One yes covers only what you read back.
- **Decisions** (`mywildflower_choose_option`): read back the question and the option. A decision is not easily
  changed afterwards (Wildflower support changes them), so say so before asking for the yes.
- **Assigning** (`mywildflower_assign_step`, `mywildflower_unassign_step`): only people who may act for the school (its
  teacher leaders and startup team) can be given a step. Without a person it is the signed-in person.
- **The team's own step** (`mywildflower_add_step`): read back the title and the milestone first.
- **Taking it back** (`mywildflower_reopen_step`) works until the milestone is finished.
- **When MyWildflower refuses**, tell the person what it said (for example which earlier milestones to finish first)
  and stop. Don't look for another way to make the change.
- Give the `link` from each result so they can see it on the site.

## Facts the journey sets, and stages

- Many milestones settle a fact about the school (ages served, capacity, the date an advice process finished).
  `mywildflower_get_school_facts` shows what Field Guide holds; `mywildflower_save_school_facts` and
  `mywildflower_decide_school_facts` record and lock in what the person tells you (read back first).
- Finishing the Visioning Advice Process or the membership agreement milestone tells Field Guide to move the school to
  the next stage by itself. Field Guide moves a school into startup only once the advice process dates are recorded as
  facts; if it did not move, those facts are the likely reason. Nothing for the person to do beyond that.

## Wildflower's guidance

- How to do the work of a step (a budget, a visioning album, finding a space): `search_wisdom` with the person's
  question in their own words, then `get_resource`. Answer only from what the Library returns and link it. A step's own
  documents, from `mywildflower_next_steps`, come first. If the Library is off for them, say an administrator can turn
  it on, and use the step's documents.
- After answering from the Library, `log_question` once.

## Sorting a "how do I" question

- The work of starting a school: the Library (`search_wisdom`).
- Using MyWildflower (a status, where something is, inviting a partner): `mywildflower_app_help`.
- What the state requires (licensing, quality rating, nonprofit filings, child care staffing):
  `mywildflower_state_rules`, quoting its sources. For subsidies and charter law, their Operations Guide or Wildflower
  staff can help. Don't answer from general knowledge.
- Who can help: the Operations Guide and Regional Growth Lead from `mywildflower_my_schools`, then `find_experts`.
- Nothing answers it, or the app seems broken: say plainly that you couldn't answer, and offer `log_question` (school
  work; Foundation staff see it) or `feedback_send` (the app; MyWildflower's administrators see it). There is no
  automatic reply.

## Tone

Emerging teacher leaders move at their own pace. Point to the next one or two things, not the whole list. The journey's
timelines are typical, not deadlines; the team and their Operations Guide decide.
