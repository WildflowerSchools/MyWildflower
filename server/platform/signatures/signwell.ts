// SignWell calls (https://developers.signwell.com), with the account's API key in SIGNWELL_TOKEN.
// Documents are made in test mode (not legally binding, no charge) unless SIGNWELL_LIVE=1.

import { createHmac, timingSafeEqual } from "node:crypto";

export class SignWellError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const BASE = "https://www.signwell.com/api/v1";
export const signWellConfigured = () => !!process.env.SIGNWELL_TOKEN?.trim();
export const liveMode = () => process.env.SIGNWELL_LIVE === "1" || process.env.SIGNWELL_LIVE === "true";

async function call<T = any>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
  const key = process.env.SIGNWELL_TOKEN?.trim();
  if (!key) throw new SignWellError(503, "SignWell isn't connected to MyWildflower yet.");
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { "X-Api-Key": key, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const text = (await r.text()).slice(0, 400);
    if (r.status === 404) throw new SignWellError(404, "SignWell can't find that template or document.");
    if (r.status === 401 || r.status === 403) throw new SignWellError(502, "SignWell refused MyWildflower's key.");
    throw new SignWellError(502, `SignWell said no (${r.status}): ${text}`);
  }
  return (r.status === 204 ? null : await r.json()) as T;
}

export interface SwRecipient { id: string; name?: string; email: string; placeholder_name?: string; status?: string; signed_at?: string | null; viewed_at?: string | null }
export interface SwDocument { id: string; name?: string; status?: string; test_mode?: boolean; recipients?: SwRecipient[] }

/** A template's placeholder (signer role) names, e.g. ["School", "Wildflower"]. */
export async function templatePlaceholders(templateId: string): Promise<{ name: string; placeholders: string[] }> {
  const t = await call<any>("GET", `/document_templates/${encodeURIComponent(templateId)}`);
  const list = Array.isArray(t?.placeholders) ? t.placeholders : [];
  return { name: String(t?.name ?? ""), placeholders: list.map((p: any) => String(p?.name ?? p?.placeholder_name ?? "")).filter(Boolean) };
}

export function createFromTemplate(p: {
  templateId: string; name: string; recipients: { id: string; placeholder: string; name: string; email: string }[];
  fields?: { api_id: string; value: string }[]; metadata?: Record<string, string>; message?: string;
}): Promise<SwDocument> {
  return call<SwDocument>("POST", "/document_templates/documents", {
    test_mode: !liveMode(),
    template_id: p.templateId,
    name: p.name,
    subject: `Please sign: ${p.name}`,
    message: p.message || "Wildflower has sent this for your signature through MyWildflower.",
    recipients: p.recipients.map((r) => ({ id: r.id, placeholder_name: r.placeholder, name: r.name, email: r.email })),
    ...(p.fields?.length ? { template_fields: p.fields } : {}),
    ...(p.metadata ? { metadata: p.metadata } : {}),
  });
}

export const getDocument = (id: string) => call<SwDocument>("GET", `/documents/${encodeURIComponent(id)}`);
export const remind = (id: string) => call("POST", `/documents/${encodeURIComponent(id)}/remind`, {});
export const cancel = (id: string) => call("DELETE", `/documents/${encodeURIComponent(id)}`);

/** A short-lived link to the signed PDF. */
export async function completedPdfUrl(id: string): Promise<string> {
  const r = await call<any>("GET", `/documents/${encodeURIComponent(id)}/completed_pdf?url_only=true`);
  const url = r?.file_url ?? r?.url;
  if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new SignWellError(502, "SignWell didn't give a link to the signed copy.");
  return url;
}

/**
 * SignWell signs each webhook event: hash = HMAC-SHA256(key = the webhook's id, data = "<type>@<time>").
 * SIGNWELL_WEBHOOK_ID is that id (from POST /hooks or SignWell's API settings).
 */
export function verifyEvent(event: { type?: unknown; time?: unknown; hash?: unknown } | undefined, webhookId = process.env.SIGNWELL_WEBHOOK_ID?.trim()): boolean {
  if (!webhookId || !event || typeof event.hash !== "string" || event.type == null || event.time == null) return false;
  const want = createHmac("sha256", webhookId).update(`${event.type}@${event.time}`).digest("hex");
  const a = Buffer.from(want), b = Buffer.from(event.hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Our status from SignWell's document status. */
export function statusOf(doc: SwDocument | null | undefined): "sent" | "viewed" | "signed" | "completed" | "declined" | "canceled" | "expired" {
  const s = String(doc?.status ?? "").toLowerCase();
  if (s.includes("complete")) return "completed";
  if (s.includes("declin")) return "declined";
  if (s.includes("cancel") || s.includes("void")) return "canceled";
  if (s.includes("expir")) return "expired";
  const rs = doc?.recipients ?? [];
  if (rs.some((r) => r.signed_at || /signed|completed/i.test(r.status ?? ""))) return "signed";
  if (rs.some((r) => r.viewed_at || /viewed/i.test(r.status ?? ""))) return "viewed";
  return "sent";
}
