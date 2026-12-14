// Filing hand-offs: incorporation, EIN, tax exemption, state registrations, licensing and public funding.
// server/routes.ts calls mountFilings(app) once, after setupPlatform(app).

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { filingsRouter } from "./routes";
import { filingsConnectorModule } from "./tools";

export function mountFilings(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Filings are starting up. Try again in a minute." });
  };
  app.use("/api/filings", gate, express.json({ limit: "100kb" }), filingsRouter);
  registerConnectorModule(filingsConnectorModule);
}
