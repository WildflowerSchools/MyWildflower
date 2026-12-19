// Startup Journey milestones and Field Guide (Dec 14 2026; milestone alignment sheet, Dec 12). Field Guide keeps the
// school's stage and facts, so completing certain milestones in MyWildflower writes there:
//
//   Complete Visioning Advice Process         visioningAdviceCompletedOn (decided), and the school moves to planning
//   Complete Planning Advice Process          planningAdviceCompletedOn (decided), and the school's working facts are
//                                             marked decided: this is the lock-in (Matt, Dec 13 2026)
//   Sign Wildflower Network Membership ...    the school moves to startup
//
// Field Guide moves a school only forward, only while it is working toward opening, and never to year 1 (opening and
// pausing stay with staff for now). The other milestones whose facts Field Guide had no place for (licensing, bank,
// state filings, calendar, benefits, loan stage, handbook) are published only from a reviewed main plan.
//
// Each completion waits in journey_fact_writes (sql/029) with who completed it, so nothing is lost when Field Guide
// can't be reached; the server sends it at once and tries again every few minutes.

import { backgroundJobsAllowed } from "../../staging";
import { asSystem } from "../db";
import { FieldGuideError, fieldGuide, fieldGuideConfigured, fieldGuideJobReady } from "../fieldguide";
import { menuFor } from "../menu/service";
import { planningTarget } from "./staff";

export interface MilestoneWrite { stage?: "planning" | "startup"; dateFact?: string; settleWorking?: boolean; profileSection?: string }

/** What each milestone writes, by its title (the journey's titles are the same in English for every school). */
const MILESTONES: Array<{ match: RegExp } & MilestoneWrite> = [
  { match: /^complete (the )?visioning advice process/i, stage: "planning", dateFact: "visioningAdviceCompletedOn" },
  { match: /^complete (the )?planning advice process/i, dateFact: "planningAdviceCompletedOn", settleWorking: true },
  { match: /^sign (the )?wildflower network membership agreement/i, stage: "startup" },
];

/** Milestones whose facts the teacher leader records on the School profile (its "Startup Journey" section). */
const PROFILE_MILESTONES: RegExp[] = [
  /startup operations handbook/i, /research licensing process/i, /licensing application/i,
  /state specific tax-exemptions/i, /open a bank account/i, /prepare school calendar/i, /purchase employee benefits/i,
  /sunlight loan|wildflower sunlight loan/i,
];

export function milestoneWrites(title: unknown): MilestoneWrite | null {
  const t = String(title ?? "").trim();
  const found = MILESTONES.find((m) => m.match.test(t));
  const profile = PROFILE_MILESTONES.some((re) => re.test(t));
  if (!found && !profile) return null;
  const { match: _m, ...w } = found ?? { match: /$/ };
  return { ...w, ...(profile ? { profileSection: "startup" } : {}) };
}

const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

/**
 * A milestone was just completed by this person. If it writes to Field Guide, queue it for the school whose journey it
 * is (as the person's menu finds it) and send it. Never throws: the journey step is already saved.
 */
export async function milestoneCompleted(o: { userId: string; email: string; workflowKey: string; title: string; completedOn?: string }) {
  try {
    const w = milestoneWrites(o.title);
    if (!w || (!w.stage && !w.dateFact && !w.settleWorking) || !fieldGuideConfigured()) return;
    const school = (await menuFor(o.userId)).schools.find((s) => s.journeyKey === o.workflowKey);
    if (!school || school.relation !== "teacher_leader") return;
    const fg = await planningTarget(o.userId, school.key);
    if (!fg) return;
    const completedOn = o.completedOn ?? todayIso();
    const payload = {
      ...(w.stage ? { stage: w.stage } : {}),
      ...(w.dateFact ? { facts: { [w.dateFact]: completedOn } } : {}),
      ...(w.settleWorking ? { settleWorking: true } : {}),
    };
    await asSystem((q) => q(
      `INSERT INTO journey_fact_writes(workflow_key, milestone, fg_school_id, acting_for, payload, completed_on)
       VALUES($1, $2, $3, $4, $5::jsonb, $6::date) ON CONFLICT (workflow_key, milestone) DO NOTHING`,
      [o.workflowKey, o.title.slice(0, 300), fg, o.email.toLowerCase(), JSON.stringify(payload), completedOn]));
    await sendMilestones();
  } catch (e: any) {
    console.error("journey milestone to field guide failed:", e?.message ?? e);
  }
}

