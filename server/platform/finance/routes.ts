// Finance connections, under /api/finance. Thin: each calls ./service.ts. Everything needs sign-in and a place at the
// school, except the provider's redirect back, which checks the state it was started with.
//
//   GET    /api/finance/schools/:key                         what is connected, the numbers last read, the adopted budget
//   POST   /api/finance/schools/:key/refresh                 read the connected systems again now
//   GET    /api/finance/schools/:key/connections             what is connected, and what could be
//   POST   /api/finance/schools/:key/connections/:provider   start connecting: { url } to send the person to
//                                                             (Stripe: { key } a restricted read-only key; answers the connections)
//   DELETE /api/finance/schools/:key/connections/:provider   disconnect
//   GET    /api/finance/quickbooks/callback                  Intuit's redirect back (?code&state&realmId)
//   GET    /api/finance/stripe/callback                      Stripe's redirect back (?code&state)
//   GET    /api/finance/gusto/callback                       Gusto's redirect back (?code&state)

import { Router, type Request, type Response } from "express";
import { currentUser } from "../auth";
import * as svc from "./service";
import { ZodError } from "zod";
import { attachInput, reviewInput } from "@shared/board/financialInputs";
import { BoardPacketError, attachPacket, boardPacketDesk, canOpenPacketDesk, meetingPackets, reviewPacket, schoolPacketDesk } from "./boardPackets";
import { prepareUpdate, previewUpdate } from "./boardUpdate";

export const financeRouter = Router();

const handle = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try { res.status(status).json(await fn(req)); } catch (e: any) {
    if (e instanceof ZodError) { res.status(400).json({ message: "Check the reporting month, amounts, dates and confirmation." }); return; }
    if (e instanceof svc.FinanceError || e instanceof BoardPacketError) { res.status(e.status).json({ message: e.message }); return; }
    console.error("finance route failed:", e?.message ?? e);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
};

financeRouter.get("/quickbooks/callback", async (req: Request, res: Response) => {
  try {
    const to = await svc.quickbooksCallback(currentUser(req)?.dbUserId ?? null, req.query as Record<string, unknown>);
    res.redirect(303, to);
  } catch (e: any) {
    console.error("[finance] QuickBooks callback failed:", e?.message ?? e);
    res.redirect(303, "/?finance=error");
  }
});

financeRouter.get("/stripe/callback", async (req: Request, res: Response) => {
  try {
    res.redirect(303, await svc.stripeCallback(currentUser(req)?.dbUserId ?? null, req.query as Record<string, unknown>));
  } catch (e: any) {
    console.error("[finance] Stripe callback failed:", e?.message ?? e);
    res.redirect(303, "/?finance=error");
  }
});

financeRouter.get("/gusto/callback", async (req: Request, res: Response) => {
  try {
    res.redirect(303, await svc.gustoCallback(currentUser(req)?.dbUserId ?? null, req.query as Record<string, unknown>));
  } catch (e: any) {
    console.error("[finance] Gusto callback failed:", e?.message ?? e);
    res.redirect(303, "/?finance=error");
  }
});

financeRouter.use((req, res, next) => {
  if (!currentUser(req)) { res.status(401).json({ message: "Sign in first." }); return; }
  next();
});
const who = (req: Request): svc.Person => { const u = currentUser(req)!; return { userId: u.dbUserId, email: u.claims.email }; };
const k = (req: Request) => req.params.key;

financeRouter.get("/schools/:key", handle((req) => svc.summary(who(req), k(req))));
financeRouter.post("/schools/:key/refresh", handle((req) => svc.refresh(who(req), k(req))));
financeRouter.get("/schools/:key/connections", handle((req) => svc.connections(who(req), k(req))));
financeRouter.post("/schools/:key/connections/:provider", handle((req) =>
  req.params.provider === "stripe" && req.body?.key ? svc.connectStripeKey(who(req), k(req), req.body?.key) : svc.startConnect(who(req), k(req), req.params.provider)));
financeRouter.delete("/schools/:key/connections/:provider", handle((req) => svc.disconnect(who(req), k(req), req.params.provider)));

financeRouter.use("/board-updates", (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
const schools = "/board-updates/schools/:key";
const boards = "/board-updates/boards/:id";
financeRouter.get(schools, handle(async req => {
  try { return await schoolPacketDesk(who(req).userId, k(req)); }
  catch (e) { if (e instanceof BoardPacketError && e.status === 404) return null; throw e; }
}));
financeRouter.post(schools + "/preview", handle(req => previewUpdate(who(req).userId, k(req), req.body)));
financeRouter.post(schools + "/prepare", handle(req => prepareUpdate(who(req).userId, k(req), req.body, "web"), 201));
financeRouter.post(schools + "/attach", handle(req => attachPacket(who(req).userId, k(req), attachInput.parse(req.body), "web")));
financeRouter.head(boards, handle(req => canOpenPacketDesk(who(req).userId, req.params.id)));
financeRouter.get(boards, handle(req => boardPacketDesk(who(req).userId, req.params.id)));
financeRouter.get(boards + "/meetings/:mid", handle(req => meetingPackets(who(req).userId, req.params.id, req.params.mid)));
financeRouter.post(boards + "/review", handle(req => reviewPacket(who(req).userId, req.params.id, reviewInput.parse(req.body), "web")));
