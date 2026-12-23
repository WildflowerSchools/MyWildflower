// REST routes for the board tool, under /api/board. Thin: each calls ./service.ts as the signed-in person.
//
//   POST   /api/board/sign-in/request          { email }  email a board member a sign-in link (signed out)
//   POST   /api/board/sign-in/use              { token }  use a link: signs in, returns { boardId }
//   POST   /api/board/confirm-email            { token }  confirm an email address (signed out; doesn't sign in)
//   GET    /api/board/public/:slug             a board's public page (signed out; only what the board turned on)
//   GET    /api/board/me                       who is signed in
//   GET    /api/board/guidance                 Wildflower's guidance this tool uses (templates, skills, Library links)
//   GET    /api/board/catalog/resolutions      the sample resolutions, as Wisdom shows them (?post=<old Library post id> finds one)
//   GET    /api/board/catalog/resolutions/:key one sample resolution's card
//   GET    /api/board/boards                   my boards, and whether I may start one
//   POST   /api/board/boards                   start a board
//   GET    /api/board/boards/:id               a board's home
//   PATCH  /api/board/boards/:id               settings (managers)
//   GET    /api/board/boards/:id/history
//   POST   /api/board/boards/:id/members       add a person (managers)
//   PATCH  /api/board/boards/:id/members/:mid  change a person (managers)
//   DELETE /api/board/boards/:id/members/:mid  take a person off (managers)
//   POST   /api/board/boards/:id/members/:mid/invite   email an invitation (managers)
//   PATCH  /api/board/boards/:id/me            my own onboarding, disclosure, commitments
//   GET    /api/board/boards/:id/year/:year    the school year's calendar
//   POST   /api/board/boards/:id/year/:year    plan (or top up) that year
//   POST   /api/board/boards/:id/calendar      add the board's own item; PATCH/DELETE .../calendar/:itemId
//   GET    /api/board/boards/:id/attendance    plans to attend and attendance (?memberId=&from=&to=)
//   GET    /api/board/boards/:id/meetings      POST to add one
//   GET    /api/board/boards/:id/meetings/:mid PATCH to change, DELETE to remove
//   POST   /api/board/boards/:id/schedule/propose  a list of meetings from { description }, or Wildflower's calendar when blank; saves nothing
//   POST   /api/board/boards/:id/schedule/accept   add the { meetings } the board agreed to
//   PUT    /api/board/boards/:id/meetings/:mid/agenda-order   { ids } the agenda's new order
//   PUT    /api/board/boards/:id/votes/:kind/:itemId   { vote: yes | no | abstain | null } my vote on a decision (agenda) or draft resolution
//   GET    /api/board/boards/:id/meetings/:mid/minutes-draft
//   PUT    /api/board/boards/:id/meetings/:mid/rsvp         { answer: yes | no | maybe, note }
//   POST   /api/board/boards/:id/meetings/:mid/invites      send the calendar invitation again
//   POST   /api/board/boards/:id/meetings/:mid/agenda       add or change an agenda item
//   DELETE /api/board/boards/:id/meetings/:mid/agenda/:itemId
//   GET    /api/board/boards/:id/resolutions   POST to draft one
//   PATCH  /api/board/boards/:id/resolutions/:rid          change a draft
//   POST   /api/board/boards/:id/resolutions/:rid/decide   record adopted, failed or rescinded
//   DELETE /api/board/boards/:id/resolutions/:rid          a draft only
//   GET    /api/board/boards/:id/actions       POST to add, PATCH .../actions/:aid to change
//   GET    /api/board/boards/:id/documents     POST to add, PATCH/DELETE .../documents/:did; POST/DELETE .../documents/:did/share
//   GET    /api/board/field-guide/schools?q=   find a school in Field Guide, to start or link a board
//   GET    /api/board/field-guide/schools/:fgid   what Field Guide holds for it (settings, teacher leaders, board)
//   POST   /api/board/boards/:id/field-guide/update   add and link people from Field Guide (managers)
//   POST   /api/board/boards/:id/field-guide/retry    send failed changes to Field Guide again

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";
import * as fg from "./fieldguide";
import { proposeMeetings } from "./schedule";
import * as share from "./share";
import { confirmLink, requestLink, sendInvite, siteBase, useLink } from "./signin";

export const boardRouter = Router();

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.BoardError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("board route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};

// Signed out: ask for a link, or use one. A small per-address limit lives in requestLink.
boardRouter.post("/sign-in/request", handle((req) => requestLink(req.body?.email, siteBase(req))));
boardRouter.post("/sign-in/use", handle((req) => useLink(req, req.body?.token)));
boardRouter.post("/confirm-email", handle((req) => confirmLink(req.body?.token)));
boardRouter.get("/public/:slug", handle((req) => svc.publicPage(req.params.slug)));

boardRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const uid = (req: Request) => currentUser(req)!.dbUserId;
const actor = (req: Request): svc.Actor => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null, source: "web" };
};
const p = (req: Request, k: string) => String(req.params[k]);

