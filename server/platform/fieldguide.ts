// Field Guide: Wildflower's record of schools, people, board service and governance documents. MyWildflower reads
// and writes it through Field Guide's API for MyWildflower (Field Guide repo: docs/mywildflower-board-api.md), with one
// shared secret. Field Guide stays the record; MyWildflower keeps Field Guide's ids beside its own rows.
//
// Settings (Replit Secrets):
//   FIELD_GUIDE_API_URL             Field Guide's address, e.g. https://wftls.replit.app
//   WFTLS_MYWILDFLOWER_API_TOKEN    the same secret Field Guide has under that name
import { isStaging } from "../staging";

export class FieldGuideError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
  /** Worth trying again later: Field Guide could not be reached, was busy, or failed on its side. */
  get retryable(): boolean { return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500; }
}

type Fetch = typeof fetch;
let fetcher: Fetch = (...args) => fetch(...args);
/** Tests replace the network with a stand-in for Field Guide. */
export function setFieldGuideFetch(f: Fetch | null): void { fetcher = f ?? ((...args) => fetch(...args)); }

export function fieldGuideConfigured(): boolean {
  return !!(process.env.FIELD_GUIDE_API_URL && process.env.WFTLS_MYWILDFLOWER_API_TOKEN);
}

/** Call Field Guide. actingFor is the email of the person making a change; Field Guide records it with the change. */
export async function fieldGuide<T = any>(method: "GET" | "POST" | "PATCH" | "PUT", path: string, opts: { body?: unknown; actingFor?: string; idempotencyKey?: string } = {}): Promise<T> {
  const base = process.env.FIELD_GUIDE_API_URL?.replace(/\/+$/, "");
  const token = process.env.WFTLS_MYWILDFLOWER_API_TOKEN;
  if (!base || !token) throw new FieldGuideError(503, "not_configured", "MyWildflower isn't connected to Field Guide yet.");
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: "application/json" };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.actingFor) headers["x-acting-for"] = opts.actingFor;
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetcher(`${base}/api/integrations/mywildflower/v1${path}`, {
      method, headers, signal: AbortSignal.timeout(15_000), ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
    });
  } catch (e: any) {
    throw new FieldGuideError(0, "unreachable", `Field Guide could not be reached (${e?.name === "TimeoutError" ? "timed out" : "network error"}).`);
  }
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new FieldGuideError(res.status, body?.code ?? "error", body?.error ?? `Field Guide answered ${res.status}.`, body?.details);
  return body as T;
}

/** What to say when Field Guide doesn't answer a read. Staging's Field Guide is the Field Guide development
 *  workspace, which goes to sleep when no one has it open, so there it says that instead. */
export function unreachableNote(shows: string): string {
  return isStaging()
    ? `Staging's test copy of Field Guide is asleep, so ${shows} Ask for it to be woken.`
    : `Field Guide couldn't be reached, so ${shows}`;
}
