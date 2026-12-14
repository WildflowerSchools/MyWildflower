// Demo data in the staging copy (Admin > Demo data): POST /api/staging/demo-data { remove?: boolean } starts making, or
// taking away, two made-up schools with the signed-in administrator as their teacher leader; GET reports how it went.
// It runs in the background because a run takes over a minute, longer than the host's proxy waits for one request.
// Not mounted outside staging.

import express, { type Express, type Request, type Response } from "express";
import { currentUser } from "../auth";
import { asUser } from "../db";
import { isStaging } from "../../staging";
import { DemoError, makeDemo, type DemoResult } from "./service";

type Job =
  | { state: "working"; remove: boolean; startedAt: string }
  | { state: "done"; remove: boolean; startedAt: string; result: DemoResult }
  | { state: "failed"; remove: boolean; startedAt: string; message: string };

const jobs = new Map<string, Job>(); // by MW user id; one process, staging only

async function admin(req: Request, res: Response) {
  const u = currentUser(req);
  if (!u) { res.status(401).json({ message: "Sign in first." }); return null; }
  const [me] = await asUser(u.dbUserId, (q) => q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin"));
  if (!me?.admin) { res.status(403).json({ message: "Only MyWildflower administrators make demo data." }); return null; }
  return u;
}

export function mountDemo(app: Express): void {
  if (!isStaging()) return;

  app.get("/api/staging/demo-data", async (req, res) => {
    const u = await admin(req, res);
    if (!u) return;
    res.json(jobs.get(String(u.dbUserId)) ?? { state: "none" });
  });

  app.post("/api/staging/demo-data", express.json({ limit: "10kb" }), async (req, res) => {
    const u = await admin(req, res);
    if (!u) return;
    const key = String(u.dbUserId);
    const now = jobs.get(key);
    if (now?.state === "working") { res.status(202).json(now); return; }
    const remove = req.body?.remove === true;
    const startedAt = new Date().toISOString();
    const job: Job = { state: "working", remove, startedAt };
    jobs.set(key, job);
    res.status(202).json(job);
    makeDemo(u.claims.email, { remove }).then(
      (result) => jobs.set(key, { state: "done", remove, startedAt, result }),
      (e: any) => {
        if (!(e instanceof DemoError)) console.error("demo data failed:", e?.message ?? e);
        jobs.set(key, {
          state: "failed", remove, startedAt,
          message: e instanceof DemoError ? e.message : "Demo data couldn't be made. The server log has the reason.",
        });
      },
    );
  });
}
