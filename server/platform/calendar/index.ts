// Your Wildflower calendar: a private .ics feed of checklist due dates and board meetings that Google
// Calendar (or any calendar app) subscribes to. server/routes.ts calls mountCalendar(app) once.

import type { Express, NextFunction, Request, Response } from "express";
import { platformReady } from "../index";
import { calendarRouter } from "./routes";

export function mountCalendar(app: Express): void {
  const gate = (_req: Request, res: Response, next: NextFunction) => {
    if (platformReady()) { next(); return; }
    res.status(503).set("Retry-After", "15").json({ message: "The calendar is starting up. Try again in a minute." });
  };
  app.use("/api/calendar", gate, calendarRouter);
}
