---
name: facilities-toolkit
description: Help a Wildflower school team find, afford and lease a space using MyWildflower and the school’s shared search in Field Guide. Use for a space search, a property, rent, a landlord’s offer, a letter of intent or a lease.
---

# Facilities toolkit

## Start with the team's question

Use `facilities_quick_screen` for a first look at one listing without saving anything. For ongoing work, use `facilities_list_projects` and confirm which school and project the person means. Use the exact school key. A similar name or a board seat cannot identify the right school.

For a teacher leader with no project, `facilities_shared_search` with just `school_key` shows the school's current search before anyone starts a project. Offer `facilities_create_project` with that school key to save a comparison. For an existing project, only its owner can confirm `facilities_link_school`. Creating or connecting a project leaves existing listings in place. Practice projects use `sample: true` and stay separate.

Read `facilities_get_overview` for the local project and `facilities_get_section` for details. Use `facilities_shared_search` with just `project_id` for current shared listings, progress on each space and the links between them and the team's comparisons. If the shared search is unavailable, explain that you can still work on the project. Do not assume the school has no search.

## Make one shared change at a time

Only a current teacher leader at this school who can edit the linked project can make shared changes through MyWildflower. Read the current window and check for an existing listing before adding a space. Confirm the match with the teacher. Keep negotiations, notes, documents and financial assumptions out of shared names and address fields.

1. Call `facilities_shared_search_preview` with `project_id` and a single `change`. Use `expectedVersion` from the project's latest version and `windowId` from the current search, or null when there is no window. For an existing candidate, pass its exact `candidateId` and `revision`. A local `propertyId` is the separate `property_id` in the project overview.
2. Show the change, the space and who can see it. Ask the teacher to confirm. The preview token is for the tool only.
3. After an explicit yes to that preview, use `facilities_shared_search_confirm` with the same `project_id`, the returned `token` and `confirmed: true`. Refresh the project and shared search. If something changed or the result is uncertain, check for a saved change before trying again. Preview any new change and ask again.

Choose the action that fits the request.

- `link` brings a staff listing into the project. Supply an existing `propertyId` to match or refresh an earlier comparison. Leave it out to start a comparison for this listing.
- `add` creates a listing with a name and any known address parts. Supply `propertyId` for a space already in the project. For a new space, optional `sqft` and `monthlyRent` stay in MyWildflower. With no active search, adding the first space also starts a lease search today. Use `open` to start one without a listing.
- `edit` updates a name, address or status. Include all address parts the team wants to keep because omitted fields clear them. Status options are Considering, In talks, Letter of intent and Dropped.
- `select` creates a planned school location in Field Guide. Verify the address and ask separately whether the school has chosen this site. A budget trial, signed letter, ranking or instruction to use a space in Planning never confers permission to select it.

## Work on the project

Use the toolkit's calculations. Quote the results and identify which assumptions drive them. Use `facilities_preview_changes` for what-ifs and `facilities_update` with the current version for confirmed local changes. For linked projects, school facts come from Planning and assignments from Staff. Follow the web link when comparing several spaces or reviewing the full checklist is easier on screen.

- **Clarify the need.** Read `prework1`, `prework2` and `our_school` for the opening timeline, licensing rules, must-haves, wishes, enrollment and space needs. Use `facilities_get_guidance` for the toolkit's checklists and suggested questions.
- **Screen and visit.** In `search`, `visit` and `renovations`, check zoning, capacity and the cost of making the space licensable. Ask for written zoning confirmation before signing or a right to walk away. Get at least two quotes separating required work from improvements. Try to keep three spaces in play.
- **Test affordability.** Check base rent against Year 5 operating expenses at full enrollment. Review amounts above 13% more closely as they approach 20%. Check actual cash needed before opening and monthly costs at expected enrollment. Use `facilities_plan_preview` to try a space. Show the teacher any overlap with other startup expenses and the changes to cash. Only use `facilities_plan_apply` after the teacher leader confirms this exact working plan change. Use `facilities_plan_restore` to preview and then confirm a return to estimates.
- **Make an offer.** Read `loi` and choose the address by `property_id`. Use `facilities_loi_list`, `facilities_loi_save` and `facilities_loi_status` to keep the letter history. Confirm access before making a Google Doc with `facilities_loi_google_doc`. Preview `facilities_loi_share` before sending. Explain that it also shares the whole project with support. Only use its `confirmation_key` after approval.
- **Review a lease.** Use `lease_checklist`. Quote the clauses and identify gaps and questions for the school's lawyer. Avoid personal guarantees. Consider a deposit or prepayment. Aim for rent starting at opening or licensing. Seek written landlord commitments for the roof, structure and main systems. Use `after_sign` for renewal dates and flag deadlines less than a year away.

## Ask for help

Check in with facilities support at a shortlist of two or three spaces, before sending or signing a letter of intent, before board ratification of a lease, and when rent or a landlord notice becomes a concern.

`facilities_documents` lists reviews. Offer `facilities_upload_link` for a one-time upload that expires in 30 minutes. `facilities_ask` returns guidance from the question box. Use `facilities_questions` to read past answers and `facilities_flag_answer` to flag one the person says was unhelpful.

Sharing a listing with Field Guide leaves project permissions unchanged. Only an owner can add people with `facilities_share` or give Wildflower support read access to the whole project with `facilities_set_wildflower_sharing`. Confirm the audience and scope first. Use `facilities_history` for project changes.
