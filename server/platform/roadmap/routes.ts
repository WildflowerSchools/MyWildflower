// REST routes for the roadmap, under /api/roadmap. Thin: each calls ./service.ts as the signed-in person.
//
//   GET    /api/roadmap/access              what I may do here { canView, canManage, isAdmin, isProgramStaff } (anyone signed in)
//   GET    /api/roadmap                     every item with votes (program staff and administrators)
//   GET    /api/roadmap/:id                 one item with its comments and linked feedback
//   PUT    /api/roadmap/:id/vote            { value: 1 | -1 | 0 }
//   POST   /api/roadmap/:id/comments        { body }
//   DELETE /api/roadmap/comments/:commentId my own comment (administrators: any)
//   POST   /api/roadmap                     add an item (administrators)
//   PATCH  /api/roadmap/:id                 { area?, title?, summary?, priority?, status?, sortOrder? } (administrators)
//   GET    /api/roadmap/program-staff       the program staff list followed from Field Guide (administrators)
//   PUT    /api/roadmap/program-staff       { people: [{ email, fgUserId?, name? }] } replaces it (administrators)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";

export const roadmapRouter = Router();

roadmapRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.RoadmapError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("roadmap route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const uid = (req: Request) => currentUser(req)!.dbUserId;
const person = (req: Request): svc.Person => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null };
};

roadmapRouter.get("/access", handle((req) => svc.access(uid(req))));
roadmapRouter.get("/program-staff", handle((req) => svc.listProgramStaff(uid(req))));
roadmapRouter.put("/program-staff", handle((req) => svc.syncProgramStaff(uid(req), req.body?.people)));
roadmapRouter.delete("/comments/:commentId", handle((req) => svc.deleteComment(uid(req), req.params.commentId)));
roadmapRouter.get("/", handle((req) => svc.listItems(uid(req))));
roadmapRouter.post("/", handle((req) => svc.createItem(uid(req), req.body ?? {}), 201));
roadmapRouter.get("/:id", handle((req) => svc.getItem(uid(req), req.params.id)));
roadmapRouter.patch("/:id", handle((req) => svc.updateItem(uid(req), req.params.id, req.body ?? {})));
roadmapRouter.put("/:id/vote", handle((req) => svc.vote(uid(req), req.params.id, req.body?.value)));
roadmapRouter.post("/:id/comments", handle((req) => svc.addComment(person(req), req.params.id, req.body?.body), 201));
