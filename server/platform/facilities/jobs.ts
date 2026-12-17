// Deadlines for the toolkit's background jobs (city guide builds in support.ts, document reviews in deal.ts).
// A job runs after the request that started it returns, so nothing else would ever notice one that hangs:
// every run gets an overall deadline, its own attempt id (only the current attempt may save a result), and a
// row left "running" past STALE_MS (a restart, a crash, a lost write) is marked failed when read and at startup.

import { asSystem } from "../db";

export const limits = {
  /** A run is given up on after this long, and its row is marked failed. */
  deadlineMs: 6 * 60_000,
  /** A row still "running" after this long is marked failed whatever this process thinks (no run lasts this long). */
  staleMs: 10 * 60_000,
};

export class DeadlineError extends Error {}

/** The job's result, or a DeadlineError once `ms` has passed. The job itself is not stopped; it just can't save. */
export async function withDeadline<T>(job: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_ok, fail) => { timer = setTimeout(() => fail(new DeadlineError(message)), ms); });
  try { return await Promise.race([job, late]); } finally { clearTimeout(timer); }
}

export const minutes = (ms: number) => Math.round(ms / 60_000);
export const GUIDE_STALE_ERROR = "Making the guide stopped before it finished (the server may have restarted). Try again.";
export const REVIEW_STALE_ERROR = "The review stopped before it finished (the server may have restarted). Run it again.";

const ago = () => limits.staleMs / 1000;

/** Mark city guides left "running" too long as failed. Returns how many changed. */
export async function failStaleGuides(): Promise<number> {
  return (await asSystem((q) => q(`UPDATE facilities_city_guides SET build_status = 'failed', build_error = $2
    WHERE build_status = 'running' AND build_started_at < now() - make_interval(secs => $1) RETURNING id`, [ago(), GUIDE_STALE_ERROR]))).length;
}

/** Mark document reviews left "running" too long as failed (one project's, or every project's). Returns how many changed. */
export async function failStaleReviews(projectId?: string): Promise<number> {
  return (await asSystem((q) => q(`UPDATE facilities_documents SET review_status = 'failed', review_error = $2
    WHERE review_status = 'running' AND (review_started_at IS NULL OR review_started_at < now() - make_interval(secs => $1))
      AND ($3::uuid IS NULL OR project_id = $3) RETURNING id`, [ago(), REVIEW_STALE_ERROR, projectId ?? null]))).length;
}

/** At startup: every job this process ran is gone, so rows left "running" too long are marked failed. Never throws. */
export async function failStaleJobs(): Promise<void> {
  try {
    const [guides, reviews] = [await failStaleGuides(), await failStaleReviews()];
    if (guides || reviews) console.log(`[facilities] marked ${guides} city guide build(s) and ${reviews} document review(s) left running as failed`);
  } catch (e: any) { console.error("[facilities] could not check for builds and reviews left running:", e?.message ?? e); }
}
