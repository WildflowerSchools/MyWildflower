// New proposals cover one version with its annual detail, tuition, assumptions and outlook.
// Historic split votes continue through their original resolutions (018, 029 and 055).

import { asSystem, asUser, type Q } from "../db";
import * as board from "../board/service";
import { fiscalYearEnd } from "./staff";
import { attachOutlook, nextYearInputs, refreshOutlook, reviewIssue, type Outlook } from "./annual";
import {
  EXERCISES, ageGroupFromName, blankInputs, cleanAnswers, cleanInputs, compute, fiscalLabel, fromExercises, indoorSquareFeet, outdoorSquareFeet, staffingNeeds, type Inputs,
} from "./model";
import { foundingPlan } from "./founding";
import { readFacilityDraft } from "@shared/facilities/workingPlan";
import { adoptionStatus, budgetFacts, tuitionFacts, queueAdoption, sendAdoptions } from "./adopt";

export class BudgetError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Person { userId: string; email: string; name?: string | null }

type Status = "draft" | "proposed" | "approved" | "not_approved" | "replaced";
const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const run = <T>(userId: string, fn: (q: Q) => Promise<T>) => asUser(userId, fn);
const pad = (n: number) => String(n).padStart(2, "0");
const day = (v: unknown): string | null => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : v == null ? null : String(v).slice(0, 10));
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
/** The fiscal year (by the calendar year it starts in July) that today falls in. */
export const currentFiscalYear = () => { const [y, m] = today().split("-").map(Number); return m >= 7 ? y : y - 1; };

async function canSee(q: Q, schoolKey: string) {
  const [r] = await q<{ ok: boolean }>("SELECT wf_plan_details($1) AS ok", [schoolKey]);
  if (!r?.ok) throw new BudgetError(403, "You can only see your own school's plans.");
}
async function canEdit(q: Q, schoolKey: string) {
  await canSee(q, schoolKey);
  const [r] = await q("SELECT wf_facility_plan_tl($1) AS ok", [schoolKey]);
  if (!r?.ok) throw new BudgetError(403, "Only this school’s current teacher leaders can change its plan.");
}
const schoolKeyOf = (v: unknown) => {
  const k = typeof v === "string" ? v.trim() : "";
  if (!k || k.length > 100) throw new BudgetError(400, "Which school?");
  return k;
};

function shape(v: any, opts: { full?: boolean } = {}) {
  const inputs = cleanInputs(v.inputs);
  const c: ReturnType<typeof compute> = v.ratification?.computed ?? compute(inputs);
  const outlook: Outlook | null = v.outlook?.facility
    ? { ...v.outlook, facility: readFacilityDraft(v.outlook.facility) } : v.outlook;
  const canChange = v.can_edit === true;
  const fiscal = outlook?.years.find(y => y.fiscalYear === v.fiscal_year);
  const start = v.ratification?.startsOn;
  const approvedOn = day(v.approved_on);
  return {
    id: v.id, schoolKey: v.school_key, schoolName: v.school_name, fiscalYear: v.fiscal_year, fiscalLabel: fiscal?.label ?? fiscalLabel(v.fiscal_year),
    revision: v.revision, wholePlan: !!v.ratification, canChange, decidedOn: day(v.decided_on),
    effectiveFrom: start && approvedOn ? (start > approvedOn ? start : approvedOn) : null,
    sourceUpdatedAt: outlook?.sourceUpdatedAt ?? null, submittedAt: v.ratification?.submittedAt ?? null,
    name: v.name, notes: v.notes, status: v.status as Status, scope: v.ratification ? "plan" : v.scope, tuitionStatus: v.tuition_status as Status,
    copiedFrom: v.copied_from, revises: v.revises, boardId: v.board_id, resolutionId: v.resolution_id, tuitionResolutionId: v.tuition_resolution_id,
    approvedOn: day(v.approved_on), tuitionApprovedOn: day(v.tuition_approved_on), approvalNote: v.approval_note,
    editable: canChange && v.status === "draft" && (v.tuition_status === "draft" || v.tuition_status === "approved"),
    tuitionLocked: v.tuition_status !== "draft",
    createdAt: v.created_at, updatedAt: v.updated_at,
    summary: {
      students: c.students, seats: c.seats, totalIncome: c.totalIncome, totalExpenses: c.totalExpenses, net: c.net, warnings: c.warnings.length,
      fte: c.fte, personnelShare: c.personnelShare,
      ratios: c.coverage.missingRules.length ? "incomplete" : c.coverage.outOfRatio ? "short" : "ok", outOfRatio: c.coverage.outOfRatio,
    },
    ...(opts.full ? { inputs, outlook, computed: c, staffingNeeds: staffingNeeds(inputs),
      reviewIssue: v.status === "draft" ? reviewIssue(v.fiscal_year, inputs, outlook, v.tuition_status) : null } : {}),
  };
}

