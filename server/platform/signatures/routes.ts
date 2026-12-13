// Signatures, under /api/signatures. Thin: each calls ./service.ts as the signed-in person.
//
//   POST   /api/signatures/webhook             SignWell's webhook (no sign-in; checked with SignWell's signature)
//   GET    /api/signatures/templates           the signing templates (administrators also see SignWell ids and switched-off ones)
//   PUT    /api/signatures/templates/:key      { title, about, signwellTemplateId, placeholders?, schoolNameField?, sentBy, position, active }  (administrators)
//   DELETE /api/signatures/templates/:key      (administrators)
//   GET    /api/signatures?school=KEY          a school's agreements, and the ones this person may send
//   POST   /api/signatures                     { schoolKey, schoolName?, templateKey, signers: { <role>: { name, email } }, message? }
//   POST   /api/signatures/:id/refresh         check with SignWell now
//   POST   /api/signatures/:id/remind          email the signers who haven't signed again
//   POST   /api/signatures/:id/cancel          cancel it in SignWell
//   GET    /api/signatures/:id/pdf             a short-lived link to the signed copy

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";
import { SignWellError } from "./signwell";
import { DriveError } from "../docs/google";

export const signaturesRouter = Router();

signaturesRouter.post("/webhook", async (req: Request, res: Response) => {
  try {
    const r = await svc.webhook(req.body);
    res.status(r.status).json({ ok: r.ok });
  } catch (e: any) {
    console.error("signwell webhook failed:", e?.message ?? e);
    res.status(500).json({ ok: false });
  }
});

signaturesRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.SignError || e instanceof SignWellError || e instanceof DriveError || typeof e?.status === "number") { res.status(e.status).json({ message: e.message }); return; }
    console.error("signatures route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const who = (req: Request): svc.Person => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null };
};

signaturesRouter.get("/templates", handle((req) => svc.listTemplates(who(req).userId)));
signaturesRouter.put("/templates/:key", handle((req) => svc.saveTemplate(who(req).userId, req.params.key, req.body ?? {})));
signaturesRouter.delete("/templates/:key", handle((req) => svc.deleteTemplate(who(req).userId, req.params.key)));
signaturesRouter.get("/", handle((req) => svc.listRequests(who(req).userId, String(req.query.school ?? ""))));
signaturesRouter.post("/", handle((req) => svc.send(who(req), req.body ?? {}), 201));
signaturesRouter.post("/:id/refresh", handle((req) => svc.refresh(who(req).userId, req.params.id)));
signaturesRouter.post("/:id/remind", handle((req) => svc.remind(who(req), req.params.id)));
signaturesRouter.post("/:id/cancel", handle((req) => svc.cancel(who(req), req.params.id)));
signaturesRouter.get("/:id/pdf", handle((req) => svc.signedPdf(who(req).userId, req.params.id)));
