// Annual plans: a school's plan for each year as versions (drafts are its scenarios): enrollment, tuition and
// aid, the daily schedule, staffing checked against licensing ratios, and the budget all of it adds up to. Also
// the Budget Planning Exercises that start the first draft, and approval through the board tool. Who may see or change what is decided in Postgres
// (sql/018_budget.sql): people edit drafts only, and every status change below is written by the server
// with asSystem, from what the board tool's resolution says (or from an approval recorded by hand).
//
// One flow at two moments: the whole operating budget (enrollment plan, tuition and aid, staffing, facilities,
// other lines), or only its tuition schedule, which boards often adopt in winter before the budget itself.

import { asSystem, asUser, type Q } from "../db";
import * as board from "../board/service";
import { menuFor } from "../menu/service";
import {
  EXERCISES, ageGroupFromName, blankInputs, cleanAnswers, cleanInputs, compute, fiscalLabel, fromExercises, indoorSquareFeet, outdoorSquareFeet, resolutionText, staffingNeeds, type Inputs,
} from "./model";
import { foundingPlan } from "./founding";
import { adoptionStatus, queueAdoption, sendAdoptions } from "./adopt";
import { ScenarioError, changeName, draftInputs, isEmptyChange, testChange } from "./scenario";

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
  const [r] = await q<{ ok: boolean }>("SELECT wf_plan_school_ok($1) AS ok", [schoolKey]);
  if (!r?.ok) throw new BudgetError(403, "You can only see your own school's plans.");
}
const schoolKeyOf = (v: unknown) => {
  const k = typeof v === "string" ? v.trim() : "";
  if (!k || k.length > 100) throw new BudgetError(400, "Which school?");
  return k;
};

