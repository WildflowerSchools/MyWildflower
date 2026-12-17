// Budgets, under /api/plan. Thin: each calls ./service.ts as the signed-in person.
//
//   GET    /api/plan/exercises?school=KEY       the planning exercises' questions and the school's answers
//   PUT    /api/plan/exercises?school=KEY       { answers, schoolName? } (also sent to Field Guide as working school facts)
//   POST   /api/plan/exercises/decide?school=KEY { note? } marks the working answers decided in Field Guide
//   POST   /api/plan/exercises/sheet?school=KEY  { schoolName? } makes or redoes the founding plan's Google Sheet
//   GET    /api/plan?school=KEY                 the school's versions (drafts are its scenarios)
//   GET    /api/plan/fiscal-year?school=KEY     the month the school's fiscal year ends (Field Guide, else June)
//   GET    /api/plan/adopted?school=KEY         adopted tuition schedules and enrollment plans, by year (for Enrollment)
//   GET    /api/plan/compare?ids=a,b            two to four versions side by side
//   POST   /api/plan                            { schoolKey, schoolName?, fiscalYear?, name?, from: "blank" | "exercises" | <id>, revise? }
//   GET    /api/plan/:id                        one version, with its lines and totals
//   PUT    /api/plan/:id                        { name?, notes?, fiscalYear?, inputs? } (drafts only)
//   DELETE /api/plan/:id                        (drafts only)
//   POST   /api/plan/:id/test-change           { change, basis? } what a change would do (children, opening late, leaving, rent); writes nothing
//   POST   /api/plan/:id/test-change/save      the same body plus { digest, name? }: a new draft of that school and year
//   POST   /api/plan/:id/send                   { scope: "budget" | "tuition", meetingId?, method? } as a resolution to the board
//   POST   /api/plan/:id/decision               { scope, decision: "approved" | "not_approved", approvedOn?, note? } when the board isn't in MyWildflower
//   POST   /api/plan/:id/withdraw               take it back from the board before the board acts
//   GET    /api/plan/staffing/rules?state=MN    the state's staffing rules from Field Guide (age groups, ratios, ways to qualify)
//   GET    /api/plan/staffing/people?school=KEY the school's people in Field Guide, to name in positions
//   GET    /api/plan/:id/staff-check            the named people checked against the state's rules
//   GET    /api/plan/qualifications/mine        your own qualifications in Field Guide
//   POST   /api/plan/qualifications/mine        report one (kept as self-reported)
//   PATCH  /api/plan/qualifications/mine/:qid   correct one; POST .../:qid/archive to put one away
//   GET    /api/plan/fundraising?school=KEY&year=2026[&version=id]  the year's gifts against its fundraising plan
//   POST   /api/plan/gifts?school=KEY           { receivedOn, fromName, source, campaign, amount, note }
//   PUT    /api/plan/gifts/:id, DELETE /api/plan/gifts/:id

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";
import * as staff from "./staff";
import * as gifts from "./gifts";
import { updateFoundingSheet } from "./sheet";
import * as facts from "./facts";
import { BoardError } from "../board/service";
import { sendAdoptions } from "./adopt";

export const planRouter = Router();

planRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof svc.BudgetError || e instanceof BoardError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("budget route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};
const who = (req: Request): svc.Person => {
  const u = currentUser(req)!;
  return { userId: u.dbUserId, email: u.claims.email, name: [u.claims.first_name, u.claims.last_name].filter(Boolean).join(" ") || null };
};
const school = (req: Request) => String(req.query.school ?? "");

planRouter.get("/exercises", handle((req) => facts.profile(who(req), school(req))));
planRouter.put("/exercises", handle((req) => facts.saveProfile(who(req), school(req), req.body ?? {})));
planRouter.post("/exercises/decide", handle((req) => facts.decideProfile(who(req), school(req), req.body ?? {})));
planRouter.post("/exercises/sheet", handle((req) => updateFoundingSheet(who(req), school(req), typeof req.body?.schoolName === "string" ? req.body.schoolName : null)));
planRouter.get("/fiscal-year", handle((req) => staff.fiscalYearEnd(who(req).userId, school(req))));
planRouter.get("/adopted", handle((req) => svc.adopted(who(req).userId, school(req))));
planRouter.get("/compare", handle((req) => svc.compare(who(req).userId, String(req.query.ids ?? "").split(","))));
planRouter.get("/staffing/rules", handle((req) => staff.stateRules(req.query.state)));
planRouter.get("/staffing/people", handle((req) => staff.schoolPeople(who(req).userId, school(req))));
planRouter.get("/qualifications/mine", handle((req) => staff.myQualifications(who(req))));
planRouter.post("/qualifications/mine", handle((req) => staff.addMyQualification(who(req), req.body ?? {}), 201));
planRouter.patch("/qualifications/mine/:qid", handle((req) => staff.editMyQualification(who(req), req.params.qid, req.body ?? {})));
planRouter.post("/qualifications/mine/:qid/archive", handle((req) => staff.archiveMyQualification(who(req), req.params.qid)));
planRouter.get("/:id/staff-check", handle(async (req) => {
  const v: any = await svc.getVersion(who(req).userId, req.params.id);
  return staff.checkStaff(who(req).userId, v.schoolKey, v.inputs);
}));
planRouter.get("/fundraising", handle((req) => gifts.fundraising(who(req).userId, school(req), req.query.year, req.query.version)));
planRouter.post("/gifts", handle((req) => gifts.addGift(who(req), school(req), req.body ?? {}), 201));
planRouter.put("/gifts/:id", handle((req) => gifts.updateGift(who(req).userId, req.params.id, req.body ?? {})));
planRouter.delete("/gifts/:id", handle((req) => gifts.deleteGift(who(req).userId, req.params.id)));
// Opening the plans also sends anything the board adopted that Field Guide doesn't have yet, for this person (./adopt.ts).
planRouter.get("/", handle(async (req) => {
  const r = await svc.listVersions(who(req).userId, school(req));
  void sendAdoptions({ schoolKey: school(req), viewer: who(req) });
  return r;
}));
planRouter.post("/", handle((req) => svc.createVersion(who(req), req.body ?? {}), 201));
planRouter.get("/:id", handle((req) => svc.getVersion(who(req).userId, req.params.id)));
planRouter.put("/:id", handle((req) => svc.updateVersion(who(req).userId, req.params.id, req.body ?? {})));
planRouter.delete("/:id", handle((req) => svc.deleteVersion(who(req).userId, req.params.id)));
planRouter.post("/:id/test-change", handle((req) => svc.previewChange(who(req).userId, req.params.id, req.body ?? {})));
planRouter.post("/:id/test-change/save", handle((req) => svc.saveChange(who(req), req.params.id, req.body ?? {}), 201));
planRouter.post("/:id/send", handle((req) => svc.sendToBoard(who(req), req.params.id, req.body ?? {})));
planRouter.post("/:id/decision", handle((req) => svc.recordDecision(who(req), req.params.id, req.body ?? {})));
planRouter.post("/:id/withdraw", handle((req) => svc.withdraw(who(req), req.params.id)));
