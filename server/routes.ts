import type { Express } from "express";
import { createServer, type Server } from "http";
import { setupAuth, isAuthenticated } from "./platform/auth";
import { setupPlatform } from "./platform";
import { registerAuthRoutes } from "./routes/auth";
import { registerSchoolRoutes } from "./routes/schools";
import { registerClassroomRoutes } from "./routes/classrooms";
import { registerBillingRoutes } from "./routes/billing";
import { registerRoleRoutes } from "./routes/roles";
import { registerFamilyRoutes } from "./routes/families";
import { registerMessagingRoutes } from "./routes/messaging";
import { registerAttendanceRoutes } from "./routes/attendance";
import { registerContentRoutes } from "./routes/content";

/** Adds every route to the app. The caller may pass the server it is already listening on (server/index.ts does). */
export async function registerRoutes(app: Express, server?: Server): Promise<Server> {
  await setupAuth(app);
  await (await import("./mywildflower/host")).mountMyWildflower(app);
  await setupPlatform(app);
  const { mountFeedback } = await import("./platform/feedback");
  mountFeedback(app);
  const { mountEmailLog } = await import("./platform/emaillog");
  mountEmailLog(app);
  const { mountRoadmap } = await import("./platform/roadmap");
  mountRoadmap(app);
  const { mountBoard } = await import("./platform/board");
  mountBoard(app);
  const { mountSupport } = await import("./platform/support");
  mountSupport(app);
  const { mountCalendar } = await import("./platform/calendar");
  mountCalendar(app);
  const { mountSchoolDocs } = await import("./platform/docs");
  mountSchoolDocs(app);
  const { mountWorksheets } = await import("./platform/worksheets");
  mountWorksheets(app);
  const { mountMenu } = await import("./platform/menu");
  mountMenu(app);
  const { mountStateCards } = await import("./platform/statecards");
  mountStateCards(app);
  const { mountProviders } = await import("./platform/providers");
  mountProviders(app);
  const { mountEnrollment } = await import("./platform/enrollment");
  mountEnrollment(app);
  const { mountStaff } = await import("./platform/staff");
  mountStaff(app);
  const { mountFilings } = await import("./platform/filings");
  mountFilings(app);
  const { mountTc } = await import("./platform/tc");
  mountTc(app);
  const { mountForms } = await import("./platform/forms");
  mountForms(app);
  const { mountFinance } = await import("./platform/finance");
  mountFinance(app);
  const { mountSignatures } = await import("./platform/signatures");
  mountSignatures(app);
  const { mountPlan } = await import("./platform/plan");
  mountPlan(app);
  const { mountDemo } = await import("./platform/demo");
  mountDemo(app);
  const { mountDirectory } = await import("./platform/directory");
  mountDirectory(app);

  // Register all domain route handlers
  registerAuthRoutes(app as any, isAuthenticated);
  registerSchoolRoutes(app as any, isAuthenticated);
  registerClassroomRoutes(app as any, isAuthenticated);
  registerBillingRoutes(app as any, isAuthenticated);
  registerRoleRoutes(app as any);
  registerFamilyRoutes(app as any, isAuthenticated);
  registerMessagingRoutes(app as any, isAuthenticated);
  registerAttendanceRoutes(app as any, isAuthenticated);
  registerContentRoutes(app as any, isAuthenticated);

  const httpServer = server ?? createServer(app);

  // There was an open /ws socket here that took any connection without sign-in and sent every message
  // it received to every other connection. No page used it, so it is gone (commissioned review, Dec 2026).

  return httpServer;
}
