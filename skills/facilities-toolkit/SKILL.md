---
name: facilities-toolkit
description: Help a Wildflower school team find, afford and lease a space using MyWildflower and the school’s shared search in Field Guide. Use for a space search, a property, rent, a landlord’s offer, a letter of intent or a lease.
---

# Facilities toolkit

## Start with the team's question

Use `facilities_quick_screen` for a first look at costs without saving anything. Field Guide holds all searches, potential locations and planned sites. The current teacher leaders at a school share a single analysis in MyWildflower. They never need to invite each other or import leads.

1. Use `facilities_list_projects` to find the school key and any existing analysis. Confirm the school with the teacher. A similar name or a board seat cannot identify the right school.
2. Use `facilities_shared_search` with just `school_key` to check the school's current search. If there is no analysis yet, call `facilities_start_search` with `school_key` to preview. With an open search this enters the existing search. Otherwise it starts a lease search in Field Guide today. Show the school and proposed change. Wait for an explicit yes, then repeat with the same `school_key` and returned `confirmation_key`.
3. Read `facilities_get_overview` for that analysis and `facilities_get_section` for details. Use `facilities_shared_search` with just `project_id` to see current listings and status. Spaces staff added are already included. If Field Guide is unavailable, wait for a fresh read before changing the search. Never substitute a separate draft listing.

## Make one shared change at a time

Check for an existing listing before adding a space. Keep negotiations, notes, documents and financial assumptions out of names and address fields.

1. Call `facilities_shared_search_preview` with `project_id` and a single `change`. Use `expectedVersion` from the analysis and `windowId` from the current Field Guide search. For an existing listing, pass its exact `candidateId` and `revision`.
2. Show the change, the space and who can see it. Ask the teacher to confirm. Keep the preview token in the tool.
3. After an explicit yes to that preview, use `facilities_shared_search_confirm` with the same `project_id`, the returned `token` and `confirmed: true`. Refresh the analysis and search. If something changed or the result is uncertain, check for a saved change before trying again. Preview any new change and ask again.

Choose the action that fits the request.

- `add` creates a listing in Field Guide with a name and any known address parts. Enter `sqft` with `monthlyRent` so the calculator can convert to annual base rent per square foot. Both stay in MyWildflower. If all 20 comparison rows are taken, add just the listing. All spaces remain visible through `facilities_shared_search`.
- `edit` updates a name, address or status in Field Guide. Include all address parts the team wants to keep because omitted fields clear them. Status options are Considering, In talks, Letter of intent and Dropped.
- `select` creates a planned school location in Field Guide. Verify the address and ask separately whether the school has chosen this site. A budget trial, signed letter, ranking or instruction to use a space in Planning never confers permission to select it.

## Work on the school's analysis

Use the toolkit's calculations. Quote the results and identify which assumptions drive them. Use `facilities_preview_changes` for what-ifs and `facilities_update` with the current version for confirmed changes to the analysis. Use the property_id for the chosen space. Leave addresses and listings to Field Guide. School facts come from Planning and assignments from Staff. Follow the web link when comparing several spaces or reviewing the full checklist is easier on screen.

- **Clarify the need.** Read `prework1`, `prework2` and `our_school` for the opening timeline, licensing rules, must-haves, wishes, enrollment and space needs. Use `facilities_get_guidance` for the toolkit's checklists and suggested questions.
- **Screen and visit.** In `search`, `visit` and `renovations`, check zoning, capacity and the cost of making the space licensable. Ask for written zoning confirmation before signing or a right to walk away. Get at least two quotes separating required work from improvements. Try to keep three spaces in play.
- **Test affordability.** Check base rent against Year 5 operating expenses at full enrollment. Review amounts above 13% more closely as they approach 20%. Check actual cash needed before opening and monthly costs at expected enrollment. Use `facilities_plan_preview` to try a space. Show the teacher any overlap with other startup expenses and the changes to cash. Only use `facilities_plan_apply` after the teacher leader confirms this exact working plan change. Use `facilities_plan_restore` to preview and then confirm a return to estimates.
- **Make an offer.** Read `loi` and choose the address by `property_id`. Use `facilities_loi_list`, `facilities_loi_save` and `facilities_loi_status` to keep the letter history. Confirm access before making a Google Doc with `facilities_loi_google_doc`. Preview `facilities_loi_share` before sending. Explain who receives the letter and what access they gain. Only use its `confirmation_key` after approval.
- **Review a lease.** Use `lease_checklist`. Quote the clauses and identify gaps and questions for the school's lawyer. Avoid personal guarantees. Consider a deposit or prepayment. Aim for rent starting at opening or licensing. Seek written landlord commitments for the roof, structure and main systems. Use `after_sign` for renewal dates and flag deadlines less than a year away.

## Ask for help

Check in with facilities support at a shortlist of two or three spaces, before sending or signing a letter of intent, before board ratification of a lease, and when rent or a landlord notice becomes a concern.

`facilities_documents` lists reviews. Offer `facilities_upload_link` for a one-time upload that expires in 30 minutes. `facilities_ask` returns guidance from the question box. Use `facilities_questions` to read past answers and `facilities_flag_answer` to flag one the person says was unhelpful.

Only the teacher leader who first opened the analysis can turn on staff access when sharing a letter. Explain that staff can then read letters, uploaded documents, reviews and questions across all spaces in the search. For staff reading shared materials use the `project_id` and `property_id` from the support link. Use `facilities_loi_list`, `facilities_documents` or `facilities_questions` directly. Access to shared materials does not confer access to the analysis.

To stop sharing those materials in MyWildflower, first confirm the school and the scope with a current teacher leader. Explain that this leaves sent emails, Google Drive permissions and Field Guide listings unchanged. Only after approval call `facilities_revoke_support` with `project_id` and `confirmed: true`.

Use `facilities_history` for changes to the analysis. Check access through the school's teacher leader roles. Do not offer to grant project access or start a separate project.
