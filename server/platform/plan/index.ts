// Annual plans: enrollment, tuition, the daily schedule, staffing and ratios, and the budget, as versions and
// scenarios, approved by the board. server/routes.ts calls mountPlan(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { planRouter } from "./routes";
import { profileConnectorModule } from "./tools";
import { startAdoptionSync } from "./adopt";
import { startJourneySync } from "./journey";

export function mountPlan(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Annual plans are starting up. Try again in a minute." });
  };
  app.use("/api/plan", gate, express.json({ limit: "300kb" }), planRouter);
  registerConnectorModule(profileConnectorModule);
  startAdoptionSync();
  startJourneySync();
}
