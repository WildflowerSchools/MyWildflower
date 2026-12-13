// Signatures: agreements sent for e-signature through SignWell from inside MyWildflower.
// server/routes.ts calls mountSignatures(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { signaturesRouter } from "./routes";

export function mountSignatures(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Signatures are starting up. Try again in a minute." });
  };
  app.use("/api/signatures", gate, express.json({ limit: "100kb" }), signaturesRouter);
}
