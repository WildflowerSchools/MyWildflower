// GET /api/menu: the left menu for the signed-in person (see ./service.ts). server/routes.ts calls mountMenu(app).

import type { Express } from "express";
import { currentUser } from "../auth";
import { platformReady } from "../index";
import { menuFor } from "./service";

export function mountMenu(app: Express): void {
  app.get("/api/menu", async (req, res) => {
    if (!platformReady()) { res.status(503).set("Retry-After", "15").json({ message: "Starting up." }); return; }
    const u = currentUser(req);
    if (!u) { res.status(401).json({ message: "Sign in first." }); return; }
    try {
      res.set("Cache-Control", "private, no-store").json(await menuFor(u.dbUserId));
    } catch (e: any) {
      console.error("menu failed:", e?.message ?? e);
      res.status(500).json({ message: "The menu could not be loaded." });
    }
  });
}
