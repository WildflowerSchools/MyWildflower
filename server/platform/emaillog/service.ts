// The email log: every email the app sends, one row per "to" address, and what SendGrid later says happened to it.
//
// Sending: logSend() wraps one send. It writes a row per recipient first (status "sending"), tags the message with
// the custom arg mw_send_id so SendGrid's events can be matched back, sends, then stores SendGrid's message id
// ("sent") or the error ("failed"). Logging never stops an email: if the table is missing or the database is busy,
// the email still goes and the problem is written to the server log.
//
// Events: SendGrid's signed Event Webhook (routes in ./index.ts) posts batches of events. Only events that carry our
// mw_send_id are used; the same SendGrid account also sends for other apps (and for the other copy of this one), and
// their events are ignored. Events can arrive out of order, so a status only moves forward: processed, then
// deferred, delivered, opened; a bounce, drop or spam report always wins.

import { createPublicKey, randomUUID, verify } from "crypto";
import { asSystem } from "../db";

export interface LoggedMail {
  to: string | string[];
  subject: string;
  kind?: string | null;
  schoolId?: number | null;
}

export const SEND_ID_ARG = "mw_send_id";

const addresses = (to: string | string[]) =>
  [...new Set((Array.isArray(to) ? to : [to]).map((a) => String(a ?? "").trim().toLowerCase()).filter(Boolean))];

const warn = (what: string, err: unknown) => console.warn(`[email-log] ${what}:`, err instanceof Error ? err.message : String(err));

/** SendGrid's X-Message-Id from what MailService.send resolves with ([response, body]). */
export function messageIdOf(result: unknown): string | null {
  const response = Array.isArray(result) ? result[0] : result;
  const headers = (response as { headers?: Record<string, unknown> } | undefined)?.headers ?? {};
  const id = headers["x-message-id"] ?? headers["X-Message-Id"];
  return typeof id === "string" && id ? id : null;
}

/**
 * Sends one email through `send` and logs it. `send` gets the custom args to add to the SendGrid message and returns
 * whatever MailService.send resolved with. A failed send is logged and then thrown again, as before.
 */
export async function logSend<T>(mail: LoggedMail, send: (customArgs: Record<string, string>) => Promise<T>): Promise<T> {
  const sendId = randomUUID();
  const emails = addresses(mail.to);
  let logged = false;
  if (emails.length) {
    try {
      await asSystem((q) =>
        q(
          `INSERT INTO email_log (send_id, email, kind, subject, school_id)
           SELECT $1, e, $3, $4, $5 FROM unnest($2::text[]) AS e`,
          [sendId, emails, mail.kind ?? null, mail.subject, mail.schoolId ?? null],
        ),
      );
      logged = true;
    } catch (err) {
      warn("could not log an email before sending it", err);
    }
  }
  try {
    const result = await send(logged ? { [SEND_ID_ARG]: sendId } : {});
    if (logged) {
      await asSystem((q) =>
        q("UPDATE email_log SET status = 'sent', status_at = now(), sg_message_id = $2 WHERE send_id = $1 AND status = 'sending'", [sendId, messageIdOf(result)]),
      ).catch((err) => warn("could not mark an email sent", err));
    }
    return result;
  } catch (err) {
    if (logged) {
      const detail = String((err as Error)?.message ?? err).slice(0, 500);
      await asSystem((q) =>
        q("UPDATE email_log SET status = 'failed', status_at = now(), status_detail = $2 WHERE send_id = $1", [sendId, detail]),
      ).catch((e) => warn("could not mark an email failed", e));
    }
    throw err;
  }
}

// ---- SendGrid events ----

/** The statuses an event can set, and how far along each is. A later event never moves a status back. */
const EVENT_STATUS: Record<string, { status: string; rank: number }> = {
  processed: { status: "processed", rank: 1 },
  deferred: { status: "deferred", rank: 2 },
  delivered: { status: "delivered", rank: 3 },
  open: { status: "opened", rank: 4 },
  bounce: { status: "bounced", rank: 5 },
  dropped: { status: "dropped", rank: 5 },
  spamreport: { status: "spam_report", rank: 6 },
};
const RANK: Record<string, number> = { sending: 0, sent: 0, failed: 0 };
for (const v of Object.values(EVENT_STATUS)) RANK[v.status] = v.rank;

