// Gusto, read through Gusto's App Integrations API (Dec 14 2026). A school that runs payroll in Gusto connects it with
// Gusto's sign-in (OAuth 2.0); MyWildflower then reads the payrolls run this fiscal year (what each cost the school:
// gross pay, employer taxes, benefits), the next payday, and how many people are on payroll. Nothing is written to
// Gusto. Recording payroll in QuickBooks stays with Gusto's own QuickBooks sync.
//
// Settings (Replit Secrets): GUSTO_CLIENT_ID, GUSTO_CLIENT_SECRET, GUSTO_ENVIRONMENT (demo | production; demo when
// unset). The redirect URI registered in Gusto's developer portal is <APP_BASE_URL>/api/finance/gusto/callback. The app
// needs the read scopes for companies, employees and payrolls.

export const CALLBACK_PATH = "/api/finance/gusto/callback";
// Gusto answers with the version the app is pinned to in its developer portal when no version header is sent. Set
// GUSTO_API_VERSION (for example 2026-02-01) only to ask for a different one.
const apiVersion = () => process.env.GUSTO_API_VERSION?.trim() || null;

export interface GustoConfig { clientId: string; clientSecret: string; environment: "demo" | "production"; base: string }

export function gustoConfig(env: NodeJS.ProcessEnv = process.env): GustoConfig | null {
  const clientId = env.GUSTO_CLIENT_ID?.trim(), clientSecret = env.GUSTO_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const environment = env.GUSTO_ENVIRONMENT?.trim().toLowerCase() === "production" ? "production" : "demo";
  return { clientId, clientSecret, environment, base: environment === "production" ? "https://api.gusto.com" : "https://api.gusto-demo.com" };
}

