// Enrollment for schools that don't use Transparent Classroom for admissions. server/routes.ts calls
// mountEnrollment(app) once.

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady } from "../index";
import { enrollmentRouter } from "./routes";

export function mountEnrollment(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Enrollment is starting up. Try again in a minute." });
  };
  app.use("/api/enrollment", gate, express.json({ limit: "100kb" }), enrollmentRouter);
}
