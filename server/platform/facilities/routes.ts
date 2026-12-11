// REST routes for the web app, under /api/facilities. Thin: each one calls the same service function
// Claude's tools call, as the signed-in person.

import { Router, type Request, type Response } from "express";
import { CONTENT } from "@shared/facilities/content";
import { ChangeError } from "@shared/facilities/changes";
import { currentUser } from "../auth";
import * as svc from "./service";

export const facilitiesRouter = Router();

facilitiesRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const uid = (req: Request) => currentUser(req)!.dbUserId;
const handle = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { res.json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.FacilitiesError) { res.status(e.status).json({ message: e.message, ...e.extra }); return; }
    if (e instanceof ChangeError) { res.status(400).json({ message: e.message }); return; }
    console.error("facilities route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const versionOf = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

facilitiesRouter.get("/content", (_req, res) => { res.setHeader("cache-control", "public, max-age=300"); res.json(CONTENT); });
facilitiesRouter.get("/me", handle(async (req) => { const u = currentUser(req)!; return { email: u.claims.email, firstName: u.claims.first_name ?? null, isStaff: u.isStaff }; }));

facilitiesRouter.get("/projects", handle((req) => svc.listProjects(uid(req), { includeArchived: req.query.archived === "1" })));
facilitiesRouter.post("/projects", handle((req) => svc.createProject(uid(req), { name: String(req.body?.name ?? ""), sample: !!req.body?.sample, schoolName: req.body?.schoolName ? String(req.body.schoolName) : undefined }, "web")));
facilitiesRouter.get("/projects/:id", handle((req) => svc.getProject(uid(req), req.params.id)));
facilitiesRouter.patch("/projects/:id", handle((req) => svc.updateProject(uid(req), req.params.id, req.body?.changes, versionOf(req.body?.expectedVersion), "web")));
facilitiesRouter.post("/projects/:id/remove-row", handle((req) => svc.removeProjectRow(uid(req), req.params.id, String(req.body?.list ?? ""), Number(req.body?.index), versionOf(req.body?.expectedVersion), "web")));
facilitiesRouter.post("/projects/:id/rename", handle((req) => svc.renameProject(uid(req), req.params.id, String(req.body?.name ?? ""), "web")));
facilitiesRouter.post("/projects/:id/archive", handle((req) => svc.setArchived(uid(req), req.params.id, req.body?.archived !== false, "web")));
facilitiesRouter.post("/projects/:id/wildflower-sharing", handle((req) => svc.setWildflowerSharing(uid(req), req.params.id, !!req.body?.share, "web")));
facilitiesRouter.get("/projects/:id/history", handle((req) => svc.history(uid(req), req.params.id, Math.min(Number(req.query.limit) || 50, 500))));
facilitiesRouter.post("/projects/:id/members", handle((req) => svc.addMember(uid(req), req.params.id, String(req.body?.email ?? ""), req.body?.role ?? "editor", "web")));
facilitiesRouter.delete("/projects/:id/members/:email", handle((req) => svc.removeMember(uid(req), req.params.id, req.params.email, "web")));
