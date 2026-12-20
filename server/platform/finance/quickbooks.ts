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

// School-local evidence only. A split bill is not a vote for any single category.
export function expenseHistory(name: string, date: string, section: string, bills: any[], accounts: any[]) {
  const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  if (!name?.trim() || !/^uncategori[sz]ed expense$/i.test(section)) return [];
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  let total = 0;
  for (const bill of bills) {
    if (!bill.Id || seen.has(bill.Id) || !/^\d{4}-\d{2}-\d{2}$/.test(bill.TxnDate) ||
        bill.TxnDate >= date || normalize(bill.VendorRef?.name || "") !== normalize(name) ||
        bill.Line?.length !== 1) continue;
    const id = bill.Line[0]?.AccountBasedExpenseLineDetail?.AccountRef?.value;
    const a = id && accounts.find(a => a.Id === id && a.AccountType === "Expense" && a.Active !== false);
    if (!a?.Name || UNCATEGORIZED.test(a.Name) || /payroll|salary|wages|benefits/i.test(a.Name + " " + a.AccountSubType)) continue;
    seen.add(bill.Id);
    const category = a.FullyQualifiedName || a.Name;
    counts.set(category, (counts.get(category) ?? 0) + 1);
    total++;
  }
  return Array.from(counts, ([category, count]) => ({ category, count, total, rule: "open-bills-v1" }))
    .sort((a,b) => b.count - a.count || a.category.localeCompare(b.category, "en")).slice(0,2);
}

const UNCATEGORIZED = /^(uncategori[sz]ed (expense|income|asset)|ask my accountant)$/i;
const LOAN_SUBTYPES = new Set(["LoanPayable", "LineOfCredit", "NotesPayable", "ShareholderNotesPayable", "OtherLongTermLiabilities"]);

export type QboBasis = "Accrual" | "Cash" | null;
type Amount = number | null;

/** Closed calendar months only. Keep this list explicit. No account titles,
 * people, invoices, bank account IDs, memos or transaction details. */
export interface QboBoardMonth {
  month: string; // YYYY-MM
  endDate: string;
  basis: QboBasis;
  balanceBasis: QboBasis;
  income: Amount;
  expenses: Amount;
  net: Amount;
  studentEarnings: Amount;
  fundraising: Amount;
  facilities: Amount;
  cashEnd: Amount;
  receivables: Amount;
  accountsPayable: Amount;
  creditCards: Amount;
  payables: Amount; // accounts payable including credit cards
  loans: Amount;
  assets: Amount;
  liabilities: Amount;
  equity: Amount;
  currentAssets: Amount;
  currentLiabilities: Amount;
}

function reportBasis(report: any): QboBasis {
  const basis = String(report?.Header?.ReportBasis ?? "").trim().toLowerCase();
  return basis === "accrual" ? "Accrual" : basis === "cash" ? "Cash" : null;
}