/* ---------- status from the board tool ---------- */

/**
 * Bring versions sent to the board up to date with their resolutions: adopted → approved (and the year's
 * earlier approved version becomes replaced), failed → not approved, deleted → back to draft. An approved budget
 * or tuition schedule stays approved: the board can't rescind one (board/service.ts refuses), only replace it by
 * adopting a new one.
 */
async function syncWithBoard(rows: any[]) {
  // SQL 055 synchronizes new whole plans atomically with the vote. This is only for old resolutions.
  const waiting = rows.filter((v) => !v.ratification && ((v.status === "proposed" && v.resolution_id) || (v.tuition_status === "proposed" && v.tuition_resolution_id)));
  if (!waiting.length) return false;
  let changed = false;
  await asSystem(async (q) => {
    const ids = Array.from(new Set(waiting.flatMap((v) => [v.resolution_id, v.tuition_resolution_id]).filter(Boolean)));
    const res = new Map((await q<{ id: string; status: string; adopted_on: unknown }>("SELECT id, status, adopted_on FROM board_resolutions WHERE id = ANY($1::uuid[])", [ids])).map((r) => [r.id, r]));
    for (const v of waiting) {
      for (const which of ["budget", "tuition"] as const) {
        if (which === "tuition" && v.resolution_id === v.tuition_resolution_id && v.status === "proposed") continue;
        const st = which === "budget" ? v.status : v.tuition_status;
        const rid = which === "budget" ? v.resolution_id : v.tuition_resolution_id;
        if (st !== "proposed" || !rid) continue;
        const r = res.get(rid);
        const next: Status | null = !r ? "draft" : r.status === "adopted" ? "approved" : r.status === "failed" || r.status === "rescinded" ? "not_approved" : null;
        if (!next) continue;
        const [still] = await q("SELECT * FROM plan_versions WHERE id = $1 AND revision = $2 FOR UPDATE", [v.id, v.revision]);
        if (!still) continue;
        await setStatus(q, still, which, next, { on: r ? day(r.adopted_on) : null, clearResolution: !r });
        changed = true;
      }
    }
  });
  // An adoption just recorded goes to Field Guide now, for the board's teacher leaders or members (./adopt.ts).
  if (changed) void sendAdoptions({ schoolKey: waiting[0].school_key });
  return changed;
}

