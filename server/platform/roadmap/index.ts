// Roadmap: the big pieces of WildflowerOS, for program staff and administrators to vote and comment on.
// server/routes.ts calls mountRoadmap(app) once, after setupPlatform(app).

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { roadmapRouter } from "./routes";
import { roadmapConnectorModule } from "./tools";

export function mountRoadmap(app: Express): void {
  // The roadmap tables are created by the platform's database setup; until that has run, say so.
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "The roadmap is starting up. Try again in a minute." });
  };
  app.use("/api/roadmap", gate, express.json({ limit: "200kb" }), roadmapRouter);
  registerConnectorModule(roadmapConnectorModule);
}
