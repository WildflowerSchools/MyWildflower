// Only the school working plan changes here. Keep the original estimates intact,
// including the one-time costs, so replacement and restoration never stack costs.
import { computeAll } from "@shared/facilities/calc";
import { withPlanning } from "@shared/facilities/planning";
import { propertyIndex, propertyView } from "@shared/facilities/property";
import type { SharedSearch } from "@shared/facilities/sharedSearch";
import { makeFacilityDraft, readFacilityDraft, validateStartupOverlap, type FacilityDraft, type StoredFacilityDraft } from "@shared/facilities/workingPlan";
import type { FacilityImpact, FacilityPreview } from "@shared/facilities/workingPreview";
import { fingerprint } from "../confirm";
import { asUser, type Q } from "../db";
import { foundingPlan } from "../plan/founding";
import { schoolFacts } from "./planning";
import { FacilitiesError, readAnalysis, type Source } from "./service";

export type { FacilityPreview } from "@shared/facilities/workingPreview";

interface Choice { propertyId: string; startupOverlap?: number }
interface Confirmation { planRevision: string; confirmed: boolean }
interface Apply extends Choice, Confirmation { expectedVersion: number; action?: "apply" }
interface PlanRow {
  school_key: string;
  answers: Record<string, unknown>;
  facility_draft: StoredFacilityDraft | null;
  stamp: string;
}

async function run(userId: string, fn: (q: Q) => Promise<FacilityPreview>): Promise<FacilityPreview> {
  try { return await asUser(userId, fn); }
  catch (e: any) {
    if (e?.code === "42501") throw new FacilitiesError("You no longer have permission to change this school’s plan.", 403);
    throw e;
  }
}

async function readPlan(q: Q, key: string, lock: boolean) {
  if (typeof key !== "string" || !key.trim() || key.length > 100) throw new FacilitiesError("Choose a school.");
  const [permission] = await q("SELECT wf_facility_plan_tl($1) AS allowed", [key]);
  if (!permission?.allowed) throw new FacilitiesError("Only a current teacher leader at this school can change the working plan.", 403);
  // Keep the full PostgreSQL timestamp precision even for edits in the same millisecond.
  const [row] = await q<PlanRow>(`SELECT school_key, answers, facility_draft, updated_at::text AS stamp
    FROM plan_exercises WHERE school_key = $1 ${lock ? "FOR UPDATE" : ""}`, [key]);
  if (!row) throw new FacilitiesError("Save your school’s estimates in Planning first.", 409);
  return row;
}

function impact(row: PlanRow, draft: FacilityDraft | null): FacilityImpact {
  const p = foundingPlan(row.answers, 5, draft);
  return {
    missing: p.missing,
    peakStartupFundingNeed: p.peakStartupFundingNeed,
    years: p.years.map(({ net, cashChange, facility, cumulativeCash }) => ({ net, cashChange, facility, cumulativeCash })),
  };
}

// The preview and save happen at different times. Bind the confirmation to the
// person, both revisions, the exact property and overlap, and the visible impact.
const costs = (draft: FacilityDraft | null) => draft && { ...draft, appliedAt: undefined };
function compare(userId: string, row: PlanRow, proposed: FacilityDraft | null, candidateRevision?: string): FacilityPreview {
  const current = readFacilityDraft(row.facility_draft);
  const before = impact(row, current), after = impact(row, proposed);
  // A staff-side correction can change the site without changing the local
  // comparison version. Bind that revision to the preview only.
  const intent = fingerprint({ userId, school: row.school_key, answers: row.answers, proposed: costs(proposed), candidateRevision, after });
  const planRevision = intent + "." + fingerprint({ intent, current, stamp: row.stamp, before });
  const other = row.answers.startupCosts;
  const startupCosts = typeof other === "string" ? Number(other.replace(/[$,\s]/g, "")) : Number(other);
  return {
    schoolKey: row.school_key, projectVersion: proposed?.projectVersion ?? current?.projectVersion ?? 0,
    planRevision, current, proposed, startupCosts: Number.isFinite(startupCosts) ? Math.max(0, startupCosts) : 0,
    before, after, changed: false,
  };
}

function confirm(input: Confirmation) {
  if (input?.confirmed !== true || typeof input.planRevision !== "string" || !input.planRevision) {
    throw new FacilitiesError("Preview the change and confirm it before updating Planning.");
  }
}

