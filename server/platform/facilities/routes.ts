// REST routes for the web app, under /api/facilities. Thin: each one calls the same service function
// Claude's tools call, as the signed-in person.

import * as sharedSearch from "./sharedSearch";
import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { CONTENT } from "@shared/facilities/content";
import { ChangeError } from "@shared/facilities/changes";
import { currentUser } from "../auth";
import * as svc from "./service";
import * as workingPlan from "./workingPlan";
import * as deal from "./deal";
import * as support from "./support";
import * as terms from "./terms";
import * as helpers from "./helpers";

export const facilitiesRouter = Router();

// ---------- one-time upload links Claude hands out (deal.createUploadLink) ----------
// The link is the permission (one file, half an hour, made for one signed-in person), so these come before the sign-in
// check; the upload itself runs as that person, under the project's own rules.
const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)}</title></head>
<body style="font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 20px;color:#1f2d2a"><h1 style="font-size:1.4rem">${escHtml(title)}</h1>${body}</body></html>`;
const linkUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
facilitiesRouter.use("/upload", (_req, res, next) => { res.setHeader("cache-control", "no-store"); res.setHeader("referrer-policy", "no-referrer"); next(); });
facilitiesRouter.get("/upload/:token", async (req, res) => {
  try {
    const t = await deal.uploadTicket(String(req.params.token));
    if (!t) { res.status(410).type("html").send(page("This link has been used or has expired", "<p>Each link takes one file and lasts half an hour. Ask Claude for a new one.</p>")); return; }
    res.type("html").send(page("Send a document to your facilities project", `<p>Project: <strong>${escHtml(t.projectName)}</strong><br>Document: <strong>${escHtml(t.kindName)}</strong></p>
