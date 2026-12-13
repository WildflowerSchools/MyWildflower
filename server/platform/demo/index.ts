// Demo data in the staging copy (Admin > Demo data): POST /api/staging/demo-data { remove?: boolean } makes, or takes
// away, two made-up schools with the signed-in administrator as their teacher leader. Not mounted outside staging.

import express, { type Express } from "express";
import { currentUser } from "../auth";
import { asUser } from "../db";
import { isStaging } from "../../staging";
import { DemoError, makeDemo } from "./service";

export function mountDemo(app: Express): void {
  if (!isStaging()) return;
  app.post("/api/staging/demo-data", express.json({ limit: "10kb" }), async (req, res) => {
    const u = currentUser(req);
    if (!u) { res.status(401).json({ message: "Sign in first." }); return; }
    const [me] = await asUser(u.dbUserId, (q) => q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin"));
    if (!me?.admin) { res.status(403).json({ message: "Only MyWildflower administrators make demo data." }); return; }
    try {
      res.json(await makeDemo(u.claims.email, { remove: req.body?.remove === true }));
    } catch (e: any) {
      if (e instanceof DemoError) { res.status(400).json({ message: e.message }); return; }
      console.error("demo data failed:", e?.message ?? e);
      res.status(500).json({ message: "Demo data couldn't be made. The server log has the reason." });
    }
  });
}
