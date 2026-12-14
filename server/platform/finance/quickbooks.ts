// QuickBooks Online, read through Intuit's Accounting API (Dec 14 2026). A school keeps its own QuickBooks company and
// connects it here with Intuit's sign-in (OAuth 2.0); MyWildflower then reads its numbers for the finance pages: cash in
// the bank, income and expenses month by month, bills to pay, unpaid invoices, recent deposits, loan balances and the
// transactions still waiting for a category. Nothing is written to QuickBooks: categorizing transactions belongs in the
// teacher leader's own Claude (with the QuickBooks connector), not in the app.
//
// Settings (Replit Secrets): QBO_CLIENT_ID, QBO_CLIENT_SECRET, QBO_ENVIRONMENT (sandbox | production; sandbox when
// unset) and FINANCE_TOKEN_KEY (finance/secrets.ts). The redirect URI registered with Intuit is
// <APP_BASE_URL>/api/finance/quickbooks/callback.

export const SCOPE = "com.intuit.quickbooks.accounting";
export const AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2";
export const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
export const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const MINOR_VERSION = "75"; // Intuit retired minor versions below 75 in 2025
export const CALLBACK_PATH = "/api/finance/quickbooks/callback";

export interface QboConfig { clientId: string; clientSecret: string; environment: "sandbox" | "production"; apiBase: string }

export function qboConfig(env: NodeJS.ProcessEnv = process.env): QboConfig | null {
  const clientId = env.QBO_CLIENT_ID?.trim(), clientSecret = env.QBO_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const environment = env.QBO_ENVIRONMENT?.trim().toLowerCase() === "production" ? "production" : "sandbox";
  return {
    clientId, clientSecret, environment,
    apiBase: environment === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com",
  };
}

export function authorizeUrl(c: QboConfig, redirectUri: string, state: string): string {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set("client_id", c.clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", SCOPE);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  return u.toString();
}

export interface Tokens { access_token: string; refresh_token: string; accessExpiresAt: Date; refreshExpiresAt: Date | null }

export class QboError extends Error {
  constructor(public status: number, message: string, public reconnect = false) { super(message); }
}

type Fetch = typeof fetch;

async function tokenCall(c: QboConfig, form: Record<string, string>, f: Fetch): Promise<Tokens> {
  const res = await f(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form).toString(),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    // invalid_grant: the sign-in was revoked, expired or already used. Only connecting again fixes it.
    const reconnect = body.error === "invalid_grant";
    throw new QboError(res.status || 502, `QuickBooks sign-in failed (${body.error || res.status})`, reconnect);
  }
  const now = Date.now();
  return {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    accessExpiresAt: new Date(now + (Number(body.expires_in) || 3600) * 1000),
    refreshExpiresAt: body.x_refresh_token_expires_in ? new Date(now + Number(body.x_refresh_token_expires_in) * 1000) : null,
  };
}

export const exchangeCode = (c: QboConfig, code: string, redirectUri: string, f: Fetch = fetch) =>
  tokenCall(c, { grant_type: "authorization_code", code, redirect_uri: redirectUri }, f);

/** Intuit hands back a new refresh token on every refresh; always keep the newest one. */
export const refreshTokens = (c: QboConfig, refreshToken: string, f: Fetch = fetch) =>
  tokenCall(c, { grant_type: "refresh_token", refresh_token: refreshToken }, f);

export async function revoke(c: QboConfig, token: string, f: Fetch = fetch): Promise<void> {
  await f(REVOKE_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ token }),
  }).catch(() => undefined); // best effort: the connection is removed here either way
}