boardRouter.get("/me", handle(async (req) => { const u = currentUser(req)!; return { email: u.claims.email, firstName: u.claims.first_name ?? null, isStaff: u.isStaff }; }));
boardRouter.get("/guidance", handle(async () => svc.guidance()));
// The sample resolutions as Wisdom cards (/library/resolution/<key>): readable by anyone signed in, no board needed.
boardRouter.get("/catalog/resolutions", handle(async (req) => svc.resolutionCatalog(req.query.post)));
boardRouter.get("/catalog/resolutions/:key", handle(async (req) => svc.resolutionCard(p(req, "key"))));
boardRouter.get("/boards", handle((req) => svc.listBoards(uid(req), { archived: req.query.archived === "1" })));
boardRouter.post("/boards", handle((req) => svc.createBoard(actor(req), req.body ?? {}), 201));
boardRouter.get("/field-guide/schools", handle((req) => fg.searchSchools(uid(req), req.query.q)));
boardRouter.get("/field-guide/schools/:fgid", handle((req) => fg.schoolPreview(uid(req), p(req, "fgid"))));
boardRouter.post("/boards/:id/field-guide/update", handle(async (req) => { const r = await fg.importFromFieldGuide(actor(req), p(req, "id")); return { ...r, home: await svc.getBoard(uid(req), p(req, "id")) }; }));
boardRouter.post("/boards/:id/field-guide/retry", handle((req) => fg.retryFailed(actor(req), p(req, "id"))));
boardRouter.get("/boards/:id", handle((req) => svc.getBoard(uid(req), p(req, "id"))));
// A link from before boards took their school's id (Dec 16 2026) finds the board.
boardRouter.get("/boards/:id/moved", handle((req) => svc.boardMovedTo(uid(req), p(req, "id"))));
// Meetings are only proposed when the board asks (Matt, Dec 11 2026: the tool shouldn't make up dates on its own).
boardRouter.post("/boards/:id/schedule/propose", handle((req) => proposeMeetings(actor(req), p(req, "id"), req.body ?? {})));
boardRouter.post("/boards/:id/schedule/accept", handle((req) => svc.acceptMeetings(actor(req), p(req, "id"), req.body ?? {}), 201));
boardRouter.patch("/boards/:id", handle((req) => svc.updateBoard(actor(req), p(req, "id"), req.body ?? {})));
boardRouter.get("/boards/:id/history", handle((req) => svc.history(uid(req), p(req, "id"))));

boardRouter.post("/boards/:id/members", handle((req) => svc.addMember(actor(req), p(req, "id"), req.body ?? {}), 201));
boardRouter.patch("/boards/:id/members/:mid", handle((req) => svc.updateMember(actor(req), p(req, "id"), p(req, "mid"), req.body ?? {})));
boardRouter.delete("/boards/:id/members/:mid", handle((req) => svc.removeMember(actor(req), p(req, "id"), p(req, "mid"))));
boardRouter.post("/boards/:id/members/:mid/invite", handle((req) => sendInvite(actor(req), p(req, "id"), p(req, "mid"), siteBase(req))));
boardRouter.patch("/boards/:id/me", handle((req) => svc.updateMe(actor(req), p(req, "id"), req.body ?? {})));

boardRouter.get("/boards/:id/year/:year", handle((req) => svc.getYear(uid(req), p(req, "id"), Number(p(req, "year")))));
boardRouter.post("/boards/:id/year/:year", handle((req) => svc.planSchoolYear(actor(req), p(req, "id"), Number(p(req, "year")))));
boardRouter.post("/boards/:id/calendar", handle((req) => svc.addCalendarItem(actor(req), p(req, "id"), req.body ?? {}), 201));
boardRouter.delete("/boards/:id/calendar/:itemId", handle((req) => svc.deleteCalendarItem(actor(req), p(req, "id"), p(req, "itemId"))));
boardRouter.get("/boards/:id/attendance", handle((req) => svc.attendance(uid(req), p(req, "id"), {
  memberId: typeof req.query.memberId === "string" ? req.query.memberId : undefined,
  from: typeof req.query.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : undefined,
  to: typeof req.query.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : undefined,
})));
boardRouter.patch("/boards/:id/calendar/:itemId", handle((req) => svc.updateCalendarItem(actor(req), p(req, "id"), p(req, "itemId"), req.body ?? {})));

