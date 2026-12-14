// Enrollment, under /api/enrollment. Thin: each calls ./service.ts.
//
//   GET    /api/enrollment/schools/:key                 the school's settings and families by stage   (people at the school)
//   PUT    /api/enrollment/schools/:key/settings        { schoolName, accepting, programs[], sessions[], intro, notifyEmail, askEquity, charter }
//   PUT    /api/enrollment/schools/:key/weights         { inquiry, visit, applied, accepted, waitlist } percents toward next year's class
//   GET    /api/enrollment/schools/:key/tuition?year=   what each child pays that school year
//   PUT    /api/enrollment/children/:id/tuition         { schoolYear, rate, level: full|moderate|reduced|custom, annual, note }
//   PUT    /api/enrollment/schools/:key/billing         { schoolYear, installments, firstDue, dueDay, deposit, lateFee, lateAfterDays, siblingPct, autopay }
//   PUT    /api/enrollment/schools/:key/form-docs       { form_key: { used, docId } } the documents behind the enrollment forms
//   POST   /api/enrollment/schools/:key/children        add an inquiry (or a family at any stage)
//   GET    /api/enrollment/children/:id                 one family: details, forms, timeline
//   PATCH  /api/enrollment/children/:id                 change stage or details
//   PUT    /api/enrollment/children/:id/forms/:form     { status: not_sent | sent | received | not_needed }
//   POST   /api/enrollment/children/:id/notes           { note }
//   GET    /api/enrollment/public/:slug                 the public application page's school (no sign-in)
//   POST   /api/enrollment/public/:slug/apply           a family's application (no sign-in)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";
import * as tuition from "./tuition";
import * as snapshots from "./snapshots";

export const enrollmentRouter = Router();

const siteBase = () => process.env.APP_BASE_URL?.replace(/\/+$/, "")
  || ((process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim()
    ? `https://${(process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim()}` : "http://localhost:5000");

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.EnrollmentError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("enrollment route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};

// Public application: a small per-address limit on top of the per-school cap in the service.
const hits = new Map<string, number[]>();
const limited = (req: Request) => {
  const ip = req.ip ?? "?", now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 10;
};
enrollmentRouter.get("/public/:slug", handle((req) => svc.publicSchool(req.params.slug)));
enrollmentRouter.post("/public/:slug/apply", async (req, res, next) => {
  if (limited(req)) { res.status(429).json({ message: "Too many applications from here. Please try again in an hour." }); return; }
  next();
}, handle((req) => svc.apply(req.params.slug, req.body ?? {}, siteBase()), 201));

enrollmentRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});
const who = (req: Request): svc.Person => { const u = currentUser(req)!; return { userId: u.dbUserId, email: u.claims.email }; };

enrollmentRouter.get("/schools/:key", handle((req) => svc.getBoard(who(req), req.params.key)));
enrollmentRouter.put("/schools/:key/settings", handle((req) => svc.saveSettings(who(req), req.params.key, req.body ?? {})));
enrollmentRouter.put("/schools/:key/snapshot", handle((req) => snapshots.saveSnapshot(who(req), req.params.key, req.body ?? {})));
enrollmentRouter.put("/schools/:key/weights", handle((req) => svc.saveWeights(who(req), req.params.key, req.body ?? {})));
enrollmentRouter.get("/schools/:key/tuition", handle((req) => tuition.listTuition(who(req), req.params.key, req.query.year)));
enrollmentRouter.put("/schools/:key/billing", handle((req) => tuition.saveBilling(who(req), req.params.key, req.body ?? {})));
enrollmentRouter.put("/schools/:key/form-docs", handle((req) => tuition.saveFormDocs(who(req), req.params.key, req.body ?? {})));
enrollmentRouter.put("/children/:id/tuition", handle((req) => tuition.saveTuition(who(req), req.params.id, req.body ?? {})));
enrollmentRouter.post("/schools/:key/children", handle((req) => svc.addChild(who(req), req.params.key, req.body ?? {}), 201));
enrollmentRouter.get("/children/:id", handle((req) => svc.getChild(who(req), req.params.id)));
enrollmentRouter.patch("/children/:id", handle((req) => svc.updateChild(who(req), req.params.id, req.body ?? {})));
enrollmentRouter.put("/children/:id/forms/:form", handle((req) => svc.setForm(who(req), req.params.id, req.params.form, String(req.body?.status ?? ""))));
enrollmentRouter.post("/children/:id/notes", handle((req) => svc.addNote(who(req), req.params.id, req.body ?? {}), 201));
