// Transparent Classroom's API (https://www.transparentclassroom.com/api): read only: MyWildflower never writes
// to TC. A call uses either a school's own API token or Wildflower's network token (TC_API_TOKEN) with
// the TC school's id in X-TransparentClassroomSchoolId. Tests swap fetch with setTcFetch.

export class TcError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const base = () => (process.env.TC_API_BASE_URL?.trim() || "https://www.transparentclassroom.com/api/v1").replace(/\/+$/, "");
export const networkTokenSet = () => !!process.env.TC_API_TOKEN?.trim();

type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any>; text(): Promise<string> }>;
let doFetch: Fetch = (url, init) => fetch(url, init) as any;
export function setTcFetch(f: Fetch | null) { doFetch = f ?? ((url, init) => fetch(url, init) as any); }

export interface Access { token?: string | null; schoolId?: number | null }

export class Tc {
  constructor(private access: Access) {}

  private headers(): Record<string, string> {
    const own = this.access.token?.trim();
    const token = own || process.env.TC_API_TOKEN?.trim();
    if (!token) throw new TcError(503, "Transparent Classroom isn't connected to MyWildflower yet.");
    const h: Record<string, string> = { "X-TransparentClassroomToken": token, Accept: "application/json" };
    if (!own && this.access.schoolId) h["X-TransparentClassroomSchoolId"] = String(this.access.schoolId);
    return h;
  }

  async get<T = any>(path: string, params: Record<string, string | number | boolean | string[] | undefined> = {}): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) v.forEach((x) => qs.append(`${k}[]`, x)); else qs.set(k, String(v));
    }
    const url = `${base()}/${path}${qs.size ? `?${qs}` : ""}`;
    let lastErr: TcError = new TcError(502, "Transparent Classroom couldn't be reached. Try again in a few minutes.");
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((res) => setTimeout(res, 400 * attempt));
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 30_000);
      let r: Awaited<ReturnType<Fetch>>;
      try { r = await doFetch(url, { headers: this.headers(), signal: ctl.signal }); }
      catch (e) { if (e instanceof TcError) throw e; continue; } // network trouble or timeout: try again
      finally { clearTimeout(timer); }
      if (r.ok) return (await r.json()) as T;
      if (r.status === 401 || r.status === 403) throw new TcError(502, "Transparent Classroom refused the API token. It may have been changed or removed.");
      if (r.status === 404) throw new TcError(404, "Transparent Classroom can't find that.");
      if (r.status !== 429 && r.status < 500) throw new TcError(502, `Transparent Classroom said no (${r.status}).`);
      lastErr = new TcError(502, `Transparent Classroom is busy (${r.status}). Try again in a few minutes.`);
    }
    throw lastErr;
  }

  /** Every page of a list (TC pages some lists 50 at a time; a short page is the last). Stops at 40 pages. */
  async all<T = any>(path: string, params: Record<string, any> = {}): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 40; page++) {
      const rows = await this.get<T[]>(path, { ...params, page, per_page: 100 });
      if (!Array.isArray(rows)) break;
      out.push(...rows);
      if (rows.length < 100) break;
    }
    return out;
  }
}

/** Run fn over items, a few at a time. */
export async function eachLimited<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}
