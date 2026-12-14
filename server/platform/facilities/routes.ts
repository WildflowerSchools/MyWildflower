// REST routes for the web app, under /api/facilities. Thin: each one calls the same service function
// Claude's tools call, as the signed-in person.

import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { CONTENT } from "@shared/facilities/content";
import { ChangeError } from "@shared/facilities/changes";
import { currentUser } from "../auth";
import * as svc from "./service";
import * as deal from "./deal";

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

// ---------- the deal itself: letters of intent, uploaded documents, questions, guidance ----------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const oneFile = (req: Request, res: Response, next: NextFunction) => upload.single("file")(req, res, (err: any) => {
  if (err) { res.status(400).json({ message: err.code === "LIMIT_FILE_SIZE" ? "That file is larger than 20 MB." : "The upload didn't work. Please try again." }); return; }
  next();
});

facilitiesRouter.get("/projects/:id/deal", handle(async (req) => {
  const [features, lois] = await Promise.all([deal.features(uid(req)), deal.listLois(uid(req), req.params.id)]);
  return { features, lois, isStaff: currentUser(req)!.isStaff };
}));
facilitiesRouter.post("/projects/:id/lois", handle((req) => deal.saveLoi(uid(req), req.params.id, { body: req.body?.body, note: req.body?.note }, "web")));
facilitiesRouter.post("/projects/:id/lois/status", handle((req) => deal.setLoiStatus(uid(req), req.params.id, String(req.body?.status ?? ""), "web")));
facilitiesRouter.post("/projects/:id/lois/share", handle((req) => deal.shareLoiWithSupport(uid(req), req.params.id, "web")));
facilitiesRouter.post("/projects/:id/lois/google-doc", handle((req) => deal.loiGoogleDoc(uid(req), req.params.id, "web")));

facilitiesRouter.get("/projects/:id/documents", handle((req) => deal.listDocuments(uid(req), req.params.id)));
facilitiesRouter.post("/projects/:id/documents", oneFile, handle(async (req) => {
  const f = (req as any).file as { buffer: Buffer; originalname: string } | undefined;
  if (!f) throw new svc.FacilitiesError("Choose a file first.");
  // Browsers send the name as latin1 bytes; read it back as UTF-8 so accents survive.
  const name = Buffer.from(f.originalname, "latin1").toString("utf8");
  const d = await deal.addDocument(uid(req), req.params.id, String(req.body?.kind ?? ""), name, await deal.textOf(f.buffer, name), "web");
  return deal.startReview(uid(req), req.params.id, d.id, "web");
}));
facilitiesRouter.post("/projects/:id/documents/:doc/review", handle((req) => deal.startReview(uid(req), req.params.id, req.params.doc, "web")));
facilitiesRouter.delete("/projects/:id/documents/:doc", handle((req) => deal.removeDocument(uid(req), req.params.id, req.params.doc, "web")));

facilitiesRouter.get("/projects/:id/questions", handle((req) => deal.listQuestions(uid(req), req.params.id, typeof req.query.step === "string" ? req.query.step : undefined)));
facilitiesRouter.post("/projects/:id/questions", handle((req) => deal.ask(uid(req), req.params.id, String(req.body?.step ?? ""), String(req.body?.question ?? ""), "web")));
facilitiesRouter.post("/projects/:id/questions/:q/flag", handle((req) => deal.flagAnswer(uid(req), req.params.id, req.params.q, req.body?.flagged !== false, String(req.body?.note ?? ""))));

facilitiesRouter.get("/guidance", handle((req) => deal.getGuidance(uid(req))));
facilitiesRouter.put("/guidance", handle((req) => deal.saveGuidance(uid(req), { playbook: req.body?.playbook, disclaimer: req.body?.disclaimer, sourceDoc: req.body?.sourceDoc })));
facilitiesRouter.post("/guidance/pull", handle((req) => deal.pullPlaybook(uid(req), String(req.body?.link ?? ""))));
facilitiesRouter.get("/guidance/questions", handle((req) => deal.staffQuestions(uid(req))));
