// What a board adopts goes to Field Guide (Dec 14 2026; all data on schools belongs in Field Guide, Dec 13). When a
// school's board adopts an annual plan, or only its tuition schedule, the facts it settles are written there as
// ratified school facts, in force from the start of the plan's fiscal year (or from the day it was adopted, for a
// revision during the year): programs and students, tuition, budget totals, staffing.
//
// Each adoption waits in plan_fact_writes (sql/029), written in the same transaction as the plan's status change, so
// nothing is lost when Field Guide can't be reached. Field Guide takes them for one of the school's current teacher
// leaders or board members, so the server sends each one for the person using the plan when there is one, else for
// the board's teacher leaders and members in turn. It tries at once and then every few minutes until Field Guide has it.

import { backgroundJobsAllowed } from "../../staging";
import { asSystem, type Q } from "../db";
import { FieldGuideError, fieldGuide, fieldGuideConfigured, fieldGuideJobReady } from "../fieldguide";
import { AGE_GROUPS, cleanInputs, compute, fiscalLabel, fundraisingPlan, type Inputs } from "./model";

const pad = (n: number) => String(n).padStart(2, "0");
const minutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${pad(m || 0)}`; };
const round = (n: number) => Math.round(Number.isFinite(n) ? n : 0);

/** The fiscal year's first day: the plan's year starts in July (service.ts, currentFiscalYear). */
export const fiscalYearStart = (fy: number) => `${fy}-07-01`;
/** Facts take effect when the year starts, or on the day adopted if that is later (a revision during the year). */
export const effectiveFrom = (fy: number, adoptedOn: string | null) => {
  const start = fiscalYearStart(fy);
  return adoptedOn && adoptedOn > start ? adoptedOn : start;
};

/** The tuition schedule's facts: the rates as adopted, the three tuition levels, the mix, and care fees. */
export function tuitionFacts(i: Inputs): Record<string, unknown> {
  const t = i.tuition;
  const rates = t.rates.filter((r) => r.annual > 0);
  const facts: Record<string, unknown> = {};
  if (!rates.length) return facts;
  facts.tuitionSchedule = rates.map((r) => [r.program, r.option, round(r.annual)]);
  const full = Math.max(...rates.map((r) => r.annual));
  facts.tuitionFull = round(full);
  if (t.moderateDiscount > 0 && t.mix.moderate > 0) facts.tuitionModerate = round(full * (1 - t.moderateDiscount / 100));
  if (t.reducedDiscount > 0 && t.mix.reduced > 0) facts.tuitionReduced = round(full * (1 - t.reducedDiscount / 100));
  if (t.mix.full + t.mix.moderate + t.mix.reduced > 0) {
    facts.mixFull = round(t.mix.full); facts.mixModerate = round(t.mix.moderate); facts.mixReduced = round(t.mix.reduced);
  }
  for (const [key, re] of [["feeBefore", /before/i], ["feeAfter", /after/i], ["feeSummer", /summer|vacation/i]] as const) {
    const fee = t.fees.find((f) => re.test(f.name) && f.perStudent > 0);
    if (fee) facts[key] = round(fee.perStudent);
  }
  return facts;
}

/** The whole plan's facts: what the school is (kind, programs, size, hours, ratios, staff) and the budget's totals. */
export function budgetFacts(i: Inputs, fiscalYear: number): Record<string, unknown> {
  const c = compute(i);
  const programs = i.enrollment.programs.filter((p) => p.seats > 0 || p.students > 0);
  const facts: Record<string, unknown> = {
    kind: i.kind === "charter" ? "Charter" : "Independent",
    planFiscalYear: fiscalYear,
    planStudents: round(c.students),
    budgetIncome: Math.max(0, round(c.totalIncome)),
    budgetExpenses: Math.max(0, round(c.totalExpenses)),
    staffFte: Math.round(c.fte * 100) / 100,
  };
  if (programs.length) facts.planPrograms = programs.map((p) => [p.name, AGE_GROUPS[p.ageGroup] ?? p.ageGroup, String(p.rooms), String(p.seats), String(p.students)]);
  if (c.seats > 0) facts.capacity = round(c.seats);
  const count = (re: RegExp) => i.staffing.positions.filter((p) => re.test(p.role)).reduce((n, p) => n + p.count, 0);
  if (i.staffing.positions.length) {
    facts.staffTeacherLeaders = count(/teacher leader/i);
    facts.staffAssistants = count(/assist/i);
  }
  // The school day: from the first to the last block that isn't before or after care.
  const day = i.schedule.blocks.filter((b) => !/\bcare\b|before|after[ -]?school/i.test(b.name) && /^\d{1,2}:\d{2}$/.test(b.start) && /^\d{1,2}:\d{2}$/.test(b.end));
  if (day.length) {
    const start = day.reduce((a, b) => (minutes(b.start) < minutes(a) ? b.start : a), day[0].start);
    const end = day.reduce((a, b) => (minutes(b.end) > minutes(a) ? b.end : a), day[0].end);
    if (minutes(end) > minutes(start)) facts.dayHours = `${clock(start)} to ${clock(end)}`;
  }
  const ratios = i.ratios.filter((r) => r.childrenPerAdult > 0)
    .map((r) => `${AGE_GROUPS[r.ageGroup] ?? r.ageGroup}: 1 adult to ${r.childrenPerAdult} children${r.maxGroup ? `, groups up to ${r.maxGroup}` : ""}`);
  if (ratios.length) facts.ratios = ratios.join("; ");
  const fundraising = fundraisingPlan(i).total;
  if (fundraising > 0) facts.fundraisingGoal = round(fundraising);
  return facts;
}

/**
 * Queue what the board adopted, in the transaction that records the adoption. scope budget: the whole plan (its tuition
 * schedule too when it went with it); tuition: the schedule alone.
 */
export async function queueAdoption(q: Q, v: any, scope: "budget" | "tuition", adoptedOn: string | null, withTuition = false) {
  const inputs = cleanInputs(v.inputs);
  const facts = scope === "tuition" ? tuitionFacts(inputs) : { ...budgetFacts(inputs, v.fiscal_year), ...(withTuition ? tuitionFacts(inputs) : {}) };
  if (!Object.keys(facts).length) return;
  const what = scope === "tuition" ? "tuition schedule" : "annual plan";
  const source = `MyWildflower ${what} ${fiscalLabel(v.fiscal_year)}, adopted by the board${v.resolution_id || v.tuition_resolution_id ? " (resolution)" : ""}`.slice(0, 200);
  await q(
    `INSERT INTO plan_fact_writes(version_id, school_key, scope, facts, effective_from, source)
     VALUES($1, $2, $3, $4::jsonb, $5::date, $6)
     ON CONFLICT (version_id, scope, effective_from) DO UPDATE SET facts = EXCLUDED.facts, source = EXCLUDED.source,
       written_at = NULL, failed_at = NULL, attempts = 0, last_error = NULL, updated_at = now()`,
    [v.id, v.school_key, scope, JSON.stringify(facts), effectiveFrom(v.fiscal_year, adoptedOn), source]);
}

interface Waiting { id: string; version_id: string; school_key: string; facts: Record<string, unknown>; effective_from: unknown; source: string; board_id: string | null; fg_school_id: string | null; target: string | null }
export interface Viewer { userId: string; email: string }

const dayOf = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : String(v).slice(0, 10));

/** Who Field Guide may take the adoption from: the person using the plan, then the board's teacher leaders and members. */
async function candidates(w: Waiting, viewer?: Viewer): Promise<string[]> {
  const out: string[] = viewer?.email ? [viewer.email.toLowerCase()] : [];
  if (w.board_id) {
    const rows = await asSystem((q) => q<{ email: string }>(
      `SELECT email FROM board_members WHERE board_id = $1 AND status = 'active' AND kind IN ('teacher_leader', 'director') AND (term_start IS NULL OR term_start <= current_date) AND (term_end IS NULL OR term_end >= current_date)
        ORDER BY kind = 'teacher_leader' DESC, email LIMIT 12`, [w.board_id]));
    for (const r of rows) if (!out.includes(r.email)) out.push(r.email);
  }
  return out;
}

async function note(id: string, set: { written?: unknown; failed?: string; error?: string }) {
  await asSystem((q) => q(
    `UPDATE plan_fact_writes SET attempts = attempts + 1, updated_at = now(), sending_since = NULL,
            written_at = CASE WHEN $2::jsonb IS NOT NULL THEN now() ELSE written_at END,
            result = coalesce($2::jsonb, result),
            failed_at = CASE WHEN $3::text IS NOT NULL THEN now() ELSE failed_at END,
            last_error = coalesce($3, $4, CASE WHEN $2::jsonb IS NOT NULL THEN NULL ELSE last_error END)
      WHERE id = $1`,
    [id, set.written === undefined ? null : JSON.stringify(set.written), set.failed ?? null, set.error ?? null]));
}

/**
 * Send waiting adoptions to Field Guide: all of them, or one school's when a person is using its plan (their own
 * access then finds the school's Field Guide id when the board doesn't carry it). Never throws.
 */
export async function sendAdoptions(o: { schoolKey?: string; viewer?: Viewer } = {}): Promise<number> {
  if (!(await fieldGuideJobReady())) return 0;
  let sent = 0;
  try {
    const waiting = await asSystem((q) => q<Waiting>(
      `SELECT w.id, w.version_id, w.school_key, w.facts, w.effective_from, w.source, v.board_id, wf_plan_sync_target(w.school_key) AS fg_school_id, v.ratification->>'target' AS target
         FROM plan_fact_writes w JOIN plan_versions v ON v.id = w.version_id
        WHERE w.written_at IS NULL AND w.failed_at IS NULL AND ($1::text IS NULL OR w.school_key = $1)
        ORDER BY w.effective_from, w.created_at LIMIT 50`, [o.schoolKey ?? null]));
    for (const w of waiting) {
      // The background worker and the user opening Planning can race. Claim
      // just this row and allow recovery if a worker stops mid-request.
      const [claim] = await asSystem(q => q(
        `UPDATE plan_fact_writes SET sending_since = now()
           WHERE id = $1 AND written_at IS NULL AND failed_at IS NULL
             AND (sending_since IS NULL OR sending_since < now() - interval '5 minutes')
         RETURNING id`, [w.id]));
      if (!claim) continue;
      const fg = w.fg_school_id;
      if ((w.target && fg !== w.target) || (w.board_id && fg !== w.board_id)) {
        await note(w.id, { error: "The school link changed. Check the ratified plan and its school before retrying." });
        continue;
      }
      if (!fg) { await note(w.id, { error: "This school isn't linked to Field Guide yet." }); continue; }
      const body = { facts: w.facts, source: w.source, effectiveFrom: dayOf(w.effective_from) };
      let done = false;
      for (const email of await candidates(w, o.viewer)) {
        try {
          const r = await fieldGuide<{ adopted: string[]; unchanged: string[]; skipped: unknown[] }>("POST", `/schools/${fg}/facts/adopt`, { body, actingFor: email });
          await note(w.id, { written: { adopted: r.adopted, unchanged: r.unchanged, skipped: r.skipped } });
          sent++; done = true;
          break;
        } catch (e) {
          if (e instanceof FieldGuideError && e.status === 403) continue;
          // Field Guide refused the facts themselves, or doesn't know the school: no point trying again. (A 404 for the
          // address itself means Field Guide doesn't have this endpoint yet, so it waits.)
          if (e instanceof FieldGuideError && (e.status === 400 || (e.status === 404 && e.code === "school_not_found"))) { await note(w.id, { failed: e.message.slice(0, 1000) }); done = true; break; }
          await note(w.id, { error: e instanceof Error ? e.message.slice(0, 1000) : "Field Guide couldn't be reached." });
          done = true;
          break;
        }
      }
      if (!done) await note(w.id, { error: "Field Guide takes this only from one of the school's current teacher leaders or board members. It goes the next time one of them opens the plan." });
    }
  } catch (e: any) {
    console.error("plan facts to field guide failed:", e?.message ?? e);
  }
  return sent;
}

/** Whether a version's adoptions have reached Field Guide, for the plan page. */
export async function adoptionStatus(versionId: string) {
  const rows = await asSystem((q) => q<{ scope: string; written_at: unknown; failed_at: unknown; last_error: string | null; result: any }>(
    "SELECT scope, written_at, failed_at, last_error, result FROM plan_fact_writes WHERE version_id = $1 ORDER BY created_at DESC", [versionId]));
  return rows.map((r) => ({
    scope: r.scope,
    state: r.written_at ? "written" : r.failed_at ? "failed" : "waiting",
    message: r.written_at ? null : r.last_error,
    skipped: r.written_at ? (r.result?.skipped ?? []) : [],
  }));
}

let timer: NodeJS.Timeout | null = null;
/** Every five minutes, send adoptions that are still waiting. */
export function startAdoptionSync(): void {
  if (timer || !fieldGuideConfigured() || !backgroundJobsAllowed()) return;
  timer = setInterval(() => { void sendAdoptions(); }, 5 * 60_000);
  timer.unref?.();
}
