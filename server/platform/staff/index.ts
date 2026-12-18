// Staff: current and former staff, the classroom schedule, hiring, payroll. server/routes.ts calls mountStaff(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { staffRouter } from "./routes";
import { staffConnector } from "./tools";

export function mountStaff(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Staff is starting up. Try again in a minute." });
  };
  app.use("/api/staff", gate, express.json({ limit: "100kb" }), staffRouter);
  registerConnectorModule(staffConnector);
}
