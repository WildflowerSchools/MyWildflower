// The Library's state cards, under /api/state-cards. server/routes.ts calls mountStateCards(app) once.
//
//   GET /api/state-cards/:topic/:state            the card (topic: licensing; state: two letters)
//   GET /api/state-cards/:topic/:state?refresh=1  read Field Guide again now (staff use, after editing the data)

import { Router, type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { currentUser } from "../auth";
import { getCard, STATES, TOPICS } from "./service";

export function mountStateCards(app: Express): void {
  const router = Router();
  router.get("/", (req, res) => {
    if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
    res.json({ topics: Object.entries(TOPICS).map(([key, t]) => ({ key, title: t.title })), states: Object.entries(STATES).map(([code, name]) => ({ code, name })) });
  });
  router.get("/:topic/:state", async (req: Request, res: Response) => {
    if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
    try {
      const card = await getCard(String(req.params.topic), String(req.params.state).toUpperCase(), { refresh: req.query.refresh === "1" });
      res.set("Cache-Control", "private, no-store").json(card);
    } catch (e: any) {
      const status = e?.status && e.status < 500 ? e.status : e?.status === 503 ? 503 : 502;
      if (status >= 500) console.error("state card failed:", e?.message ?? e);
      res.status(status).json({ message: status === 404 ? e.message : "The card could not be loaded from Field Guide just now. Try again in a minute." });
    }
  });
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "The Library is starting up. Try again in a minute." });
  };
  app.use("/api/state-cards", gate, router);
}