async function save(q: Q, userId: string, row: PlanRow, preview: FacilityPreview, revision: string, source: Source, candidateRevision?: string): Promise<FacilityPreview> {
  const { proposed, current } = preview;
  // A retry after a successful save leaves the first timestamp and audit entry
  // alone. A changed choice must always match a fresh preview.
  const unchanged = fingerprint(costs(current)) === fingerprint(costs(proposed));
  const retry = unchanged && /^[a-f0-9]{32}\.[a-f0-9]{32}$/.test(revision)
    && revision.split(".")[0] === preview.planRevision.split(".")[0];
  if (revision !== preview.planRevision && !retry) throw new FacilitiesError("The plan or the terms changed. Preview the change again.", 409);
  if (unchanged) return { ...preview, proposed: current };
  // Persist costs and identifiers only. The display label never belongs in the snapshot.
  const { address: _label, ...snapshot } = proposed ?? {};
  const [saved] = await q<PlanRow>(`UPDATE plan_exercises
    SET facility_draft = $2::jsonb, updated_by = wf_me(), updated_at = clock_timestamp()
    WHERE school_key = $1 AND updated_at = $3::timestamptz
    RETURNING school_key, answers, facility_draft, updated_at::text AS stamp`,
  [row.school_key, proposed ? JSON.stringify(snapshot) : null, row.stamp]);
  if (!saved) throw new FacilitiesError("Planning changed. Preview the change again.", 409);

  // A school can undo the choice after losing access to the original search.
  // The shared project history never contains Planning or compensation data.
  const related = proposed ?? current;
  if (related) {
    await q(`INSERT INTO facilities_events(project_id, user_id, source, action, detail)
      SELECT id, wf_me(), $2, $3, $4::jsonb FROM facilities_projects
      WHERE id = $1 AND school_key = $5 AND wf_facilities_role(id) IN ('owner','editor')`,
    [related.projectId, source, proposed ? "used space in working plan" : "restored planning estimates",
      JSON.stringify({ propertyId: related.propertyId, projectVersion: related.projectVersion }), row.school_key]);
  }
  const latest = compare(userId, saved, proposed, candidateRevision);
  return { ...latest, before: preview.before, projectVersion: preview.projectVersion, changed: true };
}

async function reviewChoice(q: Q, userId: string, projectId: string, choice: Choice, expected?: number) {
  if (typeof projectId !== "string" || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(projectId)) {
    throw new FacilitiesError("Choose a facilities project.", 404);
  }
  if (typeof choice?.propertyId !== "string" || !/^space-\d+-\d+$/.test(choice.propertyId)) throw new FacilitiesError("Choose a saved space.");
  if (choice.startupOverlap !== undefined && (!Number.isFinite(choice.startupOverlap) || choice.startupOverlap < 0)) {
    throw new FacilitiesError("Enter a nonnegative amount already in the startup budget.");
  }
  const [person] = await q("SELECT wf_facilities_role($1) AS role", [projectId]);
  if (!person?.role) throw new FacilitiesError("No facilities project with that id that you can see.", 404);
  if (!["owner", "editor"].includes(person.role)) throw new FacilitiesError("You need permission to edit this search.", 403);

  // Lock in project-then-plan order. Every submission re-reads both, including
  // the generation of a reused space. No client-provided costs are accepted.
  const p = await readAnalysis(q, projectId, expected !== undefined);
  const search: SharedSearch = p.search;
  const candidateId = search.links[choice.propertyId];
  const windowId = search.window?.id;
  const candidate = search.candidates.find(c => c.id === candidateId);
  if (!windowId || !candidate || !search.canEdit) {
    throw new FacilitiesError("Reopen this space in the school's current search.", 409);
  }
  if (expected !== undefined && p.version !== expected) {
    throw new FacilitiesError("The space changed. Preview the latest terms again.", 409, { currentVersion: p.version });
  }
  const row = await readPlan(q, p.school_key, expected !== undefined);
  const raw = p.state;
  const index = propertyIndex(raw, choice.propertyId);
  if (index < 0 || !raw.spaces[index].address.trim()) throw new FacilitiesError("This space changed. Reopen the saved property.", 409);
  const planning = await schoolFacts(q, p.school_key, userId);
  if (!planning) throw new FacilitiesError("You need access to this school’s plan.", 403);
  const state = withPlanning(propertyView(raw, index), planning);
  const computed = computeAll(state);
  let draft: FacilityDraft;
  try {
    draft = makeFacilityDraft(state, computed, {
      projectId: p.id, propertyId: choice.propertyId, projectVersion: p.version,
      candidateId: candidate.id, windowId,
      appliedAt: new Date().toISOString(), startupOverlap: choice.startupOverlap ?? 0,
    });
    validateStartupOverlap(row.answers.startupCosts, draft);
  } catch (error) {
    throw new FacilitiesError(error instanceof Error ? error.message : "Check the cost assumptions before using this space.");
  }
  return { row, preview: compare(userId, row, draft, candidate.revision), candidateRevision: candidate.revision };
}

export function previewFacilityDraft(userId: string, projectId: string, input: Choice) {
  return run(userId, async q => (await reviewChoice(q, userId, projectId, input)).preview);
}

export function applyFacilityDraft(userId: string, projectId: string, input: Apply, source: Source) {
  return run(userId, async q => {
    confirm(input);
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1 || (input.action !== undefined && input.action !== "apply")) {
      throw new FacilitiesError("Preview the saved space before using it in Planning.");
    }
    const { row, preview, candidateRevision } = await reviewChoice(q, userId, projectId, input, input.expectedVersion);
    return save(q, userId, row, preview, input.planRevision, source, candidateRevision);
  });
}

export function previewRemoval(userId: string, schoolKey: string) {
  return run(userId, async q => compare(userId, await readPlan(q, schoolKey, false), null));
}

export function removeFacilityDraft(userId: string, schoolKey: string, input: Confirmation, source: Source) {
  return run(userId, async q => {
    confirm(input);
    const row = await readPlan(q, schoolKey, true);
    return save(q, userId, row, compare(userId, row, null), input.planRevision, source);
  });
}
