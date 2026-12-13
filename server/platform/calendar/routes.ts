// Your Wildflower calendar, under /api/calendar.
//
//   GET  /api/calendar/me              your feed address (made on first use), its webcal and Google Calendar links
//   POST /api/calendar/me/reset        a new address; the old one stops working
//   GET  /api/calendar/feed/:token.ics the feed (no sign-in: the token is the key)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";

export const calendarRouter = Router();

calendarRouter.get("/feed/:file", async (req: Request, res: Response) => {
  const token = String(req.params.file).replace(/\.ics$/i, "");
  try {
    const events = await svc.eventsForToken(token);
    if (!events) { res.status(404).type("text/plain").send("This calendar address is not in use. Get a new one in MyWildflower."); return; }
    res.set("Cache-Control", "private, max-age=900").type("text/calendar; charset=utf-8").send(svc.buildFeed(events));
  } catch (e: any) {
    console.error("calendar feed failed:", e?.message ?? e);
    res.status(500).type("text/plain").send("The calendar could not be made just now.");
  }
});

const signedIn = (req: Request, res: Response) => {
  const u = currentUser(req);
  if (!u) { res.status(401).json({ message: "Sign in first." }); return null; }
  return u.dbUserId;
};
calendarRouter.get("/me", async (req, res) => {
  const id = signedIn(req, res);
  if (!id) return;
  try { res.json(await svc.myFeed(id)); } catch (e: any) { console.error("calendar me failed:", e?.message ?? e); res.status(500).json({ message: "Something went wrong. Please try again." }); }
});
calendarRouter.post("/me/reset", async (req, res) => {
  const id = signedIn(req, res);
  if (!id) return;
  try { res.json(await svc.resetFeed(id)); } catch (e: any) { console.error("calendar reset failed:", e?.message ?? e); res.status(500).json({ message: "Something went wrong. Please try again." }); }
});