<form method="post" enctype="multipart/form-data" style="display:flex;flex-direction:column;gap:16px;margin-top:18px">
<label for="file" style="font-weight:700">Choose the file (PDF, Word or text, up to 20 MB)</label>
<input id="file" type="file" name="file" required>
<button type="submit" style="align-self:flex-start;background:#137070;color:#fffdf8;border:0;font:inherit;font-weight:700;padding:10px 18px;border-radius:8px;cursor:pointer">Send</button>
</form><p style="color:#566c66;font-size:.9rem">It is added to the project as if you uploaded it there, and its review starts.</p>`));
  } catch (e: any) { console.error("facilities upload page failed:", e?.message ?? e); res.status(500).type("html").send(page("MyWildflower", "<p>Something went wrong. Ask Claude for a new link.</p>")); }
});
facilitiesRouter.post("/upload/:token", (req, res, next) => linkUpload.single("file")(req, res, (err: any) => {
  if (err) { res.status(400).type("html").send(page("That didn't work", `<p>${err.code === "LIMIT_FILE_SIZE" ? "That file is larger than 20 MB." : "The upload didn't work. Please try again."}</p>`)); return; }
  next();
}), async (req, res) => {
  const f = (req as any).file as { buffer: Buffer; originalname: string } | undefined;
  if (!f) { res.status(400).type("html").send(page("No file was chosen", `<p><a href="">Go back and choose a file.</a></p>`)); return; }
  try {
    const d = await deal.uploadWithLink(String(req.params.token), f);
    res.type("html").send(page("Sent", `<p><strong>${escHtml(d.filename)}</strong> is on your facilities project, and its review has started. You can go back to Claude.</p>`));
  } catch (e: any) {
    if (e instanceof svc.FacilitiesError) { res.status(e.status).type("html").send(page("That file could not be added", `<p>${escHtml(e.message)}</p>`)); return; }
    console.error("facilities upload failed:", e?.message ?? e);
    res.status(500).type("html").send(page("MyWildflower", "<p>Something went wrong. Ask Claude for a new link.</p>"));
  }
});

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
const siteOf = (req: Request) => {
  const site = req.query.property;
  if (site === undefined || (typeof site === "string" && /^space-\d+-\d+$/.test(site))) return site;
  throw new svc.FacilitiesError("Choose a property in this project.");
};
const versionOf = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

facilitiesRouter.get("/content", (_req, res) => { res.setHeader("cache-control", "public, max-age=300"); res.json(CONTENT); });
facilitiesRouter.get("/me", handle(async (req) => { const u = currentUser(req)!; return { email: u.claims.email, firstName: u.claims.first_name ?? null, isStaff: u.isStaff }; }));

facilitiesRouter.get("/workspace/shared-search", handle(req => sharedSearch.getSchoolSearch(uid(req), String(req.query.schoolKey ?? ""))));
facilitiesRouter.get("/projects/:id/shared-search", handle(req => sharedSearch.getSharedSearch(uid(req), req.params.id)));
facilitiesRouter.post("/projects/:id/shared-search/preview", handle(req => sharedSearch.previewSearch(uid(req), req.params.id, req.body)));
facilitiesRouter.post("/projects/:id/shared-search/confirm", handle(req => sharedSearch.confirmSearch(uid(req), req.params.id, req.body, "web")));
facilitiesRouter.get("/workspace", handle(req => svc.schoolWorkspace(uid(req), String(req.query.schoolKey ?? ""))));
facilitiesRouter.post("/workspace/start", handle(req => svc.startSchoolSearch(uid(req), req.body?.schoolKey)));
facilitiesRouter.get("/schools", handle((req) => svc.listSchools(uid(req))));
facilitiesRouter.post("/projects/:id/working-plan/preview", handle((req) => workingPlan.previewFacilityDraft(uid(req), req.params.id, req.body ?? {})));
facilitiesRouter.post("/projects/:id/working-plan/apply", handle((req) => workingPlan.applyFacilityDraft(uid(req), req.params.id, req.body ?? {}, "web")));
facilitiesRouter.post("/working-plan/restore-preview", handle((req) => workingPlan.previewRemoval(uid(req), req.body?.schoolKey)));
facilitiesRouter.post("/working-plan/restore", handle((req) => workingPlan.removeFacilityDraft(uid(req), req.body?.schoolKey, req.body ?? {}, "web")));
facilitiesRouter.post("/projects/:id/school", handle((req) => svc.linkSchool(uid(req), req.params.id, req.body?.schoolKey, versionOf(req.body?.expectedVersion), "web")));
facilitiesRouter.get("/projects", handle((req) => svc.listProjects(uid(req), { includeArchived: req.query.archived === "1" })));
facilitiesRouter.post("/projects", handle((req) => svc.createProject(uid(req), { name: String(req.body?.name ?? ""), sample: !!req.body?.sample, schoolKey: req.body?.schoolKey, schoolName: req.body?.schoolName ? String(req.body.schoolName) : undefined }, "web")));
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
  const [features, lois] = await Promise.all([deal.features(uid(req)), deal.listLois(uid(req), req.params.id, siteOf(req))]);
  return { features, lois, supportEmail: deal.supportEmail(), isStaff: currentUser(req)!.isStaff };
}));
facilitiesRouter.post("/projects/:id/lois", handle((req) => deal.saveLoi(uid(req), req.params.id, { body: req.body?.body, note: req.body?.note }, "web", siteOf(req))));
facilitiesRouter.post("/projects/:id/lois/status", handle((req) => deal.setLoiStatus(uid(req), req.params.id, String(req.body?.status ?? ""), "web", siteOf(req))));
facilitiesRouter.post("/projects/:id/lois/share", handle((req) => deal.shareLoiWithSupport(uid(req), req.params.id, "web", siteOf(req))));
facilitiesRouter.post("/projects/:id/lois/google-doc", handle((req) => deal.loiGoogleDoc(uid(req), req.params.id, "web", siteOf(req))));

facilitiesRouter.get("/projects/:id/documents", handle((req) => deal.listDocuments(uid(req), req.params.id, siteOf(req))));
facilitiesRouter.post("/projects/:id/documents", oneFile, handle(async (req) => {
  const f = (req as any).file as { buffer: Buffer; originalname: string } | undefined;
  if (!f) throw new svc.FacilitiesError("Choose a file first.");
  // Browsers send the name as latin1 bytes; read it back as UTF-8 so accents survive.
  const name = Buffer.from(f.originalname, "latin1").toString("utf8");
  const d = await deal.addDocument(uid(req), req.params.id, String(req.body?.kind ?? ""), name, await deal.textOf(f.buffer, name), "web", siteOf(req));
  return deal.startReview(uid(req), req.params.id, d.id, "web", siteOf(req));
}));
facilitiesRouter.post("/projects/:id/documents/:doc/review", handle((req) => deal.startReview(uid(req), req.params.id, req.params.doc, "web", siteOf(req))));
facilitiesRouter.delete("/projects/:id/documents/:doc", handle((req) => deal.removeDocument(uid(req), req.params.id, req.params.doc, "web", siteOf(req))));
facilitiesRouter.post("/projects/:id/documents/:doc/share", handle((req) => deal.shareDocumentWithSupport(uid(req), req.params.id, req.params.doc, "web", siteOf(req))));

// ---------- AI helpers: licensing answers from the city guide, contractor quotes, zoning first read, local funding ----------
facilitiesRouter.post("/projects/:id/licensing-from-guide", handle((req) => helpers.licensingFromGuide(uid(req), req.params.id, { expectedVersion: versionOf(req.body?.expectedVersion), city: req.body?.city, state: req.body?.state }, "web")));
facilitiesRouter.post("/projects/:id/quote-split", oneFile, handle(async (req) => {
  const f = (req as any).file as { buffer: Buffer; originalname: string } | undefined;
  if (!f) throw new svc.FacilitiesError("Choose a file first.");
  return helpers.splitQuote(uid(req), req.params.id, Number(req.body?.space), f, "web", siteOf(req));
}));
facilitiesRouter.get("/projects/:id/helpers", handle((req) => helpers.listHelpers(uid(req), req.params.id)));
facilitiesRouter.post("/projects/:id/helpers", handle((req) => helpers.startHelper(uid(req), req.params.id, { expectedVersion: versionOf(req.body?.expectedVersion), kind: req.body?.kind, space: req.body?.space }, "web")));
facilitiesRouter.post("/projects/:id/documents/:doc/share-loi", handle((req) => deal.shareUploadedLoi(uid(req), req.params.id, req.params.doc, "web", siteOf(req))));
facilitiesRouter.post("/projects/:id/listing", handle((req) => deal.readListingFor(uid(req), req.params.id, { url: req.body?.url, text: req.body?.text })));

facilitiesRouter.get("/projects/:id/questions", handle((req) => deal.listQuestions(uid(req), req.params.id, typeof req.query.step === "string" ? req.query.step : undefined, siteOf(req))));
facilitiesRouter.post("/projects/:id/questions", handle((req) => deal.ask(uid(req), req.params.id, String(req.body?.step ?? ""), String(req.body?.question ?? ""), "web", siteOf(req))));
facilitiesRouter.post("/projects/:id/questions/:q/flag", handle((req) => deal.flagAnswer(uid(req), req.params.id, req.params.q, req.body?.flagged !== false, String(req.body?.note ?? ""), siteOf(req))));

facilitiesRouter.get("/guidance", handle((req) => deal.getGuidance(uid(req))));
facilitiesRouter.put("/guidance", handle((req) => deal.saveGuidance(uid(req), { playbook: req.body?.playbook, disclaimer: req.body?.disclaimer, sourceDoc: req.body?.sourceDoc })));
facilitiesRouter.post("/guidance/pull", handle((req) => deal.pullPlaybook(uid(req), String(req.body?.link ?? ""))));
facilitiesRouter.get("/guidance/questions", handle((req) => deal.staffQuestions(uid(req))));

// ---------- second round: licensing guides by city, what other schools got, and facilities support's views ----------
facilitiesRouter.get("/city-guides/find", handle((req) => support.getCityGuide(uid(req), { city: req.query.city, state: req.query.state, place: req.query.place, id: req.query.id })));
facilitiesRouter.post("/city-guides", handle((req) => support.buildCityGuide(uid(req), { city: req.body?.city, state: req.body?.state, place: req.body?.place, rebuild: req.body?.rebuild === true })));
facilitiesRouter.get("/city-guides", handle((req) => support.listCityGuides(uid(req))));
facilitiesRouter.post("/city-guides/:gid/review", handle((req) => support.reviewCityGuide(uid(req), req.params.gid, { reviewed: req.body?.reviewed, note: req.body?.note })));

facilitiesRouter.get("/other-schools", handle((req) => terms.otherSchools(typeof req.query.state === "string" ? req.query.state.toUpperCase() : undefined)));
facilitiesRouter.get("/projects/:id/terms", handle((req) => terms.termsStatus(uid(req), req.params.id, siteOf(req))));
facilitiesRouter.post("/projects/:id/terms", handle((req) => terms.shareTerms(uid(req), req.params.id, "web", siteOf(req), req.body?.previewKey)));
facilitiesRouter.delete("/projects/:id/terms", handle((req) => terms.withdrawTerms(uid(req), req.params.id, "web", siteOf(req), req.body?.previewKey)));

facilitiesRouter.get("/guidance/flagged", handle((req) => support.flaggedAnswers(uid(req))));
facilitiesRouter.post("/guidance/flagged/:q", handle((req) => support.handleFlag(uid(req), req.params.q, { handled: req.body?.handled, note: req.body?.note })));
facilitiesRouter.get("/guidance/stuck", handle((req) => support.stuckReport(uid(req), Number(req.query.days) || 90)));
facilitiesRouter.get("/guidance/lessons", handle((req) => support.listLessons(uid(req))));
facilitiesRouter.post("/guidance/lessons/:lid", handle((req) => support.decideLesson(uid(req), req.params.lid, { status: req.body?.status, lesson: req.body?.lesson })));
