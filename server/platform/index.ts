// The platform base every WildflowerOS module sits on: database rules, sign-in, the Claude
// connector, and each module's routes. server/index.ts (or routes.ts) calls setupPlatform(app) once,
// after setupAuth(app) and before the catch-all page route.

import type { Express, NextFunction, Request, Response } from "express";
import express from "express";
import { migratePlatform } from "./db";
import { facilitiesRouter } from "./facilities/routes";
import { failStaleJobs } from "./facilities/jobs";
import { mountConnector } from "./mcp";
import { startStaffSync } from "./staffList";

export { registerConnectorModule, type ConnectorContext, type ConnectorModule, type ConnectorUser } from "./mcp/modules";

let ready = false;
/** True once the database rules are in place. Until then facilities and the connector answer 503. */
export const platformReady = () => ready;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Keep trying the database setup until it works: a slow or busy database at startup must not leave facilities off. */
async function prepare(): Promise<void> {
  for (let attempt = 1; !ready; attempt++) {
    try {
      // Never wait forever on one attempt: a connection that neither opens nor fails is given up on and retried.
      // The limit is generous because this now runs alongside the site's own set-up, which keeps this process busy
      // for long stretches: at 45 seconds a healthy first attempt was given up on while its answers sat unread.
      let timer: NodeJS.Timeout | undefined;
      const giveUp = new Promise<never>((_ok, fail) => { timer = setTimeout(() => fail(new Error("database setup took longer than 2 minutes")), 120_000); });
      try { await Promise.race([migratePlatform(), giveUp]); } finally { clearTimeout(timer); }
      ready = true;
      console.log(`[platform] database rules in place (attempt ${attempt})`);
      // Builds and reviews this process might have been running died with the last one: don't leave them "running".
      void failStaleJobs();
    } catch (err) {
      console.error(`[platform] database setup failed (attempt ${attempt}); facilities and the Claude connector are off until it succeeds:`, err);
      await wait(Math.min(60_000, 5_000 * attempt));
    }
  }
}

let preparing: Promise<void> | null = null;
/**
 * Begin the database set-up now, without waiting for it. Start-up calls this early (server/mywildflower/host.ts, once
 * the Library's own tables are in place) so the set-up runs while the site is being prepared instead of after it.
 * Safe to call more than once: there is only ever one set-up.
 */
export function startPlatformSetup(): Promise<void> {
  preparing ??= prepare();
  return preparing;
}

export async function setupPlatform(app: Express): Promise<void> {
  // Fail closed for facilities and the connector only: the rest of the site keeps running, and these
  // paths answer 503 until the database rules are confirmed in place.
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (ready) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Facilities is starting up. Try again in a minute." });
  };
  for (const p of ["/api/facilities", "/mcp", "/oauth"]) app.use(p, gate);
  mountConnector(app);
  app.use("/api/facilities", express.json({ limit: "2mb" }), facilitiesRouter);
  // Wait briefly so a normal start is ready before the first request, but never hold the whole site up.
  const done = startPlatformSetup();
  // The Wildflower staff list, copied from Field Guide once the database is ready and then every hour (./staff.ts).
  startStaffSync(platformReady);
  await Promise.race([done, wait(20_000)]);
}
