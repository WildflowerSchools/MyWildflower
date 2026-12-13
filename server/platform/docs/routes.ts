// School documents, under /api/school-docs. Thin: each calls ./service.ts as the signed-in person.
//
//   GET    /api/school-docs/templates          the templates (administrators also see Drive ids and switched-off ones)
//   PUT    /api/school-docs/templates/:key     { title, about, link, kind?, stages[], position, active }  (administrators)
//   DELETE /api/school-docs/templates/:key     (administrators)
//   GET    /api/school-docs?school=KEY         a school's documents, with who last edited each
//   GET    /api/school-docs/:id                one document
//   POST   /api/school-docs                    { schoolKey, schoolName?, templateKey } make the school's copy, or { schoolKey, link, title? }
//   POST   /api/school-docs/:id/share          share it again with everyone now at the school
//   DELETE /api/school-docs/:id                take it off the list (the file stays in Drive)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import { DriveError } from "./google";
import * as svc from "./service";

export const docsRouter = Router();

docsRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.DocsError || e instanceof DriveError || typeof e?.status === "number") { res.status(e.status).json({ message: e.message }); return; }
    console.error("school-docs route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const who = (req: Request): svc.Person => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null };
};

docsRouter.get("/templates", handle((req) => svc.listTemplates(who(req).userId)));
docsRouter.put("/templates/:key", handle((req) => svc.saveTemplate(who(req).userId, req.params.key, req.body ?? {})));
docsRouter.delete("/templates/:key", handle((req) => svc.deleteTemplate(who(req).userId, req.params.key)));
docsRouter.get("/", handle((req) => svc.listDocs(who(req).userId, String(req.query.school ?? ""))));
docsRouter.get("/:id", handle((req) => svc.getDoc(who(req).userId, req.params.id)));
docsRouter.post("/", handle((req) => svc.addDoc(who(req), req.body ?? {}), 201));
docsRouter.post("/:id/share", handle((req) => svc.shareAgain(who(req), req.params.id)));
docsRouter.delete("/:id", handle((req) => svc.removeDoc(who(req).userId, req.params.id)));