/** Write a status change (as the server). Approving one version replaces the earlier approved one for that year. */
async function setStatus(q: Q, v: any, which: "budget" | "tuition", next: Status, o: { on?: string | null; note?: string | null; clearResolution?: boolean } = {}) {
  if (which === "budget") {
    if (next === "approved") {
      await q(`UPDATE plan_versions SET status = 'replaced', updated_at = now() WHERE school_key = $1 AND fiscal_year = $2 AND status = 'approved' AND id <> $3`, [v.school_key, v.fiscal_year, v.id]);
    }
    // A budget's approval carries its tuition schedule, unless that was decided on its own.
    const tuitionFollows = v.tuition_status === "draft" || (v.tuition_status === "proposed" && (!v.tuition_resolution_id || v.tuition_resolution_id === v.resolution_id));
    if (next === "approved" && tuitionFollows) {
      await q(`UPDATE plan_versions SET tuition_status = 'replaced', updated_at = now() WHERE school_key = $1 AND fiscal_year = $2 AND tuition_status = 'approved' AND id <> $3`, [v.school_key, v.fiscal_year, v.id]);
    }
    await q(
      `UPDATE plan_versions SET status = $2,
              approved_on = CASE WHEN $2 = 'approved' THEN coalesce($3::date, current_date) ELSE NULL END,
              approval_note = coalesce($4, approval_note),
              resolution_id = CASE WHEN $5 THEN NULL ELSE resolution_id END,
              board_id = CASE WHEN $5 AND tuition_resolution_id IS NULL THEN NULL ELSE board_id END,
              tuition_status = CASE WHEN $6 THEN $2 ELSE tuition_status END,
              tuition_approved_on = CASE WHEN $6 AND $2 = 'approved' THEN coalesce($3::date, current_date) WHEN $6 THEN NULL ELSE tuition_approved_on END,
              tuition_resolution_id = CASE WHEN $6 AND $5 THEN NULL ELSE tuition_resolution_id END,
              updated_at = now()
        WHERE id = $1`,
      [v.id, next, o.on ?? null, o.note ?? null, !!o.clearResolution, tuitionFollows]);
    // What the board adopted goes to Field Guide as ratified school facts (./adopt.ts).
    if (next === "approved") await queueAdoption(q, v, "budget", o.on ?? today(), tuitionFollows);
  } else {
    if (next === "approved") {
      await q(`UPDATE plan_versions SET tuition_status = 'replaced', updated_at = now() WHERE school_key = $1 AND fiscal_year = $2 AND tuition_status = 'approved' AND id <> $3`, [v.school_key, v.fiscal_year, v.id]);
    }
    await q(
      `UPDATE plan_versions SET tuition_status = $2,
              tuition_approved_on = CASE WHEN $2 = 'approved' THEN coalesce($3::date, current_date) ELSE NULL END,
              approval_note = coalesce($4, approval_note),
              tuition_resolution_id = CASE WHEN $5 THEN NULL ELSE tuition_resolution_id END,
              updated_at = now()
        WHERE id = $1`,
      [v.id, next, o.on ?? null, o.note ?? null, !!o.clearResolution]);
    if (next === "approved") await queueAdoption(q, v, "tuition", o.on ?? today());
  }
}

/* ---------- exercises ---------- */

export async function getExercises(userId: string, schoolKey: string) {
  const k = schoolKeyOf(schoolKey);
  const row = await run(userId, async (q) => {
    await canSee(q, k);
    return (await q("SELECT *, wf_facility_plan_tl(school_key) AS can_restore_space FROM plan_exercises WHERE school_key = $1", [k]))[0];
  });
  const facilityDraft = readFacilityDraft(row?.facility_draft);
  const answers = (row?.answers ?? {}) as Record<string, unknown>;
  return {
    sections: EXERCISES, answers, facilityDraft, canRestoreSpace: row?.can_restore_space === true, updatedAt: row?.updated_at ?? null,
    indoorSquareFeet: indoorSquareFeet(answers),
    outdoorSquareFeet: outdoorSquareFeet(answers),
    preview: compute(fromExercises(answers, 0, facilityDraft)),
    fiveYear: foundingPlan(answers, 5, facilityDraft),
    sheet: row?.sheet_id ? { url: `https://docs.google.com/spreadsheets/d/${row.sheet_id}/edit`, updatedAt: row.sheet_updated_at ?? null } : null,
  };
}

export async function saveExercises(who: Person, schoolKey: string, b: any) {
  const k = schoolKeyOf(schoolKey);
  const answers = cleanAnswers(b?.answers);
  const schoolName = typeof b?.schoolName === "string" ? b.schoolName.trim().slice(0, 300) : null;
  await run(who.userId, async (q) => {
    await canEdit(q, k);
    const saved = await q(
      `INSERT INTO plan_exercises (school_key, school_name, answers, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (school_key) DO UPDATE SET answers = EXCLUDED.answers, school_name = coalesce(EXCLUDED.school_name, plan_exercises.school_name),
         updated_by = EXCLUDED.updated_by, updated_at = now()
       WHERE NOT (plan_exercises.answers ? 'vision') RETURNING school_key`,
      [k, schoolName, JSON.stringify(answers), who.userId]);
    if (!saved.length) throw new BudgetError(409, "Open Planning to edit this school’s saved five-year plan.");
  });
  return getExercises(who.userId, k);
}