interface Waiting { id: string; milestone: string; fg_school_id: string; acting_for: string; payload: { stage?: string; facts?: Record<string, unknown>; settleWorking?: boolean }; completed_on: unknown }
const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : String(v).slice(0, 10));

async function note(id: string, set: { written?: unknown; failed?: string; error?: string }) {
  await asSystem((q) => q(
    `UPDATE journey_fact_writes SET attempts = attempts + 1, updated_at = now(),
            written_at = CASE WHEN $2::jsonb IS NOT NULL THEN now() ELSE written_at END,
            result = coalesce($2::jsonb, result),
            failed_at = CASE WHEN $3::text IS NOT NULL THEN now() ELSE failed_at END,
            last_error = coalesce($3, $4, CASE WHEN $2::jsonb IS NOT NULL THEN NULL ELSE last_error END)
      WHERE id = $1`,
    [id, set.written === undefined ? null : JSON.stringify(set.written), set.failed ?? null, set.error ?? null]));
}

/** Send the milestones still waiting. Each step is safe to repeat, so a half-sent one is simply sent again. */
export async function sendMilestones(): Promise<number> {
  if (!(await fieldGuideJobReady())) return 0;
  let sent = 0;
  const waiting = await asSystem((q) => q<Waiting>(
    `SELECT id, milestone, fg_school_id, acting_for, payload, completed_on FROM journey_fact_writes
      WHERE written_at IS NULL AND failed_at IS NULL ORDER BY created_at LIMIT 50`));
  for (const w of waiting) {
    const base = `/schools/${w.fg_school_id}`;
    const opts = { actingFor: w.acting_for };
    const source = `Startup Journey: ${w.milestone}`.slice(0, 200);
    const on = dayOf(w.completed_on);
    const result: Record<string, unknown> = {};
    try {
      if (w.payload.facts && Object.keys(w.payload.facts).length) {
        await fieldGuide("PUT", `${base}/facts`, { ...opts, body: { facts: w.payload.facts, source } });
        const r = await fieldGuide<{ settled: string[] }>("POST", `${base}/facts/settle`, { ...opts, body: { status: "decided", keys: Object.keys(w.payload.facts), source, effectiveFrom: on } });
        result.facts = r.settled;
      }
      if (w.payload.stage) {
        const r = await fieldGuide<{ moved: boolean; stage: string; reason?: string }>("POST", `${base}/stage`, { ...opts, body: { stage: w.payload.stage, milestone: w.milestone.slice(0, 200), requestKey: `mw-journey-${w.id}`, effectiveOn: on } });
        result.stage = r;
      }
      if (w.payload.settleWorking) {
        const r = await fieldGuide<{ settled: string[] }>("POST", `${base}/facts/settle`, { ...opts, body: { status: "decided", source, note: `Marked decided when the school completed ${w.milestone}` } });
        result.decided = r.settled;
      }
      await note(w.id, { written: result });
      sent++;
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 1000) : "Field Guide couldn't be reached.";
      // A refusal is final (the person isn't the school's teacher leader any more, or a value doesn't fit), except a 404
      // for the address itself: Field Guide doesn't have this endpoint yet, so it waits.
      const routeMissing = e instanceof FieldGuideError && e.status === 404 && e.code !== "school_not_found";
      if (e instanceof FieldGuideError && !e.retryable && !routeMissing) await note(w.id, { failed: msg });
      else await note(w.id, { error: msg });
    }
  }
  return sent;
}

let timer: NodeJS.Timeout | null = null;
/** Every five minutes, send milestones that are still waiting. */
export function startJourneySync(): void {
  if (timer || !fieldGuideConfigured() || !backgroundJobsAllowed()) return;
  timer = setInterval(() => { void sendMilestones().catch((e) => console.error("journey sync failed:", e?.message ?? e)); }, 5 * 60_000);
  timer.unref?.();
}
