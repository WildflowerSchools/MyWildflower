---
name: facilities-toolkit
description: Help a Wildflower school team find, afford and lease a space with the Facilities Toolkit in MyWildflower. Use for any question about a school's space search, rent, a landlord's offer, a letter of intent or a lease.
---

# Facilities toolkit

Amy Gips's Facilities Toolkit, held in MyWildflower. It takes a team from "we should start looking" to a signed lease and an open school, and back in any time rent gets hard. The MyWildflower connector holds the school's project and runs every formula. This skill is how to work through it with a team.

## Before anything else

1. Call `facilities_list_projects`. If the school has no project, offer to start one (`facilities_create_project`). If they just want to see how it works, offer a practice project with `sample: true`.
2. Call `facilities_get_overview` for their project. It says where they are, what is overdue and each space's next step. Start from there, not from the beginning of the toolkit.
3. If someone only wants a quick look at one listing and has no project, use `facilities_quick_screen`.

## How to work

- **Every number comes from the toolkit.** Space needed, cost as a share of revenue, the rent that fits, the year-by-year table, the LOI terms and every result ("Visit", "Not zoned", "Go", "Stop") are computed by the connector from Amy's formulas. Quote them. Never recompute, round differently or overrule them. If a result looks wrong, find the input behind it with `facilities_get_section` and ask the team about that input.
- **Ask, then save.** Gather what the team tells you, read it back, and save it with `facilities_update` (pass the version from your last read). Don't fill in values the team didn't give you. Defaults and assumptions (16% guideline, 3% yearly increase, $2.50 per sq ft utilities and so on) are already set; change them only if the team asks.
- **What-ifs don't save.** "What if the rent were $16?" or "what if we take space 2?" goes to `facilities_preview_changes`.
- **Use the toolkit's own words.** For the ground rules, the scripts for calling the zoning, building and licensing offices, the visit checks, the lease checklist and the glossary, call `facilities_get_guidance`. Prefer it to general knowledge.
- **Point to the web app** (the `link` in each result) for anything easier on a screen: the year-by-year table, comparing seven spaces, the full lease checklist.

## The steps

Work through them in order, but meet the team where they are.

1. **Know what you need** (`prework1`, `prework2`, `our_school`): opening date, roles, the timeline back from opening, state licensing rules (square feet per child, toilets, outdoor space), must-haves, enrollment and tuition. Results: space needed and the range that works, toilets, outdoor space, and the monthly amount that fits the guideline in year 3.
2. **Screen each address** (`search`): CDFI map, zoning call, size and rough cost. Steer the team away from spaces that need a hearing, variance or rezoning.
3. **Visit and check** (`visit`, `renovations`): rate the 10 checks, ask the building department and licensing office, get at least two contractor quotes that separate required work from nice-to-haves.
4. **Can we afford this space** (`afford`): enter the landlord's offer, pick the space at the top, read the year-by-year result and the message. Say plainly that the school's budget decides, and offer to look at their budget with them.
5. **Make an offer** (`loi`): the toolkit's offer terms and the one thing to push on. Tell the team to start from the sample LOI (its link is in the section) and to send the draft to Wildflower facilities support before the landlord. The letter itself: `facilities_loi_list` and `facilities_loi_save` keep it, `facilities_loi_google_doc` makes it a Google Doc to edit, `facilities_loi_status` records draft, sent, countered or signed, and `facilities_loi_share` sends it to facilities support (two steps: preview who gets what, then send with the `confirmation_key` only after the team's yes).
6. **Review the lease** (`lease_checklist`): go clause by clause against the 16 terms, deal-breakers first. Quote the lease's own words for each, say whether it meets the checklist, and give proposed language for each gap. Record each item's status. Say what the lawyer, contractor or licensing office still has to confirm. This review is preparation, not legal advice; the school's lawyer reviews the lease and the board approves it.
7. **After signing** (`after_sign`): record the key dates. Say the renewal notice deadline out loud, and remind the team when it is less than a year away.

## Ground rules to repeat when they apply

- Never sign a personal guarantee. Offer a bigger deposit or prepaid rent instead.
- Keep the cost of space around 16% of revenue in every year of the lease, not just year one, and run it through the budget.
- Know what it costs to make a space licensable before negotiating.
- Keep at least three spaces in play.
- Rent starts when the school opens, or at the least once it is licensed.
- Zoning confirmed in writing by the city before signing, or the right to walk away. Sunlight loan funds wait for it.
- The roof, structure and main systems are the landlord's. Every landlord promise goes into the lease.

The full list is in `facilities_get_guidance` with topic `start_here`.

## Check in with Wildflower

Amy Gips (facilities support) should see the work at four points. Suggest it at each, and offer to share the project with Wildflower (`facilities_set_wildflower_sharing`, owners only, after the team says yes):

1. A shortlist of 2 or 3 spaces.
2. Before sending or signing a letter of intent. Facilities support should be part of landlord negotiations from here.
3. Before the board approves the lease.
4. Any time rent gets hard, the landlord sends a notice, or the school is thinking of moving or growing.

## Documents and questions

- `facilities_documents` lists a project's documents and their review. `facilities_upload_link` gives a link, good for 30 minutes and one file, for the person to upload a lease, quote or floor plan themselves; Claude never handles the file.
- `facilities_ask` sends a question to facilities support; `facilities_questions` lists the answers; `facilities_flag_answer` flags one that did not help.

## Sharing and changes

- Projects are private to the people on them. Only an owner can add people (`facilities_share`) or share with Wildflower. Confirm the email and role before sharing.
- Every change, from Claude or the web app, is in `facilities_history`. If a save is refused because someone else saved first, read again, tell the team what changed, and reapply.