/** A reader for one company. get() is a GET under /v3/company/<realm>/ with the minor version added. */
export function qboClient(c: QboConfig, realmId: string, accessToken: string, f: Fetch = fetch) {
  const base = `${c.apiBase}/v3/company/${encodeURIComponent(realmId)}`;
  const get = async (path: string, params: Record<string, string> = {}): Promise<any> => {
    const u = new URL(`${base}/${path}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set("minorversion", MINOR_VERSION);
    const res = await f(u.toString(), { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } });
    if (res.status === 401) throw new QboError(401, "QuickBooks sign-in has expired");
    const body: any = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = body?.Fault?.Error?.[0]?.Message || body?.fault?.error?.[0]?.message || `HTTP ${res.status}`;
      throw new QboError(res.status, `QuickBooks refused the request: ${detail}`);
    }
    return body;
  };
  return {
    get,
    query: async (sql: string): Promise<any[]> => {
      const r = await get("query", { query: sql });
      const qr = r?.QueryResponse ?? {};
      const key = Object.keys(qr).find((k) => Array.isArray(qr[k]));
      return key ? qr[key] : [];
    },
    report: (name: string, params: Record<string, string>) => get(`reports/${name}`, params),
  };
}
export type QboClient = ReturnType<typeof qboClient>;

/* ---------- reading reports ---------- */

const num = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round = (n: number) => Math.round(n * 100) / 100;

export interface ReportColumn { title: string; type: string; start?: string; end?: string }
export interface ReportLine { name: string; id?: string; values: number[]; path: string[] }
export interface ReportSection { group: string; path: string[]; total: number[] }

/** Columns, data lines (with the sections they sit in) and section totals of a QuickBooks report. */
export function readReport(report: any): { columns: ReportColumn[]; lines: ReportLine[]; sections: ReportSection[] } {
  const columns: ReportColumn[] = (report?.Columns?.Column ?? []).map((c: any) => {
    const meta = Object.fromEntries((c.MetaData ?? []).map((m: any) => [m.Name, m.Value]));
    return { title: c.ColTitle ?? "", type: c.ColType ?? "", start: meta.StartDate, end: meta.EndDate };
  });
  const lines: ReportLine[] = [];
  const sections: ReportSection[] = [];
  const walk = (rows: any[], path: string[]) => {
    for (const r of rows ?? []) {
      if (r.ColData) {
        const [first, ...rest] = r.ColData;
        lines.push({ name: first?.value ?? "", id: first?.id, values: rest.map((c: any) => num(c.value)), path });
        continue;
      }
      const title = r.Header?.ColData?.[0]?.value ?? r.group ?? "";
      const here = title ? [...path, title] : path;
      if (r.Rows?.Row) walk(r.Rows.Row, here);
      if (r.Summary?.ColData) {
        const [, ...rest] = r.Summary.ColData;
        sections.push({ group: r.group ?? title, path: here, total: rest.map((c: any) => num(c.value)) });
      }
    }
  };
  walk(report?.Rows?.Row ?? [], []);
  return { columns, lines, sections };
}

/** The rows of a list report (GeneralLedger, TransactionList) as objects keyed by column title. */
export function reportRecords(report: any): Array<Record<string, string> & { _section: string }> {
  const titles: string[] = (report?.Columns?.Column ?? []).map((c: any) => c.ColTitle ?? "");
  const out: Array<Record<string, string> & { _section: string }> = [];
  const walk = (rows: any[], section: string) => {
    for (const r of rows ?? []) {
      if (r.ColData) {
        const rec: Record<string, string> = {};
        r.ColData.forEach((c: any, i: number) => { rec[titles[i] || `col${i}`] = c.value ?? ""; });
        out.push({ ...rec, _section: section });
      } else if (r.Rows?.Row) {
        walk(r.Rows.Row, r.Header?.ColData?.[0]?.value ?? section);
      }
    }
  };
  walk(report?.Rows?.Row ?? [], "");
  return out;
}

/* ---------- the snapshot the finance pages show ---------- */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (y: number, m0: number, d: number) => `${y}-${String(m0 + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const monthIndex = (isoDate: string) => { const [y, m] = isoDate.split("-").map(Number); return y * 12 + (m - 1); };

/** The fiscal year that holds today, for a year ending in fyEndMonth (1-12), counted as year * 12 + month index. */
export function fiscalYear(fyEndMonth: number, today: string) {
  const now = monthIndex(today);
  let end = Math.floor(now / 12) * 12 + (fyEndMonth - 1);
  if (end < now) end += 12;
  const start = end - 11;
  const sy = Math.floor(start / 12), ey = Math.floor(end / 12);
  return {
    start, end, now,
    startDate: iso(sy, start % 12, 1),
    // the plan's fiscal_year is the calendar year the fiscal year starts in (2026 is 2026-27)
    planYear: sy,
    label: sy === ey ? `${ey}` : `${sy}-${String(ey % 100).padStart(2, "0")}`,
  };
}

const UNCATEGORIZED = /^(uncategori[sz]ed (expense|income|asset)|ask my accountant)$/i;
const LOAN_SUBTYPES = new Set(["LoanPayable", "LineOfCredit", "NotesPayable", "ShareholderNotesPayable", "OtherLongTermLiabilities"]);

export interface QboSnapshot {
  company: { name: string | null; environment: string };
  asOf: string;
  fiscal: { label: string; start: number; end: number; startDate: string; planYear: number };
  cash: { total: number; accounts: Array<{ id: string; name: string; balance: number }> };
  months: Array<{ key: number; label: string; year: number; income: number; expenses: number; net: number; cashEnd: number | null }>;
  month: { label: string; income: number; expenses: number };
  ytd: { income: number; expenses: number; lines: Array<{ name: string; kind: "income" | "expense"; amount: number }> };
  bills: Array<{ id: string; vendor: string; what: string; due: string | null; amount: number; overdue: boolean }>;
  unpaidInvoices: Array<{ id: string; customer: string; number: string | null; due: string | null; amount: number; daysLate: number }>;
  deposits: Array<{ id: string; date: string; what: string; amount: number }>;
  loans: Array<{ id: string; name: string; balance: number; kind: string }>;
  uncategorized: Array<{ date: string; what: string; type: string; amount: number; account: string }>;
}

const INCOME_GROUPS = new Set(["Income", "OtherIncome"]);
const EXPENSE_GROUPS = new Set(["COGS", "Expenses", "OtherExpenses"]);

/** Read what the finance pages need from one QuickBooks company. today is YYYY-MM-DD in the school's time. */
export async function readSnapshot(qb: QboClient, opts: { fyEndMonth: number; today: string; environment: string; companyName?: string | null }): Promise<QboSnapshot> {
  const fy = fiscalYear(opts.fyEndMonth, opts.today);
  const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

  const [banks, liabilities, pl, bs, bills, invoices, deposits, accounts] = await Promise.all([
    qb.query("SELECT * FROM Account WHERE AccountType = 'Bank' AND Active = true MAXRESULTS 100"),
    qb.query("SELECT * FROM Account WHERE AccountType IN ('Long Term Liability', 'Other Current Liability') AND Active = true MAXRESULTS 200"),
    qb.report("ProfitAndLoss", { start_date: fy.startDate, end_date: opts.today, summarize_column_by: "Month" }),
    qb.report("BalanceSheet", { start_date: fy.startDate, end_date: opts.today, summarize_column_by: "Month" }),
    qb.query("SELECT * FROM Bill WHERE Balance > '0' ORDERBY DueDate MAXRESULTS 100"),
    qb.query("SELECT * FROM Invoice WHERE Balance > '0' ORDERBY DueDate MAXRESULTS 200"),
    qb.query("SELECT * FROM Deposit ORDERBY TxnDate DESC MAXRESULTS 8"),
    qb.query("SELECT * FROM Account WHERE Active = true MAXRESULTS 1000"),
  ]);

  // Cash: every active bank account's balance.
  const cashAccounts = banks.map((a: any) => ({ id: String(a.Id), name: String(a.Name ?? "Bank account"), balance: round(num(a.CurrentBalance)) }));

  // Income and expenses by month, from the Profit and Loss (the company's own basis).
  const p = readReport(pl);
  const monthCols = p.columns.map((c, i) => ({ ...c, i: i - 1 })).filter((c) => c.i >= 0 && c.start && c.title.toLowerCase() !== "total");
  const totalCol = p.columns.length - 2; // the last column after the label is the total
  const sum = (groups: Set<string>, col: number) =>
    p.sections.filter((s) => groups.has(s.group)).reduce((n, s) => n + (s.total[col] ?? 0), 0);

  // Cash at each month end, from the Balance Sheet's bank accounts total.
  const b = readReport(bs);
  const bankTotal = b.sections.find((s) => s.group === "BankAccounts")?.total ?? [];
  const bsMonth = new Map<number, number>();
  b.columns.slice(1).forEach((c, i) => { if (c.start) bsMonth.set(monthIndex(c.start), bankTotal[i] ?? 0); });

  const months = monthCols.map((c) => {
    const key = monthIndex(c.start!);
    const income = round(sum(INCOME_GROUPS, c.i)), expenses = round(sum(EXPENSE_GROUPS, c.i));
    return { key, label: MONTHS[key % 12], year: Math.floor(key / 12), income, expenses, net: round(income - expenses), cashEnd: bsMonth.has(key) ? round(bsMonth.get(key)!) : null };
  });
  const thisMonth = months.find((m) => m.key === fy.now);

  // Year-to-date lines: each income and expense account's total.
  const lines = p.lines
    .filter((l) => l.path.length && (INCOME_GROUPS.has(groupOf(p.sections, l.path)) || EXPENSE_GROUPS.has(groupOf(p.sections, l.path))))
    .map((l) => ({ name: l.name, kind: (INCOME_GROUPS.has(groupOf(p.sections, l.path)) ? "income" : "expense") as "income" | "expense", amount: round(l.values[totalCol] ?? 0) }))
    .filter((l) => l.amount !== 0);

  // Transactions still sitting in an "uncategorized" account this fiscal year.
  const unc = uncategorizedAccounts(accounts);
  let uncategorized: QboSnapshot["uncategorized"] = [];
  if (unc.length) {
    const gl = await qb.report("GeneralLedger", { start_date: fy.startDate, end_date: opts.today, account: unc.map((a) => a.id).join(",") });
    uncategorized = reportRecords(gl)
      .filter((r) => r.Date && /^\d{4}-\d{2}-\d{2}$/.test(r.Date))
      .map((r) => ({
        date: r.Date, type: r["Transaction Type"] ?? "",
        what: [r.Name, r["Memo/Description"]].filter(Boolean).join(" · ") || r["Transaction Type"] || "Transaction",
        amount: round(num(r.Amount)), account: r._section || "Uncategorized",
      }))
      .sort((x, y) => y.date.localeCompare(x.date))
      .slice(0, 100);
  }

  return {
    company: { name: opts.companyName ?? null, environment: opts.environment },
    asOf: opts.today,
    fiscal: { label: fy.label, start: fy.start, end: fy.end, startDate: fy.startDate, planYear: fy.planYear },
    cash: { total: round(cashAccounts.reduce((n: number, a: { balance: number }) => n + a.balance, 0)), accounts: cashAccounts },
    months,
    month: { label: `${MONTHS[fy.now % 12]} so far`, income: thisMonth?.income ?? 0, expenses: thisMonth?.expenses ?? 0 },
    ytd: { income: round(sum(INCOME_GROUPS, totalCol)), expenses: round(sum(EXPENSE_GROUPS, totalCol)), lines },
    bills: bills.map((x: any) => ({
      id: String(x.Id), vendor: x.VendorRef?.name ?? "Vendor",
      what: x.PrivateNote || x.Line?.find((l: any) => l.Description)?.Description || x.DocNumber || "Bill",
      due: x.DueDate ?? null, amount: round(num(x.Balance)), overdue: !!x.DueDate && x.DueDate < opts.today,
    })),
    unpaidInvoices: invoices.map((x: any) => ({
      id: String(x.Id), customer: x.CustomerRef?.name ?? "Customer", number: x.DocNumber ?? null, due: x.DueDate ?? null,
      amount: round(num(x.Balance)), daysLate: x.DueDate && x.DueDate < opts.today ? daysBetween(x.DueDate, opts.today) : 0,
    })),
    deposits: deposits.map((x: any) => ({
      id: String(x.Id), date: x.TxnDate ?? "", amount: round(num(x.TotalAmt)),
      what: x.PrivateNote || x.Line?.map((l: any) => l.DepositLineDetail?.Entity?.name || l.Description).filter(Boolean)[0] || "Deposit",
    })),
    loans: liabilities
      .filter((a: any) => num(a.CurrentBalance) !== 0 && (a.AccountType === "Long Term Liability" || LOAN_SUBTYPES.has(a.AccountSubType) || /loan|note|line of credit|mortgage/i.test(a.Name ?? "")))
      .map((a: any) => ({ id: String(a.Id), name: String(a.Name), balance: round(Math.abs(num(a.CurrentBalance))), kind: String(a.AccountSubType ?? a.AccountType ?? "") })),
    uncategorized,
  };
}

/** The top-level group (Income, Expenses, ...) a report line sits in. */
function groupOf(sections: ReportSection[], path: string[]): string {
  const top = sections.find((s) => s.path.length === 1 && s.path[0] === path[0]);
  return top?.group ?? path[0];
}

function uncategorizedAccounts(accounts: any[]): Array<{ id: string; name: string }> {
  return accounts.filter((a) => UNCATEGORIZED.test(String(a.Name ?? "").trim())).map((a) => ({ id: String(a.Id), name: String(a.Name) }));
}

export async function companyName(qb: QboClient, realmId: string): Promise<string | null> {
  try {
    const r = await qb.get(`companyinfo/${encodeURIComponent(realmId)}`);
    return r?.CompanyInfo?.CompanyName ?? null;
  } catch { return null; }
}
