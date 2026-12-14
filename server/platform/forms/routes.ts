// In-app forms, under /api/forms. Thin: each calls ./service.ts.
//
//   GET  /api/forms                                the forms there are
//   GET  /api/forms/schools/:key/:form             the form, your draft, what the school has sent
//   PUT  /api/forms/schools/:key/:form/draft       { answers, schoolName } save as you go
//   POST /api/forms/schools/:key/:form/submit      { answers, schoolName } send (a request form opens a Support@ request)
//   GET  /api/forms/team?form=                     the support team: every school's submitted forms
//   GET  /api/forms/responses/:id                  one submitted response (its school, or the support team)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";
import { SupportError } from "../support/service";

export const formsRouter = Router();

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.FormError || e instanceof SupportError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("forms route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};

formsRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});
const who = (req: Request): svc.Person => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null };
};

formsRouter.get("/", handle(async () => ({ forms: svc.catalog() })));
formsRouter.get("/team", handle((req) => svc.teamList(who(req), { form: typeof req.query.form === "string" ? req.query.form : undefined })));
formsRouter.get("/responses/:id", handle((req) => svc.getResponse(who(req), req.params.id)));
formsRouter.get("/schools/:key/:form", handle((req) => svc.getForm(who(req), req.params.key, req.params.form)));
formsRouter.put("/schools/:key/:form/draft", handle((req) => svc.saveDraft(who(req), req.params.key, req.params.form, req.body ?? {})));
formsRouter.post("/schools/:key/:form/submit", handle((req) => svc.submit(who(req), req.params.key, req.params.form, req.body ?? {}), 201));
