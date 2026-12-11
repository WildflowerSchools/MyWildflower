// App feedback: one shared queue for notes sent from MyWildflower and from facilities.
// server/routes.ts calls mountFeedback(app) once, after setupPlatform(app).

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { platformReady, registerConnectorModule } from "../index";
import { feedbackRouter } from "./routes";
import { feedbackConnectorModule } from "./tools";

export function mountFeedback(app: Express): void {
  // The feedback table is created by the platform's database setup; until that has run, say so.
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "Feedback is starting up. Try again in a minute." });
  };
  // A screenshot is up to 1 MB of text, so this route needs a larger body limit than the app's default.
  app.use("/api/feedback", gate, express.json({ limit: "1500kb" }), feedbackRouter);
  registerConnectorModule(feedbackConnectorModule);
}
