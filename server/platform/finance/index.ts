// Finance connections: the school's own QuickBooks Online (Stripe and Gusto next). server/routes.ts calls mountFinance(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { financeRouter } from "./routes";

export function mountFinance(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Finance is starting up. Try again in a minute." });
  };
  app.use("/api/finance", gate, express.json({ limit: "20kb" }), financeRouter);
}
