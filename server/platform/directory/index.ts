// The directory's link to Field Guide, for MyWildflower administrators (directory/sync.ts says what it does).
// Also the signed-in person's own profile and qualifications, which Field Guide keeps (own.ts, qualifications.ts).
//   GET  /api/admin/directory-sync   how many directory people and schools are linked, edits waiting, the last runs
//   POST /api/admin/directory-sync   { action: "link" | "refresh" | "send", dryRun?: boolean (default true), full?: boolean,
//                                     schoolLinks?, personLinks?: { [MyWildflower id]: Field Guide id } (confirmed matches) }
// A run reads all of Field Guide's directory, which can take longer than one request may wait, so it runs in the
// background and GET reports it. server/routes.ts calls mountDirectory(app) once, after setupPlatform(app).

import express, { type Express, type Request, type Response } from "express";
import { currentUser } from "../auth";
import { asSystem, asUser } from "../db";
import { linkDirectory, refreshDirectory, sendDirectoryEdits, startDirectorySync } from "./sync";
import { OwnProfileError, ownProfile, saveOwnProfile } from "./own";
import { addMyQualification, archiveMyQualification, listMyQualifications, updateMyQualification } from "./qualifications";

type Job = { action: string; dryRun: boolean; full: boolean; startedAt: string; state: "working" | "done" | "failed"; result?: unknown; message?: string };
let job: Job | null = null; // one process; one run at a time

async function admin(req: Request, res: Response) {
  const u = currentUser(req);
  if (!u) { res.status(401).json({ message: "Sign in first." }); return null; }
  const [me] = await asUser(u.dbUserId, (q) => q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin"));
  if (!me?.admin) { res.status(403).json({ message: "Only MyWildflower administrators can do this." }); return null; }
  return u;
}

/** The directory link's state: counts linked, edits waiting, the last runs and the run going now, if any. */
export async function directoryStatus() {
  return { ...(await status()), job };
}

export class DirectoryJobError extends Error { constructor(public status: number, message: string) { super(message); } }

/**
 * Start a run in the background (the admin route and the connector's administrator tool both start runs this way).
 * dryRun (the default) only reports what would change. Answers the job, which directoryStatus() follows.
 */
export function startDirectoryJob(input: { action?: unknown; dryRun?: unknown; full?: unknown; schoolLinks?: unknown; personLinks?: unknown }): Job {
  const action = String(input.action ?? "");
  if (!["link", "refresh", "send"].includes(action)) throw new DirectoryJobError(400, "action is link, refresh or send");
  if (job?.state === "working") throw new DirectoryJobError(409, "A run is already going.");
  const dryRun = input.dryRun !== false, full = input.full === true;
  const pairs = (links: unknown) => {
    const out: Record<string, string> = {};
    if (links && typeof links === "object") for (const [k, v] of Object.entries(links)) if (/^\d+$/.test(k) && typeof v === "string") out[k] = v;
    return out;
  };
  const schoolLinks = pairs(input.schoolLinks), personLinks = pairs(input.personLinks);
  job = { action, dryRun, full, startedAt: new Date().toISOString(), state: "working" };
  const run = job;
  void (async () => {
    try {
      run.result = action === "link" ? await linkDirectory({ dryRun, schoolLinks, personLinks })
        : action === "refresh" ? await refreshDirectory({ dryRun, full })
        : { sent: await sendDirectoryEdits() };
      run.state = "done";
    } catch (e: any) {
      run.state = "failed";
      run.message = String(e?.message ?? e).slice(0, 500);
    }
  })();
  return run;
}

async function status() {
  return asSystem(async (q) => {
    const [cols] = await q<{ ok: boolean }>(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'mywildflower'
      AND table_name = 'people' AND column_name = 'fg_person_id') AS ok`);
    const counts = cols?.ok ? (await q(`SELECT
        (SELECT count(*)::int FROM mywildflower.people WHERE deleted_at IS NULL) AS people,
        (SELECT count(*)::int FROM mywildflower.people WHERE deleted_at IS NULL AND fg_person_id IS NOT NULL) AS "peopleLinked",
        (SELECT count(*)::int FROM mywildflower.schools WHERE deleted_at IS NULL) AS schools,
        (SELECT count(*)::int FROM mywildflower.schools WHERE deleted_at IS NULL AND fg_school_id IS NOT NULL) AS "schoolsLinked"`))[0] : null;
    const edits = (await q(`SELECT count(*) FILTER (WHERE written_at IS NULL AND failed_at IS NULL)::int AS waiting,
        count(*) FILTER (WHERE failed_at IS NOT NULL)::int AS failed,
        count(*) FILTER (WHERE written_at IS NULL AND failed_at IS NULL AND attempts >= 50)::int AS "retryingSlowly", count(*) FILTER (WHERE in_review_at IS NOT NULL)::int AS "inReview"
        FROM directory_fg_writes`))[0];
    const runs = await q(`SELECT kind, changed_since AS "changedSince", last_run_at AS "lastRunAt", last_result AS "lastResult", last_error AS "lastError"
        FROM directory_sync_state ORDER BY kind`);
    return { counts, edits, runs, copyOn: process.env.DIRECTORY_FROM_FIELD_GUIDE === "on" };
  });
}

export function mountDirectory(app: Express): void {
  // the signed-in person's own demographic answers and home address, from Field Guide (directory/own.ts)
  const own = (fn: (email: string, req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
    const u = currentUser(req);
    if (!u) { res.status(401).json({ message: "Sign in first." }); return; }
    try { res.json(await fn(u.claims.email, req)); } catch (e: any) {
      if (e instanceof OwnProfileError) { res.status(e.status).json({ message: e.message }); return; }
      console.error("own profile failed:", e?.message ?? e);
      res.status(502).json({ message: "Field Guide didn't answer. Please try again." });
    }
  };
  app.get("/api/directory/own-profile", own((email) => ownProfile(email)));
  app.patch("/api/directory/own-profile", express.json({ limit: "50kb" }), own((email, req) => saveOwnProfile(email, req.body)));
  // the signed-in person's own qualifications, kept in Field Guide (directory/qualifications.ts)
  app.get("/api/directory/own-qualifications", own((email) => listMyQualifications(email)));
  app.post("/api/directory/own-qualifications", express.json({ limit: "50kb" }), own((email, req) => addMyQualification(email, req.body)));
  app.patch("/api/directory/own-qualifications/:qid", express.json({ limit: "50kb" }), own((email, req) => updateMyQualification(email, String(req.params.qid), req.body)));
  app.post("/api/directory/own-qualifications/:qid/archive", own((email, req) => archiveMyQualification(email, String(req.params.qid))));

  app.get("/api/admin/directory-sync", async (req, res) => {
    try {
      if (!(await admin(req, res))) return;
      res.json({ ...(await status()), job });
    } catch (e: any) { res.status(500).json({ message: e?.message ?? "failed" }); }
  });

  app.post("/api/admin/directory-sync", express.json({ limit: "100kb" }), async (req, res) => {
    try {
      if (!(await admin(req, res))) return;
      try {
        res.status(202).json({ job: startDirectoryJob(req.body ?? {}) });
      } catch (e) {
        if (e instanceof DirectoryJobError) { res.status(e.status).json({ message: e.message, job }); return; }
        throw e;
      }
    } catch (e: any) { res.status(500).json({ message: e?.message ?? "failed" }); }
  });

  startDirectorySync();
}