/** The school's founding-plan Google Sheet, if one was made. */
export async function foundingSheetId(userId: string, schoolKey: string): Promise<string | null> {
  const k = schoolKeyOf(schoolKey);
  return run(userId, async (q) => {
    await canSee(q, k);
    return (await q<{ sheet_id: string | null }>("SELECT sheet_id FROM plan_exercises WHERE school_key = $1", [k]))[0]?.sheet_id ?? null;
  });
}

/* ---------- versions ---------- */

/** A school's versions, newest year first, and the board the school's approvals go to (if it has one here). */
export async function listVersions(userId: string, schoolKey: string) {
  const k = schoolKeyOf(schoolKey);
  const read = () => run(userId, async (q) => {
    await canSee(q, k);
    return q("SELECT *, wf_facility_plan_tl(school_key) AS can_edit FROM plan_versions WHERE school_key = $1 ORDER BY fiscal_year DESC, created_at DESC", [k]);
  });
  let rows = await read();
  if (await syncWithBoard(rows)) rows = await read();
  const [ex] = await run(userId, (q) => q("SELECT e.updated_at, e.answers->>'firstYear' AS first_year, wf_facility_plan_tl($1) AS can_edit FROM (SELECT 1) t LEFT JOIN plan_exercises e ON e.school_key = $1", [k]));
  return {
    versions: rows.map((v) => shape(v)),
    boardId: await boardFor(userId, k),
    exercisesStarted: !!ex.updated_at, canChange: !!ex.can_edit,
    sourceUpdatedAt: ex.updated_at, firstYear: Number(ex.first_year) || null,
    currentFiscalYear: board.schoolYearOf(today(), (await fiscalYearEnd(userId, k)).month % 12 + 1),
  };
}

async function readVersion(userId: string, id: string) {
  if (!isId(id)) throw new BudgetError(404, "No such budget.");
  const get = () => run(userId, async (q) => (await q("SELECT *, wf_facility_plan_tl(school_key) AS can_edit FROM plan_versions WHERE id = $1", [id]))[0]);
  let v = await get();
  if (!v) throw new BudgetError(404, "No such budget.");
  if (await syncWithBoard([v])) v = await get();
  return v;
}

export async function getVersion(userId: string, id: string) {
  const v = await readVersion(userId, id);
  const boardId = v.board_id ?? await boardFor(userId, v.school_key);
  const meetings = boardId && v.can_edit && v.status === "draft"
    ? await run(userId, (q) => q("SELECT id, title, meets_on::text AS date FROM wf_finance_packet_meetings($1)", [boardId])) : [];
  const related = await run(userId, (q) => q(
    "SELECT id, name, status, tuition_status, fiscal_year FROM plan_versions WHERE school_key = $1 AND id <> $2 AND fiscal_year = $3 ORDER BY created_at DESC", [v.school_key, v.id, v.fiscal_year]));
  return { ...shape(v, { full: true }), factsToFieldGuide: await adoptionStatus(v.id), sameYear: related.map((r) => ({ id: r.id, name: r.name, status: r.status, tuitionStatus: r.tuition_status })), boardId, meetings };
}

/**
 * A new version: { schoolKey, schoolName?, fiscalYear?, name?, from: "blank" | "exercises" | <version id>, revise? }.
 * From another version it is a copy (a scenario); with revise it is a revision of an approved budget.
 */
