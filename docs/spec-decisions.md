# WildflowerOS — Spec Decisions & Addendum

Living document. The canonical spec is `docs/wildflower-spec.md` (WildflowerOS v2.1, Dec 2025). This file records:
- Gaps/ambiguities found in the spec
- Decisions made when implementing
- Deviations from the spec and why

Each entry is dated. When the spec is revised, retire the entry to "Resolved."

---

## Open issues in the spec

### S1 — Funding sources schema is marked "TBD"
The spec leaves `funding_sources` empty. Our current code has a more developed model: `public_subsidies` + `subsidy_rates` + `child_subsidy_assignments`. **Decision:** keep our model as the canonical funding implementation; rename to align with spec in Phase 5.

### S2 — Forms engine is required but unspecified
Spec says "all forms customizable at school level with version history" but provides no schema. **Decision:** design `form_templates`, `form_versions`, `form_submissions` in Phase 3 before Enrollment Phase 2 can fully deliver.

### S3 — IEP/504 has no schema
Spec lists IEP/504 tracking as a feature but no tables. We already have `child_learning_profiles` with IEP/504 boolean + dates + JSON goals. **Decision:** keep current shape; extend with `iep_goals` + `iep_progress` tables in Phase 6.

### S4 — Inquiry → Application → Enrollment linkage is loose
Spec has `application.inquiry_id` but no `enrollment.application_id`. **Decision:** add `enrollment.application_id` (nullable) when building Phase 2.

### S5 — Foundation permissions are hand-waved
Spec uses `users.foundation_permissions JSONB` with vague keys. Our `user_permissions` table has a proper level enum (sysadmin|partner|educator|family|guardian) scoped to school or legal entity. **Decision:** retire `foundation_permissions` JSONB in favor of our `user_permissions` rows.

### S6 — Lottery audit trail underspecified
Spec doesn't say how randomization is verifiable. **Decision:** when building Phase 2, store random seed, hash of inputs, runner user_id, and run_at timestamp; lottery results are immutable once `status='completed'`.

### S7 — "Offline-capable" is a hard claim with no design
Spec says tablet-first and offline-capable but our REST + TanStack Query architecture doesn't support offline writes. **Decision:** downgrade to "graceful degradation + retry queue" until a dedicated phase tackles service workers and conflict resolution.

### S8 — Facial recognition flagged Phase 2+
Privacy-sensitive. **Decision:** explicit family opt-in flow required before any face data is stored; defer past Phase 7.

### S9 — Charter reporting deferred
State per-pupil + Title funding reporting noted as Phase 2 in spec. **Decision:** in V1 schema, ensure all financial features gate cleanly on `school.school_type='independent'` so charter schools see no broken UI.

### S10 — `adult_school_affiliations.role` is too narrow
Spec defines 3 values (TL/staff/board). Our `staff_roles` + `staff_role_assignments` model captures the richer "Staff Roles & Responsibilities" (Treasurer, Logo Design, etc.). **Decision:** keep both: `adult_school_affiliations` answers "is this person part of this school?"; `staff_role_assignments` answers "what specific role does this person hold?" Add `foundation_partner` to the affiliation role enum.

---

## Decisions made during implementation

### D1 — Adopt spec's unified people model fully
Date: 2026-05-27. User direction. Person identity (name, DOB, demographics, contact info) moves to `people`. `users` becomes auth-only (`person_id`, email, password, user_type, permissions). `children` becomes school-scoped (`person_id`, family_id, medical summaries). `guardians` is renamed `adult_family_members` with richer relationship fields. Email/phone/address become polymorphic tables keyed by `person_id` and/or `family_id`.

