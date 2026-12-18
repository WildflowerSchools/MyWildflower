// SendGrid's Event Webhook: POST /api/sendgrid/events (set in SendGrid > Settings > Mail Settings > Event Webhook).
// Only signed batches are accepted: turn on "Signed Event Webhook" there and put its verification key in the Secret
// SENDGRID_EVENT_WEBHOOK_KEY. server/routes.ts calls mountEmailLog(app) once; server/index.ts leaves this path's body
// unparsed, because the signature covers the raw bytes.

import express, { type Express } from "express";
import { applyEvents, verifySendGridSignature, type SendGridEvent } from "./service";

export const SENDGRID_EVENTS_PATH = "/api/sendgrid/events";

let warnedNoKey = false;

export function mountEmailLog(app: Express): void {
  app.post(SENDGRID_EVENTS_PATH, express.raw({ type: "*/*", limit: "5mb" }), async (req, res) => {
    const key = process.env.SENDGRID_EVENT_WEBHOOK_KEY ?? "";
    if (!key) {
      if (!warnedNoKey) console.warn("[email-log] SENDGRID_EVENT_WEBHOOK_KEY is not set; SendGrid events are refused");
      warnedNoKey = true;
      res.status(503).json({ message: "Email events are not set up here." });
      return;
    }
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const ok = verifySendGridSignature(
      key,
      raw,
      String(req.get("X-Twilio-Email-Event-Webhook-Signature") ?? ""),
      String(req.get("X-Twilio-Email-Event-Webhook-Timestamp") ?? ""),
    );
    if (!ok) {
      res.status(403).json({ message: "Signature check failed." });
      return;
    }
    let events: unknown;
    try {
      events = JSON.parse(raw.toString("utf8"));
    } catch {
      res.status(400).json({ message: "Not JSON." });
      return;
    }
    if (!Array.isArray(events)) {
      res.status(400).json({ message: "Expected a list of events." });
      return;
    }
    try {
      const used = await applyEvents(events as SendGridEvent[]);
      res.json({ received: events.length, used });
    } catch (err) {
      console.error("[email-log] could not apply SendGrid events", err);
      res.status(500).json({ message: "Could not save the events; SendGrid will try again." });
    }
  });
}
