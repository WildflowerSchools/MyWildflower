// Startup Journey worksheets, under /api/worksheets. Thin: each calls ./service.ts as the signed-in person.
//
//   GET    /api/worksheets/definitions          every worksheet's sections and questions
//   GET    /api/worksheets?school=KEY           a school's worksheets, and the ones it can start
//   POST   /api/worksheets                      { schoolKey, schoolName?, kind } start one (a one-per-school one comes back as it is)
//   GET    /api/worksheets/:id                  one worksheet, with its questions
//   PUT    /api/worksheets/:id                  { answers, title?, status? }  (answers left out are cleared)
//   POST   /api/worksheets/:id/send             { note? } send it to Wildflower as a Support@ request
//   POST   /api/worksheets/:id/confirm-name     { name?, on? } support team: Wildflower confirms the school's name
//   DELETE /api/worksheets/:id

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";

export const worksheetsRouter = Router();

worksheetsRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (typeof e?.status === "number") { res.status(e.status).json({ message: e.message }); return; }
    console.error("worksheets route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const who = (req: Request): svc.Person => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null };
};

worksheetsRouter.get("/definitions", handle(async () => svc.definitions()));
worksheetsRouter.get("/", handle((req) => svc.list(who(req).userId, String(req.query.school ?? ""))));
worksheetsRouter.post("/", handle((req) => svc.start(who(req), req.body ?? {}), 201));
worksheetsRouter.get("/:id", handle((req) => svc.get(who(req).userId, req.params.id)));
worksheetsRouter.put("/:id", handle((req) => svc.save(who(req).userId, req.params.id, req.body ?? {})));
worksheetsRouter.post("/:id/send", handle((req) => svc.send(who(req), req.params.id, req.body ?? {})));
worksheetsRouter.post("/:id/confirm-name", handle((req) => svc.confirmName(who(req), req.params.id, req.body ?? {})));
worksheetsRouter.delete("/:id", handle((req) => svc.remove(who(req).userId, req.params.id)));
