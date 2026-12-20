// REST routes for Support@, under /api/support. Thin: each calls ./service.ts as the signed-in person.
//
//   GET   /api/support/me                what you can do: your schools, whether you're on the support team, the topics
//   POST  /api/support/requests          ask for help { schoolKey, schoolName?, topic, title, body, pagePath? }
//   GET   /api/support/requests          requests you can see (?status=new,in_progress|all &topic= &school= &assigned=email|none &search= &page= &limit=)
//   GET   /api/support/requests/:id      one request with its conversation
//   POST  /api/support/requests/:id/messages   { body, internal? }  (internal notes: the team only)
//   PATCH /api/support/requests/:id      { status?, assignedEmail? }  (a school can mark done or reopen)
//   GET   /api/support/owners            who owns each topic (the team)
//   PUT   /api/support/owners/:topic     { email|null, name? }  (MyWildflower administrators)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import { schoolAccess } from "./consent";
import * as svc from "./service";

export const supportRouter = Router();

supportRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.SupportError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("support route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const who = (req: Request): svc.Person => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null };
};
const q = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.map(String) : undefined);
const s = (v: unknown) => (typeof v === "string" ? v : undefined);

supportRouter.get("/me", handle((req) => svc.whoAmI(who(req).userId)));
supportRouter.post("/requests", handle((req) => svc.createRequest(who(req), req.body ?? {}), 201));
supportRouter.get("/requests", handle((req) => svc.listRequests(who(req).userId, {
  status: q(req.query.status), topic: q(req.query.topic), schoolKey: s(req.query.school), assigned: s(req.query.assigned),
  search: s(req.query.search), page: Number(req.query.page) || 1, limit: Number(req.query.limit) || 25,
})));
supportRouter.get("/requests/:id", handle((req) => svc.getRequest(who(req).userId, req.params.id)));
supportRouter.post("/requests/:id/messages", handle((req) => svc.addMessage(who(req), req.params.id, req.body ?? {}), 201));
supportRouter.patch("/requests/:id", handle((req) => svc.updateRequest(who(req), req.params.id, req.body ?? {})));
supportRouter.get("/owners", handle((req) => svc.listOwners(who(req).userId)));
supportRouter.put("/owners/:topic", handle((req) => svc.setOwner(who(req).userId, req.params.topic, req.body ?? {})));

// Web session only. The database derives the decision maker from this session.
supportRouter.get("/schools/:key/access", handle(req => schoolAccess(who(req).userId, String(req.params.key))));
supportRouter.post("/schools/:key/access", handle(req =>
  schoolAccess(who(req).userId, String(req.params.key), req.is("application/json") ? req.body ?? null : null)));
