// Provider cards in Wisdom, under /api/providers. server/routes.ts calls mountProviders(app) once.
//
//   GET /api/providers              every current provider, with the groups (coaches, consultants, vendors)
//   GET /api/providers/:id          one provider's card
//   ?refresh=1 on either            read Field Guide again now (Wildflower staff, after editing a provider there)

import { Router, type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { currentUser } from "../auth";
import { isStaffUser } from "../staffList";
import { GROUPS, lastCheckedYear, loadProviders, providerGroups, type Provider } from "./service";

const card = (p: Provider) => ({ ...p, groups: providerGroups(p), lastCheckedYear: lastCheckedYear(p) });

export function mountProviders(app: Express): void {
  const router = Router();
  const signedIn = (req: Request, res: Response) => {
    const user = currentUser(req);
    if (!user) { res.status(401).json({ message: "Sign in first." }); return null; }
    return user;
  };
  const failed = (res: Response, e: any) => {
    const status = e?.status === 503 ? 503 : 502;
    console.error("providers failed:", e?.message ?? e);
    res.status(status).json({ message: "Providers could not be loaded from Field Guide just now. Try again in a minute." });
  };
  router.get("/", async (req, res) => {
    const user = signedIn(req, res); if (!user) return;
    try {
      const got = await loadProviders({ refresh: req.query.refresh === "1" && (await isStaffUser(user.dbUserId)) });
      const providers = got.providers.map(card).sort((a, b) => a.name.localeCompare(b.name));
      res.set("Cache-Control", "private, no-store").json({
        providers, fetchedAt: got.fetchedAt, stale: got.stale,
        groups: Object.entries(GROUPS).map(([key, g]) => ({ key, title: g.title, one: g.one, description: g.description })),
      });
    } catch (e) { failed(res, e); }
  });
  router.get("/:id", async (req, res) => {
    const user = signedIn(req, res); if (!user) return;
    try {
      const got = await loadProviders({ refresh: req.query.refresh === "1" && (await isStaffUser(user.dbUserId)) });
      const p = got.providers.find((x) => x.id === String(req.params.id));
      if (!p) { res.status(404).json({ message: "That provider isn't listed any more." }); return; }
      res.set("Cache-Control", "private, no-store").json({ provider: card(p), fetchedAt: got.fetchedAt, stale: got.stale });
    } catch (e) { failed(res, e); }
  });
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Wisdom is starting up. Try again in a minute." });
  };
  app.use("/api/providers", gate, router);
}
