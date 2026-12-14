// Staff, under /api/staff. Thin: each calls ./service.ts. Everything needs sign-in and a place at the school.
//
//   GET    /api/staff/schools/:key                     staff (Field Guide's, with the school's details), payroll home
//   POST   /api/staff/schools/:key/members             add someone Field Guide doesn't list
//   GET    /api/staff/schools/:key/members/:id         one person (row id, or fg:<person id>), their shifts
//   PUT    /api/staff/schools/:key/members/:id         save their details
//   DELETE /api/staff/schools/:key/members/:id         remove someone added here
//   GET    /api/staff/schools/:key/schedule            classrooms, shifts, who is where
//   PUT    /api/staff/schools/:key/schedule            { classrooms[], shifts[], cells }
//   GET    /api/staff/schools/:key/candidates          the hiring board
//   POST   /api/staff/schools/:key/candidates          add an applicant
//   PATCH  /api/staff/schools/:key/candidates/:id      move or change one (Hired adds them to staff)
//   DELETE /api/staff/schools/:key/candidates/:id
//   GET    /api/staff/schools/:key/settings            payroll system
//   PUT    /api/staff/schools/:key/settings/payroll    { system, other, url }

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";

export const staffRouter = Router();

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.StaffError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("staff route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};

staffRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});
const who = (req: Request): svc.Person => { const u = currentUser(req)!; return { userId: u.dbUserId, email: u.claims.email }; };
const k = (req: Request) => req.params.key;

staffRouter.get("/schools/:key", handle((req) => svc.listStaff(who(req), k(req))));
staffRouter.post("/schools/:key/members", handle((req) => svc.addStaff(who(req), k(req), req.body ?? {}), 201));
staffRouter.get("/schools/:key/members/:id", handle((req) => svc.getStaff(who(req), k(req), req.params.id)));
staffRouter.put("/schools/:key/members/:id", handle((req) => svc.saveStaff(who(req), k(req), req.params.id, req.body ?? {})));
staffRouter.delete("/schools/:key/members/:id", handle((req) => svc.removeStaff(who(req), k(req), req.params.id)));
staffRouter.get("/schools/:key/schedule", handle((req) => svc.getSchedule(who(req), k(req))));
staffRouter.put("/schools/:key/schedule", handle((req) => svc.saveSchedule(who(req), k(req), req.body ?? {})));
staffRouter.get("/schools/:key/candidates", handle((req) => svc.listCandidates(who(req), k(req))));
staffRouter.post("/schools/:key/candidates", handle((req) => svc.addCandidate(who(req), k(req), req.body ?? {}), 201));
staffRouter.patch("/schools/:key/candidates/:id", handle((req) => svc.saveCandidate(who(req), k(req), req.params.id, req.body ?? {})));
staffRouter.delete("/schools/:key/candidates/:id", handle((req) => svc.removeCandidate(who(req), k(req), req.params.id)));
staffRouter.get("/schools/:key/settings", handle((req) => svc.getSettings(who(req), k(req))));
staffRouter.put("/schools/:key/settings/payroll", handle((req) => svc.savePayroll(who(req), k(req), req.body ?? {})));
