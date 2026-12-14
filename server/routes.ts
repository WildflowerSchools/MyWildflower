import type { Express } from "express";
import { createServer, type Server } from "http";
import { WebSocketServer, WebSocket } from "ws";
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

export async function registerRoutes(app: Express): Promise<Server> {
  await setupAuth(app);
  await (await import("./mywildflower/host")).mountMyWildflower(app);
  await setupPlatform(app);
  const { mountFeedback } = await import("./platform/feedback");
  mountFeedback(app);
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

  const httpServer = createServer(app);

  // WebSocket server for real-time messaging
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", (ws: WebSocket) => {
    console.log("WebSocket client connected");

    ws.on("message", (data: Buffer) => {
      try {
        const message = JSON.parse(data.toString());
        wss.clients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(message));
          }
        });
      } catch (error) {
        console.error("Error processing WebSocket message:", error);
      }
    });

    ws.on("close", () => {
      console.log("WebSocket client disconnected");
    });
  });

  return httpServer;
}
