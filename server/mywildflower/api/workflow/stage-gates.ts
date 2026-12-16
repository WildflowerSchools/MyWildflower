/**
 * Startup Journey milestones that gate a school's stage (Dec 15 2026). Finishing the Visioning Advice Process opens
 * Planning; signing the network membership agreement opens Startup. When one of these milestones is finished, by the
 * site or through the assistant connector (both finish milestones in actions.completeProcess), a request for Field Guide
 * (POST /schools/:id/stage) is written to platform.journey_stage_outbox in the same transaction. The host app sends it
 * and tries again when Field Guide can't be reached (server/platform/journey/stage.ts). Writing it never stops the
 * milestone: it runs under a savepoint, and a failure is logged and rolled back to it.
 *
 * Milestones are recognised by title, following the milestone alignment of the journey to Field Guide's stages.
 */
import type { Db } from "../records";
import type { MwOptions } from "../types";
import type { Row } from "../jsonapi";

export interface StageGate { stage: "planning" | "startup"; title: RegExp; label: string }

export const STAGE_GATES: StageGate[] = [
  { stage: "planning", title: /\bvisioning advice\b/i, label: "Visioning Advice Process" },
  { stage: "startup", title: /\bmembership agreement\b/i, label: "Network membership agreement signed" },
];

/** The gate a milestone opens, if any. Only Startup Journey milestones (no due date) gate a stage. */
export function gateOf(process: { title?: unknown; due_date?: unknown }): StageGate | null {
  if (process.due_date != null) return null;
  return STAGE_GATES.find((g) => g.title.test(String(process.title ?? ""))) ?? null;
}

/** The request key for a milestone: one stage request per finished milestone, whoever finishes it and however often it is retried. */
export const stageRequestKey = (processExt: string) => `mywildflower-milestone-${processExt}`;

/** Note the stage request for a just-finished milestone, inside the transaction that finishes it. Never throws. */
export async function queueStageGate(db: Db, opts: MwOptions, process: Row, personId: number | null, today: string): Promise<boolean> {
  const gate = gateOf(process);
  if (!gate) return false;
  await db.query("SAVEPOINT stage_gate");
  try {
    const [s] = (await db.query(
      `SELECT s.fg_school_id FROM workflow_instance_workflows w
         LEFT JOIN schools s ON s.deleted_at IS NULL AND (s.id = w.school_id OR s.workflow_id = w.id)
        WHERE w.id = $1 ORDER BY s.id LIMIT 1`,
      [process.workflow_id],
    )).rows;
    const [who] = (await db.query(
      "SELECT coalesce((SELECT email FROM users WHERE person_id = $1 AND deleted_at IS NULL ORDER BY id LIMIT 1), (SELECT email FROM people WHERE id = $1)) AS email",
      [personId],
    )).rows;
    const email = String(who?.email ?? "").trim().toLowerCase();
    if (!email) throw new Error("no address for the person who finished the milestone");
    await db.query(
      `INSERT INTO platform.journey_stage_outbox (request_key, mw_workflow_id, fg_school_id, stage, milestone, effective_on, acting_for)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (request_key) DO NOTHING`,
      [stageRequestKey(process.external_identifier), process.workflow_id, s?.fg_school_id ?? null, gate.stage, String(process.title ?? gate.label).slice(0, 300), today, email],
    );
    await db.query("RELEASE SAVEPOINT stage_gate");
  } catch (err) {
    await db.query("ROLLBACK TO SAVEPOINT stage_gate").catch(() => {});
    console.error("[mw] stage request for Field Guide not queued:", (err as Error).message);
    return false;
  }
  // Sent once the change is committed; anything not sent now is picked up by the host's next run.
  try { opts.onStageGateQueued?.(); } catch (err) { console.error("[mw] onStageGateQueued failed", err); }
  return true;
}