// The live Finance view treats empty cells as zero. A board update must show
// the difference between a reported zero, a missing cell and an omitted line.
function boardAmount(value: unknown): Amount {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const raw = String(value ?? "").trim();
  const text = raw.startsWith("(") && raw.endsWith(")") ? "-" + raw.slice(1, -1) : raw;
  if (!/^[+-]?\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return null;
  const result = Number(text.replace(/[$,]/g, ""));
  return Number.isFinite(result) ? result : null;
}

function sumReported(values: Amount[]): Amount {
  if (!values.length || values.includes(null)) return null;
  const sum = round(values.reduce<number>((n, v) => n + (v ?? 0), 0));
  return Number.isFinite(sum) ? sum || 0 : null;
}

function fullMonthColumns(report: any, asOf: string, balance: boolean) {
  const positions = new Map<string, number>();
  const duplicates = new Set<string>();
  const columns = report?.Columns?.Column;
  if (!Array.isArray(columns)) return positions;
  const options = report?.Header?.Option;
  if (Array.isArray(options) && options.some(o => o?.Name === "NoReportData" && String(o.Value).toLowerCase() === "true")) return positions;
  for (const [index, column] of columns.entries()) {
    if (!index || !Array.isArray(column?.MetaData)) continue;
    const meta = (key: string) => column.MetaData.find((m: any) => m?.Name === key)?.Value;
    if (/^\s*(?:grand\s+)?total\b/i.test(column.ColTitle ?? "") || /^total$/i.test(meta("ColKey") ?? "")) continue;
    if (column.ColType && column.ColType !== "Money") continue;
    const start = meta("StartDate"), end = meta("EndDate");
    if (typeof end !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end >= asOf) continue;
    const [year, month, day] = end.split("-").map(Number);
    if (!month || month > 12 || day !== new Date(Date.UTC(year, month, 0)).getUTCDate()) continue;
    // P&L reports activity over an interval. A balance sheet is a point in
    // time and some versions use the same start date for every column.
    if (!balance && start !== end.slice(0, 7) + "-01") continue;
    if (balance && start && start > end) continue;
    const header = report.Header;
    if (header?.EndPeriod && header.EndPeriod < end) continue;
    if (header?.StartPeriod && header.StartPeriod > (balance ? end : start)) continue;
    if (positions.has(end)) duplicates.add(end);
    positions.set(end, index);
  }
  // Class/location splits can repeat dates. Never guess which column is the school.
  for (const end of duplicates) positions.delete(end);
  return positions;
}

const LOAN_ACCOUNTS = new Set(["LoanPayable", "LineOfCredit", "NotesPayable", "ShareholderNotesPayable",
  "MortgagePayable", "LoanFromOfficers", "LoanUnderOtherCurrentLiability"]);
const ACADEMIC = /\b(?:tuition|student fees?|school fees?|(?:child ?care|day ?care|preschool|after ?care|before ?care|extended day|summer school|summer program|after school|before school) (?:fees?|income|revenue|subsid(?:y|ies)|vouchers?)|(?:student|school|child ?care) vouchers?|ccap|ppr|per (?:pupil|student) (?:funding|income|revenue|aid)|after ?care|before ?care)\b/;
const GIVING = /\b(?:fund ?raising|philanthropy|donations?|contributions?|annual (?:fund|giving)|charitable gifts?|gifts? received|individual gifts?)\b/;
const EXCLUDED = /\b(?:grants?|reimburs\w*|refunds?|deposits?|prepaid|deferred|unearned|unapplied|interest)\b/;
const BUILDING = /\b(?:facilit(?:y|ies)|occupancy|rent|building (?:lease|maintenance|repairs?)|utilities|janitorial|renovations?|common area maintenance)\b/;
const DEBT = /\b(?:loans?|mortgages?|notes? payable|lines? of credit)\b/;
const label = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const groupKey = (v: unknown) => label(v).replace(/ /g, "");

/** Read one physical column at a time, using section summaries for statement
 * totals and only detail rows for the narrower school-specific categories. */
function statementColumn(report: any, index: number | undefined, loanIds: Set<string>) {
  const totals = new Map<string, Amount>();
  const students: Amount[] = [], gifts: Amount[] = [], space: Amount[] = [], debt: Amount[] = [];
  const walk = (rows: any[], groups: string[], path: string[]) => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (Array.isArray(row?.ColData)) {
        const title = label(row.ColData[0]?.value);
        const value = boardAmount(row.ColData[index!]?.value);
        const account = [...path, title].join(" ");
        if (groups.includes("income") || groups.includes("otherincome")) {
          if (!EXCLUDED.test(account)) {
            if (GIVING.test(account)) gifts.push(value);
            else if (ACADEMIC.test(account)) students.push(value);
          }
        } else if (groups.includes("expenses") || groups.includes("otherexpenses") || groups.includes("cogs") || groups.includes("costofgoodssold")) {
          if (BUILDING.test(account) && !/\b(?:equipment|vehicle|auto|car|truck|copier|computer|instrument|reimburs\w*)\b/.test(account)) space.push(value);
        } else if (groups.some(g => ["liabilities", "totalliabilities", "currentliabilities", "longtermliabilities", "othercurrentliabilities"].includes(g))) {
          const loan = loanIds.has(String(row.ColData[0]?.id ?? "")) || DEBT.test(title);
          if (loan && !/\b(?:interest|fees?|receivable|prepaid)\b/.test(account)) debt.push(value);
        }
        continue;
      }
      const title = row?.Header?.ColData?.[0]?.value;
      // A custom account may have the same display name as a statement
      // heading. Only machine groups can define statement totals.
      const key = groupKey(row?.group);
      if (key && Array.isArray(row?.Summary?.ColData)) {
        // Ambiguous repeated statement headings do not represent one total.
        totals.set(key, totals.has(key) ? null : boardAmount(row.Summary.ColData[index!]?.value));
      }
      walk(row?.Rows?.Row, [...groups, key], [...path, label(title)]);
    }
  };
  if (index != null && reportBasis(report) === "Accrual") walk(report?.Rows?.Row, [], []);
  const sum = (...keys: string[]) => sumReported(keys.filter(k => totals.has(k)).map(k => totals.get(k)!));
  const one = (...aliases: string[]) => {
    const key = aliases.find(k => totals.has(k));
    return key ? totals.get(key) ?? null : null;
  };
  return { totals, sum, one, studentEarnings: sumReported(students), fundraising: sumReported(gifts),
    facilities: sumReported(space), loans: sumReported(debt) };
}

