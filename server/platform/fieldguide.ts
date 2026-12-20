// Field Guide: Wildflower's record of schools, people, board service and governance documents. MyWildflower reads
// and writes it through Field Guide's API for MyWildflower (Field Guide repo: docs/mywildflower-board-api.md), with one
// shared secret. Field Guide stays the record; MyWildflower keeps Field Guide's ids beside its own rows.
//
// Replit Secrets: FIELD_GUIDE_API_URL and WFTLS_MYWILDFLOWER_API_TOKEN. Dedicated staging uses
// FIELD_GUIDE_STAGING_ID and FG_STAGING_MYWILDFLOWER_API_TOKEN instead of the regular token.
import { allowedEmails, FIELD_GUIDE_PATH, isStaging, stagingFieldGuideTarget } from "../staging";

export class FieldGuideError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
  /** Worth trying again later: Field Guide could not be reached, was busy, or failed on its side. */
  get retryable(): boolean { return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500; }
}

type Fetch = typeof fetch;
let fetcher: Fetch = (...args) => fetch(...args);
/** Tests replace the network with a stand-in for Field Guide. */
export function setFieldGuideFetch(f: Fetch | null): void { fetcher = f ?? ((...args) => fetch(...args)); }

interface Connection { edgeToken?: string; base: string; token: string; staging: boolean; instanceId: string | null }
function connection(): Connection | null {
  const regular = process.env.WFTLS_MYWILDFLOWER_API_TOKEN;
  if (isStaging()) {
    const target = stagingFieldGuideTarget();
    if (!target) return null;
    const { origin: base, instanceId } = target;
    const token = instanceId ? process.env.FG_STAGING_MYWILDFLOWER_API_TOKEN : regular;
    const edgeToken = process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN;
    // Never send the private deployment token to an alternate workspace, or in a URL.
    if (edgeToken !== undefined && (!instanceId || base !== "https://field-guide-staging.replit.app" ||
        !/^[!-~]+$/.test(edgeToken) || edgeToken === token || edgeToken === regular)) return null;
    return token ? { base, token, staging: true, instanceId, edgeToken } : null;
  }
  const base = process.env.FIELD_GUIDE_API_URL?.replace(/\/+$/, "");
  return base && regular ? { base, token: regular, staging: false, instanceId: null } : null;
}

export function fieldGuideConfigured(): boolean { return connection() !== null; }

/** Dedicated staging runs the integration API alone, so it has no web pages to link to. */
export function fieldGuideWebOrigin(): string | null {
  if (!isStaging()) return process.env.FIELD_GUIDE_API_URL?.replace(/\/+$/, "") || null;
  const target = stagingFieldGuideTarget();
  return target && !target.instanceId ? target.origin : null;
}

type Method = "GET" | "POST" | "PATCH" | "PUT";
type Options = { body?: unknown; actingFor?: string; idempotencyKey?: string };
// The two seeded schools use a fictional TL. A single explicitly named tester can exercise those
// workflows without copying a personal email to the test database. The local school permission
// checks still apply. Never alias a directory, board, staff or unrelated school request.
function actingAddress(instanceId: string | null, path: string, actor: string): string {
  const tester = process.env.FIELD_GUIDE_STAGING_TESTER_EMAIL?.trim().toLowerCase();
  if (!instanceId || !tester || tester !== actor.trim().toLowerCase() || !allowedEmails().has(tester)) return actor;
  return /^\/schools\/d3e30000-0000-4000-8000-0000000000c[12]\/(?:facilities|facts(?:\/(?:adopt|settle))?|stage)$/.test(path)
    ? "teacher@example.org" : actor;
}

async function request({ base, token, staging, instanceId, edgeToken }: Connection, method: Method, path: string, opts: Options) {
  const url = base + FIELD_GUIDE_PATH + path;
  if (staging && (!path.startsWith("/") || !new URL(url).pathname.startsWith(FIELD_GUIDE_PATH + "/"))) {
    throw new FieldGuideError(503, "invalid_path", "Use the Field Guide integration API.");
  }
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: "application/json" };
  if (edgeToken) {
    headers["x-field-guide-staging-authorization"] = headers.authorization;
    headers.authorization = `Bearer ${edgeToken}`;
  }
  if (instanceId) headers["x-field-guide-staging-id"] = instanceId;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.actingFor) headers["x-acting-for"] = actingAddress(instanceId, path, opts.actingFor);
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetcher(url, {
      ...(staging ? { redirect: "error", cache: "no-store" } : {}),
      method, headers, signal: AbortSignal.timeout(15_000), ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
    });
  } catch (e: any) {
    throw new FieldGuideError(0, "unreachable", `Field Guide could not be reached (${e?.name === "TimeoutError" ? "timed out" : "network error"}).`);
  }
  if (staging && (res.redirected || !/^application\/json(?:\s*;|$)/i.test(res.headers.get("content-type") ?? ""))) {
    throw new FieldGuideError(503, "invalid_response", "The Field Guide test copy did not return a direct JSON response.");
  }
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* checked below */ }
  if (staging && (!body || typeof body !== "object")) {
    throw new FieldGuideError(503, "invalid_response", "The Field Guide test copy returned an invalid response.");
  }
  if (instanceId && (res.status === 401 || body.code === "staging_instance_mismatch")) {
    throw new FieldGuideError(503, "staging_unverified", "The Field Guide test connection changed. Check staging settings.");
  }
  if (!res.ok) throw new FieldGuideError(res.status, body?.code ?? "error", body?.error ?? `Field Guide answered ${res.status}.`, body?.details);
  return body;
}

/** Verify before sending even an email lookup. Never forward the actor or payload in the probe.
 * A failed probe is a service outage, not a refusal by a teacher or a permanent failure of an outbox entry. */
async function verify(target: Connection) {
  if (!target.instanceId) return;
  try {
    const r = await request(target, "GET", "/staging", {});
    if (r.environment === "staging" && r.ready === true && r.instanceId === target.instanceId
      && typeof r.revision === "string" && /^[\da-f]{7,64}$/i.test(r.revision)) return;
  } catch { /* Never include a response from an unverified server. */ }
  throw new FieldGuideError(503, "staging_unverified", "Could not verify the Field Guide test copy. Check its deployment and staging settings.");
}

/** Check before a job claims pending work or consumes any retry attempts. */
export async function fieldGuideJobReady(): Promise<boolean> {
  const target = connection();
  if (!target) return false;
  try { await verify(target); return true; }
  catch { console.warn("[staging] Field Guide job paused. The test copy could not be verified."); return false; }
}

/** Call Field Guide. actingFor is the email of the person making a change; Field Guide records it with the change. */
export async function fieldGuide<T = any>(method: Method, path: string, opts: Options = {}): Promise<T> {
  const target = connection();
  if (!target) throw new FieldGuideError(503, "not_configured", "MyWildflower isn't connected to Field Guide yet.");
  await verify(target);
  return request(target, method, path, opts);
}

export function unreachableNote(shows: string): string {
  return isStaging()
    ? `The Field Guide test copy is unavailable, so ${shows}`
    : `Field Guide couldn't be reached, so ${shows}`;
}
