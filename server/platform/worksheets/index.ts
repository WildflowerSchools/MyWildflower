// Startup Journey worksheets: fixed-structure templates as screens with their own data. server/routes.ts calls
// mountWorksheets(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { worksheetsRouter } from "./routes";
import { worksheetsConnectorModule } from "./tools";

export function mountWorksheets(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Worksheets are starting up. Try again in a minute." });
  };
  app.use("/api/worksheets", gate, express.json({ limit: "300kb" }), worksheetsRouter);
  registerConnectorModule(worksheetsConnectorModule);
}