export async function createVersion(who: Person, b: any) {
  const from = b?.from ?? "blank";
  let source: any = null;
  if (isId(from)) source = await readVersion(who.userId, from);
  const k = source ? source.school_key : schoolKeyOf(b?.schoolKey);
  const fy = b?.fiscalYear === undefined ? source?.fiscal_year ?? currentFiscalYear() : Number(b.fiscalYear);
  if (!Number.isInteger(fy) || fy < 2000 || fy > 2100) throw new BudgetError(400, "Choose the fiscal year this plan starts.");
  if (source && b.schoolKey && source.school_key !== b.schoolKey) throw new BudgetError(400, "Choose a plan from this school.");
  if (b?.revision !== undefined && source && b.revision !== source.revision) throw stale();
  const revise = !!b?.revise;
  if (revise && (!source || source.status !== "approved" || source.fiscal_year !== fy)) throw new BudgetError(400, "Only an approved budget can be revised. Copy it to try another scenario.");

  const ex = await exerciseSource(who.userId, k, b?.expectedUpdatedAt);
  let inputs: Inputs;
  let ageNote = "";
  let name = typeof b?.name === "string" ? b.name.trim().slice(0, 200) : "";
  if (source) {
    inputs = cleanInputs(source.inputs);
    if (source.fiscal_year !== fy && source.outlook && ex) {
      inputs = nextYearInputs(inputs, source.outlook, source.fiscal_year, fy, ex);
      ageNote = "Check the dates on custom lines and fundraising before submitting. Linked estimates use this year’s projection.";
    }
    name ||= revise ? `Revision of ${source.name}`.slice(0, 200) : source.fiscal_year !== fy ? `${fiscalLabel(fy)}, from the ${fiscalLabel(source.fiscal_year)} plan`.slice(0, 200) : `Copy of ${source.name}`.slice(0, 200);
  } else if (from === "exercises") {
    if (!ex) throw new BudgetError(400, "Save the five-year plan first.");
    const answers = ex.answers as Record<string, unknown>;
    const first = Number(answers.firstYear);
    const year = fy - first;
    if (!Number.isInteger(year) || year < 0 || year >= 5) throw new BudgetError(400, "Choose a dated year from the saved five-year plan.");
    const facilityDraft = readFacilityDraft(ex.facility_draft);
    if (facilityDraft && year >= facilityDraft.years.length) {
      throw new BudgetError(400, "This year falls beyond the projection for your space. Check the opening year or start a separate annual draft.");
    }
    inputs = cleanInputs(fromExercises(answers, year, facilityDraft));
    name ||= "From the five-year plan";
    const unsure = inputs.enrollment.programs.filter((p) => !ageGroupFromName(p.name) && p.ageGroup === "preschool").map((p) => p.name);
    if (unsure.length) ageNote = `Check the age group for ${unsure.join(", ")} under Enrollment: it was set to preschool (3 to 6) because the startup plan didn't say, and it decides the staffing ratio.`;
  } else if (from === "blank") {
    inputs = blankInputs(b?.kind === "charter" ? "charter" : "independent");
    name ||= "New budget";
  } else throw new BudgetError(400, "Start from a blank budget, the school profile, or another version.");

  const original: Outlook | null = source?.fiscal_year === fy ? source.outlook : null;
  const outlook = original || (ex ? attachOutlook(ex, fy, inputs, await fiscalYearEnd(who.userId, k)) : null);
  const schoolName = source?.school_name ?? (typeof b?.schoolName === "string" ? b.schoolName.trim().slice(0, 300) : null);
  const [row] = await run(who.userId, async (q) => {
    await canEdit(q, k);
    return q(
      `INSERT INTO plan_versions (school_key, school_name, fiscal_year, name, notes, inputs, copied_from, revises, created_by, outlook)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, wf_me(), $9) RETURNING *, true AS can_edit`,
      [k, schoolName, fy, name, revise ? `Revises the budget the board approved${source.approved_on ? ` on ${day(source.approved_on)}` : ""}.` : ageNote, JSON.stringify(inputs),
        source && !revise ? source.id : null, revise ? source.id : null, outlook ? JSON.stringify(outlook) : null]);
  });
  return shape(row, { full: true });
}

const stale = () => new BudgetError(409, "This version changed. Reopen it to review the latest figures before continuing.");

async function exerciseSource(userId: string, school: string, expected?: string) {
  return run(userId, async (q) => {
    await canEdit(q, school);
    const [ex] = await q("SELECT answers, facility_draft, updated_at FROM plan_exercises WHERE school_key = $1", [school]);
    if (expected !== undefined && (ex?.updated_at?.toISOString() ?? null) !== expected) throw stale();
    return ex;
  });
}

