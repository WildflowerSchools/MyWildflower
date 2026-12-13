// Support@: schools ask Wildflower for help and see where their requests stand; the support team works
// the queue. server/routes.ts calls mountSupport(app) once, after setupPlatform(app).

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { supportRouter } from "./routes";
import { supportConnectorModule } from "./tools";

export function mountSupport(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Support@ is starting up. Try again in a minute." });
  };
  app.use("/api/support", gate, express.json({ limit: "200kb" }), supportRouter);
  registerConnectorModule(supportConnectorModule);
}
