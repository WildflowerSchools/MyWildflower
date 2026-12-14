// In-app forms: the Startup Journey's surveys and request forms. server/routes.ts calls mountForms(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { formsRouter } from "./routes";

export function mountForms(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Forms are starting up. Try again in a minute." });
  };
  app.use("/api/forms", gate, express.json({ limit: "100kb" }), formsRouter);
}