/** Change a draft: { name?, notes?, fiscalYear?, inputs? }. */
export async function updateVersion(userId: string, id: string, b: any) {
  const v = await readVersion(userId, id);
  if (v.status !== "draft" || !["draft", "approved"].includes(v.tuition_status)) throw new BudgetError(409, "This version has gone to the board, so it can't change. Copy it, or start a revision once it's approved.");
  if (!v.can_edit) throw new BudgetError(403, "Only this school’s teacher leaders can edit its plan.");
  if (b?.revision !== undefined && b.revision !== v.revision) throw stale();
  const name = b?.name === undefined ? v.name : String(b.name).trim().slice(0, 200);
  if (!name) throw new BudgetError(400, "Give the version a name.");
  const notes = b?.notes === undefined ? v.notes : String(b.notes).slice(0, 5000);
  const fy = b?.fiscalYear === undefined ? v.fiscal_year : Number.isInteger(+b.fiscalYear) && +b.fiscalYear >= 2000 && +b.fiscalYear <= 2100 ? +b.fiscalYear : (() => { throw new BudgetError(400, "The fiscal year is the year it starts, like 2027."); })();
  const inputs = b?.inputs === undefined ? cleanInputs(v.inputs) : cleanInputs(b.inputs);
  // An adopted tuition schedule stays as the board adopted it.
  if (v.tuition_status === "approved") inputs.tuition = cleanInputs(v.inputs).tuition;
  if (v.tuition_status === "approved" && fy !== v.fiscal_year) throw new BudgetError(409, "Its tuition schedule was adopted for this year, so the year can't change.");
  let outlook = v.outlook as Outlook | null;
  if (b?.attachOutlook || fy !== v.fiscal_year) {
    const ex = await exerciseSource(userId, v.school_key, b?.expectedUpdatedAt);
    outlook = ex ? attachOutlook(ex, fy, inputs, await fiscalYearEnd(userId, v.school_key)) : null;
    if (!outlook && b?.attachOutlook) throw new BudgetError(409, "Save a five-year plan that includes this fiscal year first.");
  } else if (outlook && b?.inputs !== undefined) outlook = refreshOutlook(outlook, fy, inputs);
  const [row] = await run(userId, (q) => q(
    `UPDATE plan_versions SET name = $2, notes = $3, fiscal_year = $4, inputs = $5, outlook = $6, updated_at = now()
     WHERE id = $1 AND revision = $7 RETURNING id`,
    [id, name, notes, fy, JSON.stringify(inputs), outlook ? JSON.stringify(outlook) : null, v.revision]));
  if (!row) throw stale();
  return getVersion(userId, id);
}

export async function deleteVersion(userId: string, id: string) {
  const v = await readVersion(userId, id);
  if (v.status !== "draft" || v.tuition_status !== "draft") throw new BudgetError(409, "Only drafts can be deleted. This one has gone to the board.");
  const rows = await run(userId, (q) => q("DELETE FROM plan_versions WHERE id = $1 AND revision = $2 RETURNING id", [id, v.revision]));
  if (!rows.length) throw stale();
  return { deleted: true };
}

/** Several versions side by side: their lines and totals. */
export async function compare(userId: string, ids: string[]) {
  const clean = Array.from(new Set(ids.filter(isId))).slice(0, 4);
  if (clean.length < 2) throw new BudgetError(400, "Pick two to four versions to compare.");
  const rows = await run(userId, (q) => q("SELECT * FROM plan_versions WHERE id = ANY($1::uuid[])", [clean]));
  if (rows.length !== clean.length) throw new BudgetError(404, "Some of those versions aren't yours to see.");
  if (new Set(rows.map((r) => r.school_key)).size > 1) throw new BudgetError(400, "Compare versions of one school's budget.");
  return { versions: clean.map((id) => shape(rows.find((r) => r.id === id), { full: true })) };
}

/* ---------- approval ---------- */

/** No name or single-board fallback. The exact same-school link is checked again on submit. */
async function boardFor(userId: string, schoolKey: string): Promise<string | null> {
  const [row] = await run(userId, q => q("SELECT board_id FROM wf_finance_packet_desk($1, NULL)", [schoolKey]));
  return row?.board_id ?? null;
}

