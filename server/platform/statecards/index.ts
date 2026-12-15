// The Library's state cards, under /api/state-cards. server/routes.ts calls mountStateCards(app) once.
//
//   GET /api/state-cards/:topic/:state            the card (topic: licensing; state: two letters)
//   GET /api/state-cards/:topic/:state?refresh=1  read Field Guide again now (Wildflower staff only, after editing the data)

import { Router, type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { currentUser } from "../auth";
import { isStaffUser } from "../staffList";
import { getCard, STATES, TOPICS } from "./service";

/** The routes, without the start-up gate (tests mount this directly). */
export function stateCardsRouter(): Router {
  const router = Router();
  router.get("/", (req, res) => {
    if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
    res.json({ topics: Object.entries(TOPICS).map(([key, t]) => ({ key, title: t.title })), states: Object.entries(STATES).map(([code, name]) => ({ code, name })) });
  });
  router.get("/:topic/:state", async (req: Request, res: Response) => {
    const user = currentUser(req);
    if (!user) { res.status(401).json({ message: "Sign in first." }); return; }
    const refresh = req.query.refresh === "1";
    try {
      // Reading Field Guide again on demand is for Wildflower staff (the staff list, ../staff.ts); everyone else gets the kept copy.
      if (refresh && !(await isStaffUser(user.dbUserId))) {
        res.status(403).json({ message: "Only Wildflower staff can refresh a card from Field Guide." });
        return;
      }
      const card = await getCard(String(req.params.topic), String(req.params.state).toUpperCase(), { refresh });
      res.set("Cache-Control", "private, no-store").json(card);
    } catch (e: any) {
      const status = e?.status && e.status < 500 ? e.status : e?.status === 503 ? 503 : 502;
      if (status >= 500) console.error("state card failed:", e?.message ?? e);
      res.status(status).json({ message: status === 404 ? e.message : "The card could not be loaded from Field Guide just now. Try again in a minute." });
    }
  });
  return router;
}

export function mountStateCards(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "The Library is starting up. Try again in a minute." });
  };
  app.use("/api/state-cards", gate, stateCardsRouter());
}
