import { logger } from "./logger.js";
import { isIndexing, runReindex } from "./services/indexer.js";
import { isStaging } from "../../staging.js";

export function nightlyEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.NODE_ENV === "production" && env.REPLIT_DEPLOYMENT === "1" &&
    env.MW_LIBRARY === "1" && !isStaging(env) && env.MW_LIBRARY_NIGHTLY !== "0";
}

// The most recent 03:10 UTC, including yesterday's if we woke before today's run.
export function nightlySlot(now: Date): number {
  const slot = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 10);
  return slot > now.getTime() ? slot - 86400000 : slot;
}

let started = false;
export function startScheduler(): void {
  if (started || !nightlyEnabled(process.env)) return;
  started = true;
  let handled = 0, checking = false;
  // Reindex already recomputes scores. Catch up once after a missed night, never replay the backlog.
  const tick = async () => {
    const slot = nightlySlot(new Date());
    if (checking || handled >= slot || isIndexing()) return;
    checking = true;
    try {
      const trigger = Date.now() - slot < 60000 ? "scheduler" : "catch-up";
      await runReindex(trigger, { since: new Date(slot) });
      handled = slot;
    } catch {
      logger.warn("Library index unavailable or busy; will retry the start");
    } finally { checking = false; }
  };
  setTimeout(() => void tick(), 45000).unref();
  setInterval(() => void tick(), 60000).unref();
}
