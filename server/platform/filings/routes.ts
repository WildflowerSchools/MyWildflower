// Filing hand-offs, under /api/filings. Thin: each calls ./service.ts as the signed-in person.
//
//   GET  /api/filings/schools/:key                    every hand-off for the school, grouped, with where each stands
//   PUT  /api/filings/schools/:key/state              { state }  (when Field Guide doesn't say which state)
//   GET  /api/filings/schools/:key/:handoff           one hand-off: questions with what's known, links, the record
//   PUT  /api/filings/schools/:key/:handoff/answers   { answers: { questionId: text } }
//   PUT  /api/filings/schools/:key/:handoff/record    { status, route?, state?, agency?, filedOn?, number?, approvedOn?, expiresOn?, link?, note? }
//   GET  /api/filings/schools/:key/waits/:area        what enrollment, fundraising, hiring or finance waits on (or null)
//   GET  /api/filings/links                           every state's government pages (canEdit for the support team)
//   POST /api/filings/links                           add or change one { id?, state, handoff, label, url, note?, position?, checkedOn? }
//   DELETE /api/filings/links/:id

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";

export const filingsRouter = Router();

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.FilingError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("filings route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};

filingsRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});
const who = (req: Request): svc.Person => { const u = currentUser(req)!; return { userId: u.dbUserId, email: u.claims.email }; };

filingsRouter.get("/links", handle((req) => svc.listLinks(who(req))));
filingsRouter.post("/links", handle((req) => svc.saveLink(who(req), req.body ?? {})));
filingsRouter.delete("/links/:id", handle((req) => svc.deleteLink(who(req), req.params.id)));
filingsRouter.get("/schools/:key", handle((req) => svc.listFilings(who(req), req.params.key)));
filingsRouter.put("/schools/:key/state", handle((req) => svc.setState(who(req), req.params.key, req.body ?? {})));
filingsRouter.get("/schools/:key/waits/:area", handle((req) => svc.waitingOn(who(req), req.params.key, req.params.area)));
filingsRouter.get("/schools/:key/:handoff", handle((req) => svc.getFiling(who(req), req.params.key, req.params.handoff)));
filingsRouter.put("/schools/:key/:handoff/answers", handle((req) => svc.saveAnswers(who(req), req.params.key, req.params.handoff, req.body ?? {})));
filingsRouter.put("/schools/:key/:handoff/record", handle((req) => svc.recordFiling(who(req), req.params.key, req.params.handoff, req.body ?? {})));
