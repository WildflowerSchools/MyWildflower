// REST routes for app feedback, under /api/feedback. Thin: each calls ./service.ts as the signed-in person.
//
//   POST  /api/feedback        send a note (anyone signed in)
//   GET   /api/feedback        the queue: administrators and program staff see every note, others their own
//                              (?status=open,in_progress|all &category= &source= &search= &page= &limit=)
//   GET   /api/feedback/:id    one note in full, with its screenshot
//   PATCH /api/feedback/:id    { status?, adminNotes?, roadmapItemId? } (administrators only)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";

export const feedbackRouter = Router();

feedbackRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.FeedbackError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("feedback route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const uid = (req: Request) => currentUser(req)!.dbUserId;
const q = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.map(String) : undefined);

feedbackRouter.post("/", handle((req) => {
  const u = currentUser(req)!;
  const name = [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null;
  const b = req.body ?? {};
  return svc.createFeedback({ userId: u.dbUserId, email: u.claims.email, name }, {
    source: b.source, category: b.category, message: b.message,
    pageUrl: b.pageUrl, pagePath: b.pagePath, pageTitle: b.pageTitle, screenshot: b.screenshot, context: b.context, requestId: b.requestId,
  });
}, 201));

feedbackRouter.get("/", handle((req) => svc.listFeedback(uid(req), {
  status: q(req.query.status), category: q(req.query.category), source: q(req.query.source),
  search: typeof req.query.search === "string" ? req.query.search : undefined,
  page: Number(req.query.page) || 1, limit: Number(req.query.limit) || 25,
})));

feedbackRouter.get("/:id", handle((req) => svc.getFeedback(uid(req), req.params.id, req.query.screenshot !== "omit")));
feedbackRouter.patch("/:id", handle((req) => svc.updateFeedback(uid(req), req.params.id, { status: req.body?.status, adminNotes: req.body?.adminNotes, roadmapItemId: req.body?.roadmapItemId })));
