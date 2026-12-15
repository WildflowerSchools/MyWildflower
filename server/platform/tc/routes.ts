// Transparent Classroom, under /api/tc. Thin: each calls ./service.ts.
//
//   GET    /api/tc/schools/:key               is the school linked, when it last synced   (people at the school)
//   PUT    /api/tc/schools/:key/uses          { usesTc } does the school use TC (no also unlinks)
//   POST   /api/tc/schools/:key/token         { token | email + password, tcSchoolId? } link with the school's own TC access
//   POST   /api/tc/schools/:key/sync          copy current and incoming children and recent applications from TC
//   DELETE /api/tc/schools/:key               unlink (people at the school, or administrators)
//   GET    /api/tc/children/:id/academics     one child's observations, lessons and conference reports, read from TC
//   GET    /api/tc/admin                      administrators: schools and their links, the network's TC schools
//   PUT    /api/tc/admin/schools/:key         administrators: { tcSchoolId } link through Wildflower's TC account

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import { EnrollmentError, type Person } from "../enrollment/service";
import * as svc from "./service";

export const tcRouter = Router();

const handle = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.TcError || e instanceof EnrollmentError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("tc route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};

tcRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});
const who = (req: Request): Person => { const u = currentUser(req)!; return { userId: u.dbUserId, email: u.claims.email }; };

tcRouter.get("/schools/:key", handle((req) => svc.status(who(req), req.params.key)));
tcRouter.put("/schools/:key/uses", handle((req) => svc.setUses(who(req), req.params.key, req.body ?? {})));
tcRouter.post("/schools/:key/token", handle((req) => svc.connectOwn(who(req), req.params.key, req.body ?? {})));
tcRouter.post("/schools/:key/sync", handle((req) => svc.sync(who(req), req.params.key)));
tcRouter.delete("/schools/:key", handle((req) => svc.disconnect(who(req), req.params.key)));
tcRouter.get("/children/:id/academics", handle((req) => svc.academics(who(req), req.params.id)));
tcRouter.get("/admin", handle((req) => svc.adminOverview(who(req))));
tcRouter.put("/admin/schools/:key", handle((req) => svc.adminLink(who(req), req.params.key, req.body ?? {})));