boardRouter.get("/boards/:id/meetings", handle((req) => svc.listMeetings(uid(req), p(req, "id"))));
boardRouter.post("/boards/:id/meetings", handle((req) => svc.createMeeting(actor(req), p(req, "id"), req.body ?? {}), 201));
boardRouter.get("/boards/:id/meetings/:mid", handle((req) => svc.getMeeting(uid(req), p(req, "id"), p(req, "mid"))));
boardRouter.patch("/boards/:id/meetings/:mid", handle((req) => svc.updateMeeting(actor(req), p(req, "id"), p(req, "mid"), req.body ?? {}, { allowApprove: true })));
boardRouter.delete("/boards/:id/meetings/:mid", handle((req) => svc.deleteMeeting(actor(req), p(req, "id"), p(req, "mid"))));
boardRouter.put("/boards/:id/meetings/:mid/archive", handle((req) => svc.archiveMeeting(actor(req), p(req, "id"), p(req, "mid"), req.body?.archived)));
boardRouter.get("/boards/:id/meetings/:mid/minutes-draft", handle((req) => svc.minutesDraft(uid(req), p(req, "id"), p(req, "mid"))));
boardRouter.put("/boards/:id/meetings/:mid/rsvp", handle((req) => svc.rsvp(actor(req), p(req, "id"), p(req, "mid"), req.body ?? {})));
boardRouter.post("/boards/:id/meetings/:mid/invites", handle(async (req) => ({ sent: await svc.sendInvites(actor(req), p(req, "id"), p(req, "mid"), "REQUEST") })));
boardRouter.post("/boards/:id/meetings/:mid/agenda", handle((req) => svc.saveAgendaItem(actor(req), p(req, "id"), p(req, "mid"), req.body ?? {})));
boardRouter.put("/boards/:id/meetings/:mid/agenda-order", handle((req) => svc.reorderAgenda(actor(req), p(req, "id"), p(req, "mid"), req.body?.ids)));
boardRouter.put("/boards/:id/votes/:kind/:itemId", handle((req) => svc.castVote(actor(req), p(req, "id"), p(req, "kind"), p(req, "itemId"), req.body?.vote ?? null)));
boardRouter.delete("/boards/:id/meetings/:mid/agenda/:itemId", handle((req) => svc.deleteAgendaItem(actor(req), p(req, "id"), p(req, "mid"), p(req, "itemId"))));

boardRouter.get("/boards/:id/leadership", handle((req) => svc.leadershipOptions(uid(req), p(req, "id"))));
boardRouter.post("/boards/:id/leadership", handle((req) => svc.proposeLeadership(actor(req), p(req, "id"), req.body), 201));
boardRouter.get("/boards/:id/resolutions", handle((req) => svc.listResolutions(uid(req), p(req, "id"))));
boardRouter.post("/boards/:id/resolutions", handle((req) => svc.saveResolution(actor(req), p(req, "id"), { ...(req.body ?? {}), id: undefined }), 201));
boardRouter.patch("/boards/:id/resolutions/:rid", handle((req) => svc.saveResolution(actor(req), p(req, "id"), { ...(req.body ?? {}), id: p(req, "rid") })));
boardRouter.post("/boards/:id/resolutions/:rid/decide", handle((req) => svc.decideResolution(actor(req), p(req, "id"), p(req, "rid"), req.body ?? {})));
boardRouter.delete("/boards/:id/resolutions/:rid", handle((req) => svc.deleteResolution(actor(req), p(req, "id"), p(req, "rid"))));

boardRouter.get("/boards/:id/actions", handle((req) => svc.listActions(uid(req), p(req, "id"), { includeDone: req.query.done === "1" })));
boardRouter.post("/boards/:id/actions", handle((req) => svc.saveAction(actor(req), p(req, "id"), { ...(req.body ?? {}), id: undefined }), 201));
boardRouter.patch("/boards/:id/actions/:aid", handle((req) => svc.saveAction(actor(req), p(req, "id"), { ...(req.body ?? {}), id: p(req, "aid") })));

boardRouter.get("/boards/:id/documents", handle((req) => share.listDocuments(actor(req), p(req, "id"))));
boardRouter.post("/boards/:id/documents", handle((req) => svc.saveDocument(actor(req), p(req, "id"), { ...(req.body ?? {}), id: undefined }), 201));
boardRouter.patch("/boards/:id/documents/:did", handle((req) => svc.saveDocument(actor(req), p(req, "id"), { ...(req.body ?? {}), id: p(req, "did") })));
boardRouter.delete("/boards/:id/documents/:did", handle((req) => share.deleteDocument(actor(req), p(req, "id"), p(req, "did"))));
boardRouter.post("/boards/:id/documents/:did/share", handle((req) => share.shareDocument(actor(req), p(req, "id"), p(req, "did"))));
boardRouter.delete("/boards/:id/documents/:did/share", handle((req) => share.unshareDocument(actor(req), p(req, "id"), p(req, "did"))));