export function authorizeUrl(c: GustoConfig, redirectUri: string, state: string): string {
  const u = new URL(`${c.base}/oauth/authorize`);
  u.searchParams.set("client_id", c.clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("state", state);
  return u.toString();
}

export interface Tokens { access_token: string; refresh_token: string; accessExpiresAt: Date }

export class GustoError extends Error {
  constructor(public status: number, message: string, public reconnect = false) { super(message); }
}

type Fetch = typeof fetch;

async function tokenCall(c: GustoConfig, body: Record<string, string>, f: Fetch): Promise<Tokens> {
  const res = await f(`${c.base}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: c.clientId, client_secret: c.clientSecret, ...body }),
  });
  const out: any = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) {
    throw new GustoError(res.status || 502, `Gusto sign-in failed (${out.error || res.status})`, out.error === "invalid_grant");
  }
  return { access_token: out.access_token, refresh_token: out.refresh_token, accessExpiresAt: new Date(Date.now() + (Number(out.expires_in) || 7200) * 1000) };
}

export const exchangeCode = (c: GustoConfig, code: string, redirectUri: string, f: Fetch = fetch) =>
  tokenCall(c, { grant_type: "authorization_code", code, redirect_uri: redirectUri }, f);

/** Gusto's refresh tokens work once: the new pair must be saved before anything else. */
export const refreshTokens = (c: GustoConfig, refreshToken: string, redirectUri: string, f: Fetch = fetch) =>
  tokenCall(c, { grant_type: "refresh_token", refresh_token: refreshToken, redirect_uri: redirectUri }, f);

export function gustoClient(c: GustoConfig, accessToken: string, f: Fetch = fetch) {
  const get = async (path: string, params: Record<string, string> = {}): Promise<any> => {
    const u = new URL(`${c.base}/${path}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const res = await f(u.toString(), { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json", ...(apiVersion() ? { "X-Gusto-API-Version": apiVersion()! } : {}) } });
    if (res.status === 401) throw new GustoError(401, "Gusto sign-in has expired");
    const body: any = await res.json().catch(() => null);
    if (!res.ok) throw new GustoError(res.status, `Gusto refused the request: ${body?.errors?.[0]?.message ?? body?.message ?? `HTTP ${res.status}`}`);
    return body;
  };
  /** Every page of a list (page/per), up to max items. */
  const all = async (path: string, params: Record<string, string>, max = 1000): Promise<any[]> => {
    const out: any[] = [];
    for (let page = 1; out.length < max; page++) {
      const rows = await get(path, { ...params, page: String(page), per: "100" });
      if (!Array.isArray(rows) || !rows.length) break;
      out.push(...rows);
      if (rows.length < 100) break;
    }
    return out.slice(0, max);
  };
  return { get, all };
}
export type GustoClient = ReturnType<typeof gustoClient>;

/** The company this sign-in is for (Gusto ties each token to one company). */
export async function companyOf(g: GustoClient): Promise<{ uuid: string; name: string | null }> {
  const info = await g.get("v1/token_info");
  const uuid = info?.resource?.type === "Company" ? info.resource.uuid : null;
  if (!uuid) throw new GustoError(400, "That Gusto sign-in isn't for a company.");
  let name: string | null = null;
  try { const co = await g.get(`v1/companies/${uuid}`); name = co?.trade_name || co?.name || null; } catch { /* named later */ }
  return { uuid, name };
}

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round = (n: number) => Math.round(n * 100) / 100;

export interface GustoSnapshot {
  company: { name: string | null; environment: string };
  asOf: string;
  people: number;
  payrolls: Array<{ checkDate: string; periodStart: string | null; periodEnd: string | null; gross: number; employerTaxes: number; benefits: number; cost: number; offCycle: boolean }>;
  ytd: { gross: number; employerTaxes: number; benefits: number; cost: number };
  next: { checkDate: string; deadline: string | null; periodEnd: string | null } | null;
}

/** Read what the finance pages need, from the start of the fiscal year (YYYY-MM-DD) to today. */
export async function readSnapshot(g: GustoClient, companyUuid: string, opts: { since: string; today: string; environment: string; name: string | null }): Promise<GustoSnapshot> {
  const co = `v1/companies/${encodeURIComponent(companyUuid)}`;
  const [done, upcoming, employees] = await Promise.all([
    g.all(`${co}/payrolls`, { processing_statuses: "processed", include: "totals", include_off_cycle: "true", start_date: opts.since, end_date: opts.today, date_filter_by: "check_date", sort_order: "asc" }),
    g.all(`${co}/payrolls`, { processing_statuses: "unprocessed", sort_order: "asc" }, 50),
    g.all(`${co}/employees`, { terminated: "false" }, 2000),
  ]);
  const payrolls = done.map((p: any) => {
    const t = p.totals ?? {};
    const gross = num(t.gross_pay), employerTaxes = num(t.employer_taxes), benefits = num(t.benefits);
    // what the school paid out for it: Gusto's debit from the bank when known, else pay + taxes + benefits
    const cost = num(t.company_debit) || gross + employerTaxes + benefits;
    return {
      checkDate: String(p.check_date ?? ""), periodStart: p.pay_period?.start_date ?? null, periodEnd: p.pay_period?.end_date ?? null,
      gross: round(gross), employerTaxes: round(employerTaxes), benefits: round(benefits), cost: round(cost), offCycle: !!p.off_cycle,
    };
  }).filter((p: any) => p.checkDate);
  const sum = (k: "gross" | "employerTaxes" | "benefits" | "cost") => round(payrolls.reduce((n: number, p: any) => n + p[k], 0));
  const next = upcoming.map((p: any) => ({ checkDate: String(p.check_date ?? ""), deadline: p.payroll_deadline ? String(p.payroll_deadline).slice(0, 10) : null, periodEnd: p.pay_period?.end_date ?? null }))
    .filter((p: any) => p.checkDate && p.checkDate >= opts.today)
    .sort((a: any, b: any) => a.checkDate.localeCompare(b.checkDate))[0] ?? null;
  return {
    company: { name: opts.name, environment: opts.environment },
    asOf: opts.today,
    people: employees.length,
    payrolls,
    ytd: { gross: sum("gross"), employerTaxes: sum("employerTaxes"), benefits: sum("benefits"), cost: sum("cost") },
    next,
  };
}
