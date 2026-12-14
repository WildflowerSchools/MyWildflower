// Transparent Classroom for the schools that use it. server/routes.ts calls mountTc(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { tcRouter } from "./routes";

export function mountTc(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Transparent Classroom is starting up. Try again in a minute." });
  };
  app.use("/api/tc", gate, express.json({ limit: "20kb" }), tcRouter);
}
