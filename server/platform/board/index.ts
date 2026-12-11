// Board: a school's board of directors, run the Wildflower way, at /board.
// server/routes.ts calls mountBoard(app) once, after setupPlatform(app).

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { startFieldGuideSync } from "./fieldguide";
import { boardRouter } from "./routes";
import { boardConnectorModule } from "./tools";

export function mountBoard(app: Express): void {
  // The board tables are created by the platform's database setup; until that has run, say so.
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "The board tool is starting up. Try again in a minute." });
  };
  app.use("/api/board", gate, express.json({ limit: "500kb" }), boardRouter);
  registerConnectorModule(boardConnectorModule);
  // Changes waiting for Field Guide are sent every few minutes (and at once, after each change).
  startFieldGuideSync();
}