function shape(v: any, opts: { full?: boolean } = {}) {
  const inputs = cleanInputs(v.inputs);
  const c = compute(inputs);
  return {
    id: v.id, schoolKey: v.school_key, schoolName: v.school_name, fiscalYear: v.fiscal_year, fiscalLabel: fiscalLabel(v.fiscal_year),
    name: v.name, notes: v.notes, status: v.status as Status, scope: v.scope, tuitionStatus: v.tuition_status as Status,
    copiedFrom: v.copied_from, revises: v.revises, boardId: v.board_id, resolutionId: v.resolution_id, tuitionResolutionId: v.tuition_resolution_id,
    approvedOn: day(v.approved_on), tuitionApprovedOn: day(v.tuition_approved_on), approvalNote: v.approval_note,
    editable: v.status === "draft" && (v.tuition_status === "draft" || v.tuition_status === "approved"),
    tuitionLocked: v.tuition_status !== "draft",
    createdAt: v.created_at, updatedAt: v.updated_at,
    summary: {
      students: c.students, seats: c.seats, totalIncome: c.totalIncome, totalExpenses: c.totalExpenses, net: c.net, warnings: c.warnings.length,
      fte: c.fte, personnelShare: c.personnelShare,
      ratios: c.coverage.missingRules.length ? "incomplete" : c.coverage.outOfRatio ? "short" : "ok", outOfRatio: c.coverage.outOfRatio,
    },
    ...(opts.full ? { inputs, computed: c, staffingNeeds: staffingNeeds(inputs) } : {}),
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
  const waiting = rows.filter((v) => (v.status === "proposed" && v.resolution_id) || (v.tuition_status === "proposed" && v.tuition_resolution_id));
  if (!waiting.length) return false;
  let changed = false;
  await asSystem(async (q) => {
    const ids = Array.from(new Set(waiting.flatMap((v) => [v.resolution_id, v.tuition_resolution_id]).filter(Boolean)));
    const res = new Map((await q<{ id: string; status: string; adopted_on: unknown }>("SELECT id, status, adopted_on FROM board_resolutions WHERE id = ANY($1::uuid[])", [ids])).map((r) => [r.id, r]));
    for (const v of waiting) {
      for (const which of ["budget", "tuition"] as const) {
        const st = which === "budget" ? v.status : v.tuition_status;
        const rid = which === "budget" ? v.resolution_id : v.tuition_resolution_id;
        if (st !== "proposed" || !rid) continue;
        const r = res.get(rid);
        const next: Status | null = !r ? "draft" : r.status === "adopted" ? "approved" : r.status === "failed" || r.status === "rescinded" ? "not_approved" : null;
        if (!next) continue;
        await setStatus(q, v, which, next, { on: r ? day(r.adopted_on) : null, clearResolution: !r });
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
    return (await q("SELECT * FROM plan_exercises WHERE school_key = $1", [k]))[0];
  });
  const answers = (row?.answers ?? {}) as Record<string, unknown>;
  return {
    sections: EXERCISES, answers, updatedAt: row?.updated_at ?? null,
    indoorSquareFeet: indoorSquareFeet(answers),
    outdoorSquareFeet: outdoorSquareFeet(answers),
    preview: compute(fromExercises(answers, 0)),
    fiveYear: foundingPlan(answers),
    sheet: row?.sheet_id ? { url: `https://docs.google.com/spreadsheets/d/${row.sheet_id}/edit`, updatedAt: row.sheet_updated_at ?? null } : null,
  };
}

export async function saveExercises(who: Person, schoolKey: string, b: any) {
  const k = schoolKeyOf(schoolKey);
  const answers = cleanAnswers(b?.answers);
  const schoolName = typeof b?.schoolName === "string" ? b.schoolName.trim().slice(0, 300) : null;
  await run(who.userId, async (q) => {
    await canSee(q, k);
    await q(
      `INSERT INTO plan_exercises (school_key, school_name, answers, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (school_key) DO UPDATE SET answers = EXCLUDED.answers, school_name = coalesce(EXCLUDED.school_name, plan_exercises.school_name),
         updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [k, schoolName, JSON.stringify(answers), who.userId]);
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

export async function setFoundingSheet(userId: string, schoolKey: string, schoolName: string | null, sheetId: string) {
  const k = schoolKeyOf(schoolKey);
  await run(userId, async (q) => {
    await canSee(q, k);
    await q(
      `INSERT INTO plan_exercises (school_key, school_name, sheet_id, sheet_updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (school_key) DO UPDATE SET sheet_id = EXCLUDED.sheet_id, sheet_updated_at = now()`,
      [k, schoolName, sheetId]);
  });
}

/* ---------- versions ---------- */

/** A school's versions, newest year first, and the board the school's approvals go to (if it has one here). */
export async function listVersions(userId: string, schoolKey: string) {
  const k = schoolKeyOf(schoolKey);
  const read = () => run(userId, async (q) => {
    await canSee(q, k);
    return q("SELECT * FROM plan_versions WHERE school_key = $1 ORDER BY fiscal_year DESC, created_at DESC", [k]);
  });
  let rows = await read();
  if (await syncWithBoard(rows)) rows = await read();
  const [ex] = await run(userId, (q) => q<{ updated_at: string }>("SELECT updated_at FROM plan_exercises WHERE school_key = $1", [k]));
  return {
    versions: rows.map((v) => shape(v)),
    boardId: await boardFor(userId, k),
    exercisesStarted: !!ex,
    currentFiscalYear: currentFiscalYear(),
  };
}

async function readVersion(userId: string, id: string) {
  if (!isId(id)) throw new BudgetError(404, "No such budget.");
  const get = () => run(userId, async (q) => (await q("SELECT * FROM plan_versions WHERE id = $1", [id]))[0]);
  let v = await get();
  if (!v) throw new BudgetError(404, "No such budget.");
  if (await syncWithBoard([v])) v = await get();
  return v;
}

export async function getVersion(userId: string, id: string) {
  const v = await readVersion(userId, id);
  const related = await run(userId, (q) => q(
    "SELECT id, name, status, tuition_status, fiscal_year FROM plan_versions WHERE school_key = $1 AND id <> $2 AND fiscal_year = $3 ORDER BY created_at DESC", [v.school_key, v.id, v.fiscal_year]));
  return { ...shape(v, { full: true }), factsToFieldGuide: await adoptionStatus(v.id), sameYear: related.map((r) => ({ id: r.id, name: r.name, status: r.status, tuitionStatus: r.tuition_status })), boardId: v.board_id ?? (await boardFor(userId, v.school_key)) };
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
  const fy = Number.isInteger(+b?.fiscalYear) && +b.fiscalYear >= 2000 && +b.fiscalYear <= 2100 ? +b.fiscalYear : source?.fiscal_year ?? currentFiscalYear();
  const revise = !!b?.revise;
  if (revise && (!source || source.status !== "approved")) throw new BudgetError(400, "Only an approved budget can be revised. Copy it to try another scenario.");

  let inputs: Inputs;
  let ageNote = "";
  let name = typeof b?.name === "string" ? b.name.trim().slice(0, 200) : "";
  if (source) {
    inputs = cleanInputs(source.inputs);
    name ||= revise ? `Revision of ${source.name}` : source.fiscal_year !== fy ? `${fiscalLabel(fy)}, from the ${fiscalLabel(source.fiscal_year)} plan`.slice(0, 200) : `Copy of ${source.name}`.slice(0, 200);
  } else if (from === "exercises") {
    const [ex] = await run(who.userId, async (q) => { await canSee(q, k); return q("SELECT answers FROM plan_exercises WHERE school_key = $1", [k]); });
    if (!ex) throw new BudgetError(400, "Fill in the startup plan first.");
    const answers = ex.answers as Record<string, unknown>;
    const first = Number(answers.firstYear);
    inputs = fromExercises(answers, Number.isInteger(first) && first <= fy ? Math.min(6, fy - first) : 0);
    name ||= "First draft from the startup plan";
    const unsure = inputs.enrollment.programs.filter((p) => !ageGroupFromName(p.name) && p.ageGroup === "preschool").map((p) => p.name);
    if (unsure.length) ageNote = `Check the age group for ${unsure.join(", ")} under Enrollment: it was set to preschool (3 to 6) because the startup plan didn't say, and it decides the staffing ratio.`;
  } else if (from === "blank") {
    inputs = blankInputs(b?.kind === "charter" ? "charter" : "independent");
    name ||= "New budget";
  } else throw new BudgetError(400, "Start from a blank budget, the school profile, or another version.");

  const schoolName = source?.school_name ?? (typeof b?.schoolName === "string" ? b.schoolName.trim().slice(0, 300) : null);
  const [row] = await run(who.userId, async (q) => {
    await canSee(q, k);
    return q(
      `INSERT INTO plan_versions (school_key, school_name, fiscal_year, name, notes, inputs, copied_from, revises, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, wf_me()) RETURNING *`,
      [k, schoolName, fy, name, revise ? `Revises the budget the board approved${source.approved_on ? ` on ${day(source.approved_on)}` : ""}.` : ageNote, JSON.stringify(inputs),
        source && !revise ? source.id : null, revise ? source.id : null]);
  });
  return shape(row, { full: true });
}

/** Change a draft: { name?, notes?, fiscalYear?, inputs? }. */
export async function updateVersion(userId: string, id: string, b: any) {
  const v = await readVersion(userId, id);
  if (v.status !== "draft" || !["draft", "approved"].includes(v.tuition_status)) throw new BudgetError(409, "This version has gone to the board, so it can't change. Copy it, or start a revision once it's approved.");
  const name = b?.name === undefined ? v.name : String(b.name).trim().slice(0, 200);
  if (!name) throw new BudgetError(400, "Give the version a name.");
  const notes = b?.notes === undefined ? v.notes : String(b.notes).slice(0, 5000);
  const fy = b?.fiscalYear === undefined ? v.fiscal_year : Number.isInteger(+b.fiscalYear) && +b.fiscalYear >= 2000 && +b.fiscalYear <= 2100 ? +b.fiscalYear : (() => { throw new BudgetError(400, "The fiscal year is the year it starts, like 2027."); })();
  const inputs = b?.inputs === undefined ? cleanInputs(v.inputs) : cleanInputs(b.inputs);
  // An adopted tuition schedule stays as the board adopted it.
  if (v.tuition_status === "approved") inputs.tuition = cleanInputs(v.inputs).tuition;
  if (v.tuition_status === "approved" && fy !== v.fiscal_year) throw new BudgetError(409, "Its tuition schedule was adopted for this year, so the year can't change.");
  const [row] = await run(userId, (q) => q(
    "UPDATE plan_versions SET name = $2, notes = $3, fiscal_year = $4, inputs = $5, updated_at = now() WHERE id = $1 RETURNING *",
    [id, name, notes, fy, JSON.stringify(inputs)]));
  if (!row) throw new BudgetError(409, "This version can't be changed now.");
  return { ...shape(row, { full: true }), boardId: row.board_id ?? (await boardFor(userId, row.school_key)) };
}

export async function deleteVersion(userId: string, id: string) {
  const v = await readVersion(userId, id);
  if (v.status !== "draft" || v.tuition_status !== "draft") throw new BudgetError(409, "Only drafts can be deleted. This one has gone to the board.");
  await run(userId, (q) => q("DELETE FROM plan_versions WHERE id = $1", [id]));
  return { deleted: true };
}

// Test a change (./scenario.ts): what a change would do to a version, and saving it as a draft.

function tested(v: any, b: any) {
  try { return testChange(v.inputs, b?.change, b?.basis); } catch (e) {
    if (e instanceof ScenarioError) throw new BudgetError(400, e.message);
    throw e;
  }
}
const baseOf = (v: any) => ({ id: v.id, name: v.name, fiscalYear: v.fiscal_year, fiscalLabel: fiscalLabel(v.fiscal_year), status: v.status as Status, schoolKey: v.school_key });
const dollarsOf = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

/**
 * What a change would do to a version: { change: { students?, openLateMonths?, leaving?, rentMonthly?, utilitiesMonthly? },
 * basis?: { startingCash?, firstMonth?, teachingMonths? } }. Any version the person can see, in any status. Writes nothing.
 */
export async function previewChange(userId: string, id: string, b: any) {
  const v = await readVersion(userId, id);
  const { afterInputs: _afterInputs, ...p } = tested(v, b);
  return { base: baseOf(v), nothingChanged: isEmptyChange(p.change), ...p };
}

/**
 * Save a tested change as a new draft of the same school and year: the same body as the preview, plus the digest the
 * preview returned and an optional name. The version it came from is not touched, and nothing goes to the board. If
 * the plan has changed since the test (the digest no longer matches) it says so instead of saving. Sending the same
 * save again gives back the draft already made.
 */
export async function saveChange(who: Person, id: string, b: any) {
  const v = await readVersion(who.userId, id);
  const p = tested(v, b);
  if (isEmptyChange(p.change)) throw new BudgetError(400, "Change something first, then save it as a draft.");
  if (typeof b?.digest !== "string" || b.digest !== p.digest) throw new BudgetError(409, "This plan has changed since you tested it. Test the change again to see today's numbers, then save.");
  const name = (typeof b?.name === "string" && b.name.trim() ? b.name.trim() : changeName(p.change, p.after)).slice(0, 200);
  const inputs = JSON.stringify(draftInputs(p));
  const cash = p.basis.startingCash === null ? "" : ` Month-end cash was worked out from ${dollarsOf(p.basis.startingCash)} at the start of the school year.`;
  const notes = `A tested change, saved ${today()} from "${v.name}". ${p.sentences.join(" ")}${cash} The plan it came from is unchanged.`.slice(0, 5000);
  const [row] = await run(who.userId, async (q) => {
    await canSee(q, v.school_key);
    // One save at a time for a person and a source, so a second click or a retry finds the first draft.
    await q("SELECT pg_advisory_xact_lock(hashtext($1))", [`plan-test-change:${who.userId}:${v.id}`]);
    const again = await q(
      `SELECT * FROM plan_versions WHERE copied_from = $1 AND created_by = wf_me() AND status = 'draft' AND name = $2 AND inputs = $3::jsonb
          AND created_at > now() - interval '15 minutes' ORDER BY created_at DESC LIMIT 1`, [v.id, name, inputs]);
    if (again[0]) return again;
    return q(
      `INSERT INTO plan_versions (school_key, school_name, fiscal_year, name, notes, inputs, copied_from, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, wf_me()) RETURNING *`,
      [v.school_key, v.school_name, v.fiscal_year, name, notes, inputs, v.id]);
  });
  return shape(row, { full: true });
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

/** The board in MyWildflower that a school's approvals go to, matched as the menu matches them. */
async function boardFor(userId: string, schoolKey: string): Promise<string | null> {
  try {
    const m = await menuFor(userId);
    return m.schools.find((s) => s.key === schoolKey)?.boardId ?? null;
  } catch { return null; }
}

/**
 * Send a draft to the board as a resolution: { scope: "budget" | "tuition", meetingId? }. The budget's
 * resolution carries its tuition schedule; "tuition" asks for the tuition schedule alone.
 */
export async function sendToBoard(who: Person, id: string, b: any) {
  const scope = b?.scope === "tuition" ? "tuition" : "budget";
  const v = await readVersion(who.userId, id);
  if (scope === "budget" && v.status !== "draft") throw new BudgetError(409, "This budget has already gone to the board.");
  if (scope === "tuition" && (v.tuition_status !== "draft" || v.status !== "draft")) throw new BudgetError(409, "This tuition schedule has already gone to the board.");
  const boardId = isId(b?.boardId) ? b.boardId : await boardFor(who.userId, v.school_key);
  if (!boardId) throw new BudgetError(409, "This school's board isn't in MyWildflower yet. Record the board's approval by hand instead.");
  const inputs = cleanInputs(v.inputs);
  const { title, body } = resolutionText({ schoolName: v.school_name ?? "", fiscalYear: v.fiscal_year, inputs, computed: compute(inputs), scope, revises: !!v.revises });
  const actor: board.Actor = { userId: who.userId, email: who.email, name: who.name ?? null, source: "web" };
  let r: any;
  try {
    r = await board.saveResolution(actor, boardId, { title, body, method: b?.method === "written_consent" ? "written_consent" : "meeting", meetingId: isId(b?.meetingId) ? b.meetingId : undefined });
  } catch (e: any) {
    if (e instanceof board.BoardError && e.status === 403) throw new BudgetError(403, "Only people who can edit the board's papers can send it a resolution. Ask the board chair, or record the approval by hand.");
    throw e;
  }
  await asSystem(async (q) => {
    if (scope === "budget") {
      await q(`UPDATE plan_versions SET status = 'proposed', scope = 'budget', board_id = $2, resolution_id = $3,
                      tuition_status = CASE WHEN tuition_status = 'draft' THEN 'proposed' ELSE tuition_status END,
                      tuition_resolution_id = CASE WHEN tuition_status = 'draft' THEN $3 ELSE tuition_resolution_id END, updated_at = now()
                WHERE id = $1`, [v.id, boardId, r.id]);
    } else {
      await q(`UPDATE plan_versions SET tuition_status = 'proposed', scope = 'tuition', board_id = $2, tuition_resolution_id = $3, updated_at = now() WHERE id = $1`, [v.id, boardId, r.id]);
    }
  });
  return { ...(await getVersion(who.userId, id)), resolution: { id: r.id, title: r.title, boardId } };
}

/**
 * Record what the board decided when its board isn't in MyWildflower: { scope, decision: "approved" | "not_approved", approvedOn?, note? }.
 * Only for versions not tied to a resolution in the board tool (that resolution is where the decision is recorded).
 */
export async function recordDecision(who: Person, id: string, b: any) {
  const scope = b?.scope === "tuition" ? "tuition" : "budget";
  const decision: Status = b?.decision === "not_approved" ? "not_approved" : "approved";
  const v = await readVersion(who.userId, id);
  const st = scope === "budget" ? v.status : v.tuition_status;
  const rid = scope === "budget" ? v.resolution_id : v.tuition_resolution_id;
  if (scope === "tuition" && v.status !== "draft") throw new BudgetError(409, "This tuition schedule went to the board with the budget; record the budget's decision.");
  if (rid) throw new BudgetError(409, "This went to the board in MyWildflower. Record the board's vote on the resolution there.");
  if (st !== "draft" && st !== "proposed") throw new BudgetError(409, "The board's decision on this is already recorded.");
  const on = typeof b?.approvedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.approvedOn) ? b.approvedOn : today();
  const note = typeof b?.note === "string" && b.note.trim() ? `${b.note.trim().slice(0, 900)} (recorded by ${who.name || who.email})` : `Recorded by ${who.name || who.email}`;
  await asSystem((q) => setStatus(q, v, scope, decision, { on, note }));
  if (decision === "approved") await sendAdoptions({ schoolKey: v.school_key, viewer: { userId: who.userId, email: who.email } });
  return getVersion(who.userId, id);
}

/** Take back a version sent to the board while the board hasn't acted: its draft resolution is deleted. */
export async function withdraw(who: Person, id: string) {
  const v = await readVersion(who.userId, id);
  const which = v.status === "proposed" ? "budget" : v.tuition_status === "proposed" ? "tuition" : null;
  if (!which) throw new BudgetError(409, "Only a version waiting on the board can be taken back.");
  const rid = which === "budget" ? v.resolution_id : v.tuition_resolution_id;
  if (rid && v.board_id) {
    const actor: board.Actor = { userId: who.userId, email: who.email, name: who.name ?? null, source: "web" };
    try { await board.deleteResolution(actor, v.board_id, rid); } catch (e: any) {
      if (!(e instanceof board.BoardError && e.status === 404)) throw new BudgetError(e?.status === 403 ? 403 : 409, "The board's draft resolution couldn't be removed. Ask the board chair to delete it, then try again.");
    }
  }
  await asSystem((q) => setStatus(q, v, which, "draft", { clearResolution: true }));
  return getVersion(who.userId, id);
}

/* ---------- for Enrollment ---------- */

/**
 * What Enrollment uses: for each fiscal year, the adopted tuition schedule and the approved enrollment plan,
 * with the newest year first. { school, years: [{ fiscalYear, tuition?, plan? }] }.
 */
/** The few numbers the founding plan compares against: students, income, expenses, surplus. */
const totalsOf = (i: Inputs) => { const c = compute(i); return { students: c.students, totalIncome: c.totalIncome, totalExpenses: c.totalExpenses, net: c.net, fte: c.fte }; };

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
        fiscalYear: fy, fiscalLabel: fiscalLabel(fy),
        tuition: t && ti ? { versionId: t.id, versionName: t.name, approvedOn: day(t.tuition_approved_on), rates: ti.tuition.rates, fees: ti.tuition.fees, mix: ti.tuition.mix, moderateDiscount: ti.tuition.moderateDiscount, reducedDiscount: ti.tuition.reducedDiscount } : null,
        plan: p && pi ? { versionId: p.id, versionName: p.name, approvedOn: day(p.approved_on), programs: pi.enrollment.programs, totals: totalsOf(pi) } : null,
        waiting: rows.some((r) => r.fiscal_year === fy && (r.status === "proposed" || r.tuition_status === "proposed")),
      };
    }),
  };
}