export interface SendGridEvent {
  event?: string;
  email?: string;
  timestamp?: number;
  sg_event_id?: string;
  sg_message_id?: string;
  reason?: string;
  response?: string;
  type?: string;
  [key: string]: unknown;
}

/** Applies a batch of events. Returns how many were for this app's mail. Safe to receive the same event twice. */
export async function applyEvents(events: SendGridEvent[]): Promise<number> {
  let used = 0;
  for (const ev of events) {
    const sendId = typeof ev[SEND_ID_ARG] === "string" ? (ev[SEND_ID_ARG] as string) : null;
    const known = EVENT_STATUS[String(ev.event ?? "")];
    const email = String(ev.email ?? "").trim().toLowerCase();
    if (!sendId || !known || !email || !/^[0-9a-f-]{36}$/i.test(sendId)) continue;
    const at = Number.isFinite(ev.timestamp) ? new Date(Number(ev.timestamp) * 1000) : new Date();
    const detail = [ev.event === "bounce" && ev.type === "blocked" ? "blocked" : "", ev.reason, ev.response]
      .filter((s) => typeof s === "string" && s).join(": ").slice(0, 500) || null;
    const entry = { event: ev.event, at: at.toISOString(), ...(detail ? { detail } : {}), ...(ev.sg_event_id ? { id: ev.sg_event_id } : {}) };
    const done = await asSystem(async (q) => {
      const rows = await q<{ id: number; status: string; events: { id?: string }[] }>(
        "SELECT id, status, events FROM email_log WHERE send_id = $1 AND email = $2 FOR UPDATE",
        [sendId, email],
      );
      for (const row of rows) {
        if (ev.sg_event_id && row.events.some((e) => e.id === ev.sg_event_id)) continue;
        const moves = known.rank >= (RANK[row.status] ?? 0);
        await q(
          `UPDATE email_log SET events = events || $2::jsonb,
             opened_at = CASE WHEN $3 THEN coalesce(opened_at, $4) ELSE opened_at END,
             status = CASE WHEN $5 THEN $6 ELSE status END,
             status_at = CASE WHEN $5 THEN $4 ELSE status_at END,
             status_detail = CASE WHEN $5 THEN $7 ELSE status_detail END
           WHERE id = $1`,
          [row.id, JSON.stringify([entry]), ev.event === "open", at, moves, known.status, detail],
        );
      }
      return rows.length;
    });
    if (done) used++;
  }
  return used;
}

/**
 * Checks SendGrid's signature on an event batch: an ECDSA (P-256, SHA-256) signature over the timestamp header
 * followed by the raw body, with the verification key shown in SendGrid's Event Webhook settings.
 */
export function verifySendGridSignature(publicKey: string, rawBody: Buffer, signature: string, timestamp: string): boolean {
  if (!publicKey || !signature || !timestamp) return false;
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey.replace(/-----[^-]+-----|\s+/g, ""), "base64"), format: "der", type: "spki" });
    return verify("sha256", Buffer.concat([Buffer.from(timestamp, "utf8"), rawBody]), key, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

// ---- reading ----

export interface EmailLogRow {
  id: number;
  email: string;
  kind: string | null;
  subject: string;
  school_id: number | null;
  status: string;
  status_at: string;
  status_detail: string | null;
  opened_at: string | null;
  sent_at: string;
}

/** The latest emails sent to these addresses, newest first. */
export async function recentFor(emails: string[], limit = 10): Promise<EmailLogRow[]> {
  const list = addresses(emails);
  if (!list.length) return [];
  return asSystem((q) =>
    q<EmailLogRow>(
      `SELECT id, email, kind, subject, school_id, status, status_at, status_detail, opened_at, sent_at
         FROM email_log WHERE email = ANY($1::text[]) ORDER BY sent_at DESC, id DESC LIMIT $2`,
      [list, limit],
    ),
  );
}