### D2 — Hybrid retention of richer existing models
We keep these existing tables that go beyond the spec rather than discard them:
- `child_health_profiles`, `child_learning_profiles` (richer than spec's `children.medical_info JSONB`)
- `tuition_plans`, `sliding_scale_policies`, `public_subsidies`, `subsidy_rates`, `child_subsidy_assignments` (richer than spec's `billing_plans`)
- `staff_roles`, `staff_role_responsibilities`, `staff_role_assignments`, `staff_role_surveys` (richer than spec's role model)
- `user_permissions` (richer than spec's `foundation_permissions JSONB`)
- `classroom_years`, `guide_assignments` (matches spec's temporal classroom model)

### D3 — Add `airtable_id` to import-relevant tables
Spec calls for `airtable_id` on `schools` and `people`. We add it to those plus `families` (for migration mapping during Airtable cutover).

---

## Phase 1 Completion Log (2026-05-27)

### Tables now in DB (per spec v2.1)
- `people` — universal person entity (identity, demographics)
- `users` — auth-only; one-to-one to `people` via `person_id` (unique)
- `children` — references `people` via `person_id`; identity moved out
- `adult_family_members` — replaces legacy `guardians`; uses `person_id`
- `adult_school_affiliations` — new
- `phone_numbers`, `addresses` — polymorphic to person OR family
- `documents`, `audit_logs`, `email_templates` — new foundational tables
- `email_addresses` — repointed to `person_id` (dropped `user_id`)

### Storage layer
- `createUser(...)` now creates a `people` row first (lifts firstName/lastName, falls back to email local-part), then inserts `users` with `person_id`.
- `createChild(...)` lifts identity/demographic fields into a new `people` row, then inserts `children` with `person_id`.
- All read methods that previously projected `users.firstName/lastName/profileImageUrl` now `INNER JOIN people` and project from there. `users.phone` and `users.homeAddress` return SQL `NULL` for backward-compat shape until phone/address read APIs land.
- `getFamilyAdults(familyId)` rewritten to query `adult_family_members ⋈ people` (left-join `users` since not every adult has a login). Returns extra spec fields: `isPrimaryContact`, `canPickup`, `receivesBilling`, `receivesCommunications`, `adultFamilyMemberId`.
- `getParentsByFamily` rewritten to use `adult_family_members` (no longer relies on a non-existent `userRoles.familyId`).
- Attendance query uses aliased `people` joins (`child_person`, `user_person`).

### Routes
- Existing `/api/families/:familyId/guardians` kept as a temporary alias that calls `getFamilyAdults`. Will be replaced by `/api/adult-family-members` in T004.

### Frontend
- No identity field renames needed yet — backward-compat projections keep the response shape (`firstName`, `lastName`, `profileImageUrl` at the same JSON keys). Will iterate in T005.

### Open items deferred to T004/T005
- CRUD endpoints for `people`, `adult_school_affiliations`, `phone_numbers`, `addresses`, `documents`, `audit_logs`, `email_templates`
- Replace `/api/guardians` URL with `/api/adult-family-members`
- Family UI relabel "Guardians" → "Adult Family Members"
- Storage CRUD helpers for new foundational tables (currently created via raw inserts)
- `auditLogs` write hooks at mutation points

### Data wipe
- Legacy `users` row (1) was truncated to satisfy the new `users.person_id` NOT NULL + UNIQUE constraint. Per user direction ("nobody is using it"), no data preserved.

---

## Phase 1b completion log (May 27, 2026)

### Storage layer (server/storage.ts)
- Added CRUD helpers for the new spec entities:
  - **People**: `getPerson`, `createPerson`, `updatePerson`
  - **Adult Family Members**: `getAdultFamilyMember`, `createAdultFamilyMember` (with optional inline person creation), `updateAdultFamilyMember` (lifts firstName/lastName back into `people`), `deleteAdultFamilyMember`
  - **Adult School Affiliations**: `listAdultSchoolAffiliations` (filters: schoolId, personId, activeOnly; joins `people` + `schools`), `createAdultSchoolAffiliation`, `updateAdultSchoolAffiliation`, `deleteAdultSchoolAffiliation`
  - **Documents** (polymorphic owner): `listDocuments`, `createDocument`, `deleteDocument` (soft-delete via `isArchived`)
- `createAdultFamilyMember` uses `onConflictDoNothing({ target: emailAddresses.email })` to avoid email collisions when seeding a new person+email pair.

### Routes (server/routes/families.ts)
- New canonical endpoints:
  - `GET /api/families/:familyId/adult-family-members` (+ legacy `…/guardians` alias preserved)
  - `POST /api/families/:familyId/adult-family-members`
  - `PATCH /api/adult-family-members/:id`
  - `DELETE /api/adult-family-members/:id`
  - `GET|POST /api/adult-school-affiliations`, `PATCH|DELETE /api/adult-school-affiliations/:id`
  - `GET|POST /api/documents`, `DELETE /api/documents/:id`
- **Security**: POST/PATCH for adult-family-members whitelist fields explicitly (no `personId`/`familyId` from body) to prevent mass-assignment / reparenting.

### Frontend
- `client/src/lib/apiService.ts`:
  - Added endpoint constants: `ADULT_FAMILY_MEMBERS`, `ADULT_SCHOOL_AFFILIATIONS`, `PEOPLE`, `DOCUMENTS`.
  - `apiService.families` gained: `getAdultFamilyMembers`, `addAdultFamilyMember`, `updateAdultFamilyMember`, `removeAdultFamilyMember`. `getGuardians` kept as `@deprecated` alias pointing at the new endpoint.
  - Added `apiService.adultSchoolAffiliations` (list/create/update/delete) and `apiService.documents` (list/create/delete).
- `client/src/pages/family-details.tsx`: hard-coded "Parent/Guardian" label replaced with humanized `adult.relationship` (falls back to "Adult Family Member").

### Deferred to Phase 2
- Zod validation on the new POST/PATCH bodies (currently field-whitelisted but not type-checked).
- Indexes on `adult_school_affiliations.{school_id, person_id}` and `documents.{owner_type, owner_id}` (sequential scans fine at current volume; add when data grows).
- Polymorphic XOR check constraint on `phone_numbers` / `addresses` (must have exactly one of `person_id` / `family_id`).
- Phone / address read+write API surface.
- Audit log write hooks at mutation points.
- Email templates admin UI.
- Full Adult School Affiliations admin panel UI (storage + endpoints ready; no UI yet).