/** Join by the actual month-end date. Never infer a historical amount from
 * today's account balances, the position of a report column or a YTD total. */
export function readBoardMonths(pl: any, bs: any, asOf: string, accounts: any[] = []): QboBoardMonth[] {
  const profit = fullMonthColumns(pl, asOf, false);
  const balances = fullMonthColumns(bs, asOf, true);
  const loanIds = new Set(accounts.filter(a => a?.Id != null && LOAN_ACCOUNTS.has(a.AccountSubType)).map(a => String(a.Id)));
  const dates = new Set([...profit.keys(), ...balances.keys()]);
  return [...dates].sort().map(endDate => {
    const p = statementColumn(pl, profit.get(endDate), loanIds);
    const b = statementColumn(bs, balances.get(endDate), loanIds);
    const income = p.sum("income", "otherincome");
    const expenses = p.sum("expenses", "cogs", "costofgoodssold", "otherexpenses");
    const net = p.totals.has("netincome") ? p.one("netincome") : income == null || expenses == null ? null : round(income - expenses);
    const accountsPayable = b.one("ap", "accountspayable");
    const creditCards = b.one("creditcards", "creditcard");
    const payables = sumReported([
      ...(b.totals.has("ap") || b.totals.has("accountspayable") ? [accountsPayable] : []),
      ...(b.totals.has("creditcards") || b.totals.has("creditcard") ? [creditCards] : []),
    ]);
    return {
      month: endDate.slice(0, 7), endDate,
      basis: profit.has(endDate) ? reportBasis(pl) : null,
      balanceBasis: balances.has(endDate) ? reportBasis(bs) : null,
      income, expenses, net, studentEarnings: p.studentEarnings, fundraising: p.fundraising, facilities: p.facilities,
      cashEnd: b.one("bankaccounts"), receivables: b.one("ar", "accountsreceivable"),
      accountsPayable, creditCards, payables, loans: b.loans,
      assets: b.one("totalassets", "assets"), liabilities: b.one("totalliabilities", "liabilities"), equity: b.one("equity", "totalequity"),
      currentAssets: b.one("currentassets"), currentLiabilities: b.one("currentliabilities"),
    };
  });
}

export interface QboSnapshot {
  boardMonths?: QboBoardMonth[];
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
  uncategorized: Array<{ date: string; what: string; type: string; amount: number; account: string; history?: ReturnType<typeof expenseHistory> }>;
}

const INCOME_GROUPS = new Set(["Income", "OtherIncome"]);
const EXPENSE_GROUPS = new Set(["COGS", "Expenses", "OtherExpenses"]);

/** Read what the finance pages need from one QuickBooks company. today is YYYY-MM-DD in the school's time. */
export async function readSnapshot(qb: QboClient, opts: { fyEndMonth: number; today: string; environment: string; companyName?: string | null; boardHistory?: boolean }): Promise<QboSnapshot> {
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
        history: expenseHistory(r.Name, r.Date, r._section, bills, accounts),
        date: r.Date, type: r["Transaction Type"] ?? "",
        what: [r.Name, r["Memo/Description"]].filter(Boolean).join(" · ") || r["Transaction Type"] || "Transaction",
        amount: round(num(r.Amount)), account: r._section || "Uncategorized",
      }))
      .sort((x, y) => y.date.localeCompare(x.date))
      .slice(0, 100);
  }

  // Board reports need the previous fiscal year even during the first month
  // of the new one. Finance keeps its existing range and company basis.
  let boardMonths: QboBoardMonth[] = [];
  try {
    let activity = pl, position = bs;
    const priorStart = iso(fy.planYear - 1, fy.start % 12, 1);
    if (opts.boardHistory) {
      const end = new Date(Date.UTC(Math.floor(fy.now / 12), fy.now % 12, 0)).toISOString().slice(0, 10);
      const params = { start_date: priorStart, end_date: end, summarize_column_by: "Month", accounting_method: "Accrual" };
      // A failed supplemental report must never prevent a normal Finance
      // refresh. Fall back to the independently dated originals when possible.
      const extra = await Promise.allSettled(["ProfitAndLoss", "BalanceSheet"].map(async name => qb.report(name, params)));
      if (extra[0].status === "fulfilled" && reportBasis(extra[0].value) === "Accrual" &&
          fullMonthColumns(extra[0].value, opts.today, false).size) activity = extra[0].value;
      if (extra[1].status === "fulfilled" && reportBasis(extra[1].value) === "Accrual" &&
          fullMonthColumns(extra[1].value, opts.today, true).size) position = extra[1].value;
    }
    boardMonths = readBoardMonths(activity, position, opts.today, accounts).filter(m => m.endDate >= priorStart);
  } catch {
    // No historical totals is safer than substituting live bank balances.
  }

  return {
    boardMonths,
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
