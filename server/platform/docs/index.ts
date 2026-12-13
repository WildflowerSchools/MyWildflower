// School documents: a school's own Google Docs, Sheets and Slides, made from Wildflower templates and
// edited inside MyWildflower. server/routes.ts calls mountSchoolDocs(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { docsRouter } from "./routes";
import { docsConnectorModule } from "./tools";

export function mountSchoolDocs(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "School documents are starting up. Try again in a minute." });
  };
  app.use("/api/school-docs", gate, express.json({ limit: "50kb" }), docsRouter);
  registerConnectorModule(docsConnectorModule);
}
