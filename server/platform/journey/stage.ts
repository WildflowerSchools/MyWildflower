// Sends the stage requests MyWildflower's Startup Journey queues when a milestone that gates a stage is finished
// (server/mywildflower/api/workflow/stage-gates.ts; table sql/040_journey_stage_outbox.sql) to Field Guide:
// POST /schools/:id/stage { stage, milestone, requestKey, effectiveOn }, as the person who finished the milestone.
// The same request key is sent each time, so a retry never moves a school twice. Field Guide's answer is kept: moved,
// or not moved with the reason, and for Startup the advice process facts it still needs (missing). An answer of
// moved: false is recorded, not treated as a failure. Like the board's changes (board/fieldguide.ts), a request Field
// Guide could not take is tried again later with growing waits; one it refuses is marked failed with its reason.

import { backgroundJobsAllowed } from "../../staging";
import { asSystem } from "../db";
import { FieldGuideError, fieldGuide, fieldGuideConfigured, fieldGuideJobReady } from "../fieldguide";

const MAX_ATTEMPTS = 8;
let running: Promise<number> | null = null;

/** Finds a school's Field Guide id from its MyWildflower workflow, for a request queued before the school was linked. */
let schoolOf: ((mwWorkflowId: number) => Promise<string | null>) | null = null;
export function setStageSchoolResolver(fn: typeof schoolOf): void { schoolOf = fn; }

export interface StageAnswer { moved: boolean; stage?: string; status?: string; reason?: string; missing?: string[] }

/** Send every stage request that is due. One run at a time; returns how many Field Guide took. */
export function sendStagePending(): Promise<number> {
  if (!fieldGuideConfigured()) return Promise.resolve(0);
  if (running) return running;
  running = (async () => {
    let sent = 0;
    try {
      if (!(await fieldGuideJobReady())) return 0;
      const rows = await asSystem((q) => q("SELECT * FROM journey_stage_outbox WHERE status = 'pending' AND next_attempt_at <= now() ORDER BY id LIMIT 50"));
      for (const row of rows) {
        try {
          let fg: string | null = row.fg_school_id;
          if (!fg && schoolOf) fg = await schoolOf(Number(row.mw_workflow_id));
          if (!fg) throw new FieldGuideError(0, "not_linked", "The school isn't linked to Field Guide yet.");
          const day = row.effective_on instanceof Date ? row.effective_on.toISOString().slice(0, 10) : String(row.effective_on).slice(0, 10);
          const answer = await fieldGuide<StageAnswer>("POST", `/schools/${fg}/stage`, {
            body: { stage: row.stage, milestone: row.milestone, requestKey: row.request_key, effectiveOn: day },
            actingFor: row.acting_for, idempotencyKey: row.request_key,
          });
          await asSystem((q) => q(`UPDATE journey_stage_outbox SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL,
            fg_school_id = $2, result = $3::jsonb WHERE id = $1`, [row.id, fg, JSON.stringify(answer ?? {})]));
          if (answer && answer.moved === false) {
            console.log(`[journey] Field Guide did not move school ${fg} to ${row.stage}: ${answer.reason ?? ""}${answer.missing?.length ? ` (missing ${answer.missing.join(", ")})` : ""}`);
          }
          sent++;
        } catch (e: any) {
          const retry = !(e instanceof FieldGuideError) || e.retryable || e.code === "not_linked";
          const attempts = row.attempts + 1;
          const failed = !retry || attempts >= MAX_ATTEMPTS;
          const message = String(e?.message ?? e).slice(0, 1000);
          console.error(`[journey] stage request ${row.request_key} ${failed ? "failed" : "will be tried again"}: ${message}`);
          await asSystem((q) => q(`UPDATE journey_stage_outbox SET attempts = $2::int, last_error = $3, status = $4,
            next_attempt_at = now() + make_interval(mins => least(power(2, $2::int)::int, 720)) WHERE id = $1`, [row.id, attempts, message, failed ? "failed" : "pending"]));
        }
      }
    } finally { running = null; }
    return sent;
  })();
  return running;
}

/** Send soon, without holding up the request that finished the milestone. */
export function sendStageSoon(): void {
  setTimeout(() => { void sendStagePending().catch((e) => console.error("[journey] stage sync failed:", e?.message ?? e)); }, 50);
}

let timer: NodeJS.Timeout | null = null;
/** Every five minutes, send what is due (requests that waited because Field Guide could not be reached). */
export function startStageSync(): void {
  if (timer || !fieldGuideConfigured() || !backgroundJobsAllowed()) return;
  timer = setInterval(() => { void sendStagePending().catch((e) => console.error("[journey] stage sync failed:", e?.message ?? e)); }, 5 * 60_000);
  timer.unref?.();
}