async function review(userId: string, v: any, b: any) {
  if (!v.can_edit) throw new BudgetError(403, "Only this school’s current teacher leaders can propose a plan.");
  if (b?.scope !== "plan" || b.confirm !== true) {
    throw new BudgetError(409, "Review and confirm one complete plan including tuition, annual detail, assumptions and all five years.");
  }
  if (v.status !== "draft" || b.revision !== v.revision) throw stale();
  const inputs = cleanInputs(v.inputs);
  const outlook = v.outlook as Outlook | null;
  const issue = reviewIssue(v.fiscal_year, inputs, outlook, v.tuition_status);
  if (issue || !outlook) throw new BudgetError(409, issue || "Attach a five-year outlook.");
  const year = outlook.years.find(y => y.fiscalYear === v.fiscal_year)!;
  const calendar = await fiscalYearEnd(userId, v.school_key);
  if (calendar.source === "fieldguide" && Number(year.startsOn.slice(5, 7)) !== calendar.month % 12 + 1) {
    throw new BudgetError(409, "The fiscal calendar has changed. Refresh the five-year assumptions and check the dates.");
  }
  const packet = {
    startsOn: year.startsOn, computed: compute(inputs),
    facts: { ...budgetFacts(inputs, v.fiscal_year), ...tuitionFacts(inputs) },
    source: `MyWildflower annual plan ${year.label}, adopted by the board`,
  };
  return { packet, outlook, year };
}

async function submit(q: Q, v: any, packet: unknown, boardId: string | null, rid: string | null,
  decision: string | null = null, voted: string | null = null, note: string | null = null) {
  const [r] = await q("SELECT wf_plan_submit($1, $2, $3, $4, $5, $6, $7, $8) AS ok",
    [v.id, v.revision, JSON.stringify(packet), boardId, rid, decision, voted, note]);
  if (!r?.ok) throw stale();
}

/** Draft a resolution and lock the reviewed revision in the same transaction. */
export async function sendToBoard(who: Person, id: string, b: any) {
  const v = await readVersion(who.userId, id);
  const { packet, outlook, year } = await review(who.userId, v, b);
  const boardId = await boardFor(who.userId, v.school_key);
  if (!boardId || (b.boardId && b.boardId !== boardId)) throw new BudgetError(409, "Check the link to this school’s board.");
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const c = packet.computed;
  // Only school-level figures enter the board papers. Keep private notes,
  // individual pay, donor names and family terms in the protected version.
  const title = `${v.revises ? "Revised school plan" : "School plan"} for ${year.label}`;
  const body = [
    `Resolved, the board ratifies the complete school plan for the fiscal year beginning ${year.startsOn}, including its tuition schedule, annual budget, assumptions and five-year outlook.`,
    `Planning version ${v.id}, revision ${v.revision}. The plan takes effect at the start of its fiscal year or upon ratification, whichever comes later.`,
    `Annual operations for ${c.students} students. Total income ${usd.format(c.totalIncome)}. Total expenses ${usd.format(c.totalExpenses)}. Net ${usd.format(c.net)}.`,
    "Five-year outlook, including opening costs where applicable",
    ...outlook.years.map(y => `${y.startsOn} · ${y.students} students · income ${usd.format(y.totalIncome)} · expenses ${usd.format(y.totalExpenses)} · net ${usd.format(y.net)}`),
  ].join("\n\n");
  const actor: board.Actor = { userId: who.userId, email: who.email, name: who.name ?? null, source: "web" };
  const r = await board.saveResolution(actor, boardId, {
    title, body, method: b.method === "written_consent" ? "written_consent" : "meeting", meetingId: b.meetingId,
  }, (q, rid) => submit(q, v, packet, boardId, rid));
  return { ...(await getVersion(who.userId, id)), resolution: { id: r.id, title: r.title, boardId } };
}

/** Enter the actual vote held outside MyWildflower. Never infer approval from missing data. */
export async function recordDecision(who: Person, id: string, b: any) {
  const v = await readVersion(who.userId, id);
  const { packet } = await review(who.userId, v, b);
  const on = b.approvedOn;
  if (!["approved", "not_approved"].includes(b.decision) || typeof on !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(on)
      || !Number.isFinite(Date.parse(on)) || new Date(on).toISOString().slice(0, 10) !== on || on > today()) {
    throw new BudgetError(400, "Enter the board’s decision and the date of the vote, up to today.");
  }
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 900) : "";
  const record = [note, `Recorded by ${who.name || who.email}`].filter(Boolean).join(" · ").slice(0, 1000);
  await run(who.userId, q => submit(q, v, packet, null, null, b.decision, on, record));
  if (b.decision === "approved") await sendAdoptions({ schoolKey: v.school_key, viewer: who });
  return getVersion(who.userId, id);
}

/** Take back a version sent to the board while the board hasn't acted: its draft resolution is deleted. */
export async function withdraw(who: Person, id: string) {
  const v = await readVersion(who.userId, id);
  if (!v.can_edit) throw new BudgetError(403, "Only this school’s teacher leaders can withdraw a proposal.");
  const which = v.status === "proposed" ? "budget" : v.tuition_status === "proposed" ? "tuition" : null;
  if (!which) throw new BudgetError(409, "Only a version waiting on the board can be taken back.");
  const rid = which === "budget" ? v.resolution_id : v.tuition_resolution_id;
  if (rid && v.board_id) {
    const actor: board.Actor = { userId: who.userId, email: who.email, name: who.name ?? null, source: "web" };
    try { await board.deleteResolution(actor, v.board_id, rid); } catch (e: any) {
      if (!(e instanceof board.BoardError && e.status === 404)) throw new BudgetError(e?.status === 403 ? 403 : 409, "The board's draft resolution couldn't be removed. Ask the board chair to delete it, then try again.");
    }
  }
  if (!v.ratification && !rid) await asSystem((q) => setStatus(q, v, which, "draft", { clearResolution: true }));
  return getVersion(who.userId, id);
}

/* ---------- for Enrollment ---------- */

/**
 * What Enrollment uses: for each fiscal year, the adopted tuition schedule and the approved enrollment plan,
 * with the newest year first. { school, years: [{ fiscalYear, tuition?, plan? }] }.
 */
/** The few numbers the founding plan compares against: students, income, expenses, surplus. */
const totalsOf = (i: Inputs, c = compute(i)) => { return { students: c.students, totalIncome: c.totalIncome, totalExpenses: c.totalExpenses, net: c.net, fte: c.fte }; };

export async function adopted(userId: string, schoolKey: string) {
  const k = schoolKeyOf(schoolKey);
  const read = () => run(userId, async (q) => {
    await canSee(q, k);
    return q("SELECT * FROM plan_versions WHERE school_key = $1 AND (status IN ('approved', 'proposed') OR tuition_status IN ('approved', 'proposed')) ORDER BY fiscal_year DESC", [k]);
  });
  let rows = await read();
  if (await syncWithBoard(rows)) rows = await read();
  const years = Array.from(new Set(rows.map((r) => r.fiscal_year as number))).sort((a, b) => b - a);
  return {
    years: years.map((fy) => {
      const t = rows.find((r) => r.fiscal_year === fy && r.tuition_status === "approved");
      const p = rows.find((r) => r.fiscal_year === fy && r.status === "approved");
      const ti = t ? cleanInputs(t.inputs) : null;
      const pi = p ? cleanInputs(p.inputs) : null;
      return {
        fiscalYear: fy, fiscalLabel: (p ?? t)?.outlook?.years.find((y: any) => y.fiscalYear === fy)?.label ?? fiscalLabel(fy),
        tuition: t && ti ? { versionId: t.id, versionName: t.name, approvedOn: day(t.tuition_approved_on), rates: ti.tuition.rates, fees: ti.tuition.fees, mix: ti.tuition.mix, moderateDiscount: ti.tuition.moderateDiscount, reducedDiscount: ti.tuition.reducedDiscount } : null,
        plan: p && pi ? { versionId: p.id, versionName: p.name, approvedOn: day(p.approved_on), programs: pi.enrollment.programs, totals: totalsOf(pi, p.ratification?.computed) } : null,
        waiting: rows.some((r) => r.fiscal_year === fy && (r.status === "proposed" || r.tuition_status === "proposed")),
      };
    }),
  };
}
