// QuickBooks reading (server/platform/finance/quickbooks.ts) and the token sealing (finance/secrets.ts), against a
// stand-in QuickBooks: no network, no database. npx tsx server/platform/tests/finance-quickbooks.test.ts
import assert from "node:assert/strict";
import * as qbo from "../finance/quickbooks";
import { seal, tokenKeyConfigured, unseal } from "../finance/secrets";
import { writeAllowed } from "../../staging";

/* ---------- sealing ---------- */
const env = { FINANCE_TOKEN_KEY: "x".repeat(40) } as NodeJS.ProcessEnv;
assert.equal(tokenKeyConfigured({} as NodeJS.ProcessEnv), false);
assert.equal(tokenKeyConfigured({ FINANCE_TOKEN_KEY: "short" } as NodeJS.ProcessEnv), false);
const sealed = seal({ access_token: "a", refresh_token: "r" }, env);
assert.ok(!sealed.includes("refresh"));
assert.deepEqual(unseal(sealed, env), { access_token: "a", refresh_token: "r" });
assert.throws(() => unseal(sealed, { FINANCE_TOKEN_KEY: "y".repeat(40) } as NodeJS.ProcessEnv)); // another key can't open it
const tampered = sealed.slice(0, -2) + (sealed.endsWith("A") ? "BB" : "AA");
assert.throws(() => unseal(tampered, env));

/* ---------- config and sign-in address ---------- */
assert.equal(qbo.qboConfig({} as NodeJS.ProcessEnv), null);
const cfg = qbo.qboConfig({ QBO_CLIENT_ID: "cid", QBO_CLIENT_SECRET: "sec" } as NodeJS.ProcessEnv)!;
assert.equal(cfg.environment, "sandbox");
assert.equal(cfg.apiBase, "https://sandbox-quickbooks.api.intuit.com");
assert.equal(qbo.qboConfig({ QBO_CLIENT_ID: "c", QBO_CLIENT_SECRET: "s", QBO_ENVIRONMENT: "Production" } as NodeJS.ProcessEnv)!.apiBase, "https://quickbooks.api.intuit.com");
const auth = new URL(qbo.authorizeUrl(cfg, "https://app.example.org/api/finance/quickbooks/callback", "st4te"));
assert.equal(auth.origin + auth.pathname, "https://appcenter.intuit.com/connect/oauth2");
assert.equal(auth.searchParams.get("scope"), "com.intuit.quickbooks.accounting");
assert.equal(auth.searchParams.get("state"), "st4te");
assert.equal(auth.searchParams.get("redirect_uri"), "https://app.example.org/api/finance/quickbooks/callback");

/* ---------- fiscal year ---------- */
assert.deepEqual(
  (({ startDate, label, planYear }) => ({ startDate, label, planYear }))(qbo.fiscalYear(6, "2026-12-14")),
  { startDate: "2026-07-01", label: "2026-27", planYear: 2026 },
);
assert.equal(qbo.fiscalYear(6, "2026-06-30").startDate, "2025-07-01");
assert.equal(qbo.fiscalYear(12, "2026-12-14").label, "2026");
assert.equal(qbo.fiscalYear(8, "2026-09-01").startDate, "2026-09-01");

/* ---------- token calls ---------- */
const calls: Array<{ url: string; init?: RequestInit }> = [];
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
{
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return json(200, { access_token: "AT", refresh_token: "RT2", expires_in: 3600, x_refresh_token_expires_in: 8_726_400 });
  }) as unknown as typeof fetch;
  const t = await qbo.refreshTokens(cfg, "RT1", f);
  assert.equal(t.refresh_token, "RT2");
  assert.ok(t.refreshExpiresAt && t.refreshExpiresAt.getTime() > Date.now() + 8_000_000_000);
  assert.equal(calls[0].url, qbo.TOKEN_URL);
  assert.equal(String(calls[0].init?.body), "grant_type=refresh_token&refresh_token=RT1");
  assert.equal((calls[0].init?.headers as any).Authorization, `Basic ${Buffer.from("cid:sec").toString("base64")}`);
  const bad = (async () => json(400, { error: "invalid_grant" })) as unknown as typeof fetch;
  await assert.rejects(qbo.refreshTokens(cfg, "dead", bad), (e: any) => e instanceof qbo.QboError && e.reconnect === true);
}

/* ---------- a stand-in company ---------- */
const col = (title: string, start?: string, end?: string) => ({ ColTitle: title, ColType: "Money", MetaData: start ? [{ Name: "StartDate", Value: start }, { Name: "EndDate", Value: end }] : [] });
const data = (name: string, id: string, ...v: string[]) => ({ type: "Data", ColData: [{ value: name, id }, ...v.map((value) => ({ value }))] });
const section = (group: string, title: string, rows: any[], total: string[]) => ({
  type: "Section", group, Header: { ColData: [{ value: title }] }, Rows: { Row: rows }, Summary: { ColData: [{ value: `Total ${title}` }, ...total.map((value) => ({ value }))] },
});
const MONTH_COLS = [col("", undefined), col("Jul 2026", "2026-07-01", "2026-07-31"), col("Aug 2026", "2026-08-01", "2026-08-31"),
  col("Sep 2026", "2026-09-01", "2026-09-30"), col("Oct 2026", "2026-10-01", "2026-10-31"), col("Nov 2026", "2026-11-01", "2026-11-30"),
  col("Dec 1-14, 2026", "2026-12-01", "2026-12-14"), col("Total")];
const PL = {
  Columns: { Column: MONTH_COLS },
  Rows: { Row: [
    section("Income", "Income", [
      data("Tuition", "40", "1000.00", "2000.00", "30000.00", "30000.00", "30000.00", "15000.00", "108000.00"),
      section("", "Grants", [data("State CCAP", "41", "0", "0", "4000.00", "4100.00", "4200.00", "0", "12300.00")], ["0", "0", "4000.00", "4100.00", "4200.00", "0", "12300.00"]),
    ], ["1000.00", "2000.00", "34000.00", "34100.00", "34200.00", "15000.00", "120300.00"]),
    section("Expenses", "Expenses", [
      data("Salaries", "60", "20000.00", "20000.00", "22000.00", "22000.00", "22000.00", "11000.00", "117000.00"),
      data("Rent", "61", "4800.00", "4800.00", "4800.00", "4800.00", "4800.00", "4800.00", "28800.00"),
      data("Uncategorized Expense", "62", "0", "0", "0", "0", "86.42", "212.77", "299.19"),
    ], ["24800.00", "24800.00", "26800.00", "26800.00", "26886.42", "16012.77", "146099.19"]),
    { type: "Section", group: "NetIncome", Summary: { ColData: [{ value: "Net Income" }, { value: "-23800.00" }, { value: "-22800.00" }, { value: "7200.00" }, { value: "7300.00" }, { value: "7313.58" }, { value: "-1012.77" }, { value: "-25799.19" }] } },
  ] },
};
const BS = {
  Columns: { Column: MONTH_COLS.slice(0, -1) },
  Rows: { Row: [
    section("TotalAssets", "ASSETS", [
      section("CurrentAssets", "Current Assets", [
        section("BankAccounts", "Bank Accounts", [data("Checking", "35", "50000", "27000", "34000", "41000", "48000", "47000")], ["50000.00", "27000.00", "34000.00", "41000.00", "48000.00", "47000.00"]),
      ], ["50000.00", "27000.00", "34000.00", "41000.00", "48000.00", "47000.00"]),
    ], ["50000.00", "27000.00", "34000.00", "41000.00", "48000.00", "47000.00"]),
  ] },
};
const GL = {
  Columns: { Column: [{ ColTitle: "Date" }, { ColTitle: "Transaction Type" }, { ColTitle: "Num" }, { ColTitle: "Name" }, { ColTitle: "Memo/Description" }, { ColTitle: "Split" }, { ColTitle: "Amount" }, { ColTitle: "Balance" }] },
  Rows: { Row: [{
    type: "Section", Header: { ColData: [{ value: "Uncategorized Expense" }] },
    Rows: { Row: [
      { type: "Data", ColData: [{ value: "Beginning Balance" }, { value: "" }, { value: "" }, { value: "" }, { value: "" }, { value: "" }, { value: "" }, { value: "0" }] },
      { type: "Data", ColData: [{ value: "2026-11-10" }, { value: "Expense" }, { value: "" }, { value: "" }, { value: "AMAZON MKTPLACE PMTS" }, { value: "Checking" }, { value: "86.42" }, { value: "86.42" }] },
      { type: "Data", ColData: [{ value: "2026-12-06" }, { value: "Expense" }, { value: "" }, { value: "Home Depot" }, { value: "" }, { value: "Checking" }, { value: "212.77" }, { value: "299.19" }] },
    ] },
    Summary: { ColData: [{ value: "Total for Uncategorized Expense" }, { value: "" }, { value: "" }, { value: "" }, { value: "" }, { value: "" }, { value: "299.19" }] },
  }] },
};
const QUERIES: Array<[RegExp, string, any[]]> = [
  [/AccountType = 'Bank'/, "Account", [{ Id: "35", Name: "Checking", CurrentBalance: 47000 }, { Id: "36", Name: "Savings", CurrentBalance: 12930.5 }]],
  [/Long Term Liability/, "Account", [
    { Id: "70", Name: "Loan fund start-up loan", AccountType: "Long Term Liability", AccountSubType: "NotesPayable", CurrentBalance: -41250 },
    { Id: "71", Name: "Payroll liabilities", AccountType: "Other Current Liability", AccountSubType: "PayrollTaxPayable", CurrentBalance: 3100 },
    { Id: "72", Name: "Line of credit", AccountType: "Other Current Liability", AccountSubType: "LineOfCredit", CurrentBalance: 5000 },
    { Id: "73", Name: "Old loan", AccountType: "Long Term Liability", AccountSubType: "NotesPayable", CurrentBalance: 0 },
  ]],
  [/FROM Bill/, "Bill", [
    { Id: "b1", VendorRef: { name: "Maple St LLC" }, DueDate: "2026-12-28", Balance: 4800, PrivateNote: "Rent, January" },
    { Id: "b2", VendorRef: { name: "City Water" }, DueDate: "2026-12-10", Balance: 138.4, Line: [{ Description: "Water, November" }] },
  ]],
  [/FROM Invoice/, "Invoice", [
    { Id: "i1", CustomerRef: { name: "Rivera family" }, DocNumber: "1043", DueDate: "2026-12-05", Balance: 1450 },
    { Id: "i2", CustomerRef: { name: "Chen family" }, DocNumber: "1050", DueDate: "2027-01-01", Balance: 1450 },
  ]],
  [/FROM Deposit/, "Deposit", [{ Id: "d1", TxnDate: "2026-12-11", TotalAmt: 17020, Line: [{ DepositLineDetail: { Entity: { name: "Stripe" } } }] }]],
  [/FROM Account WHERE Active = true/, "Account", [{ Id: "62", Name: "Uncategorized Expense" }, { Id: "60", Name: "Salaries" }, { Id: "63", Name: "Ask My Accountant" }]],
];
const seen: string[] = [];
const company = (async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  seen.push(u.pathname + "?" + u.searchParams.toString());
  assert.equal((init?.headers as any).Authorization, "Bearer AT");
  assert.equal(u.searchParams.get("minorversion"), "75");
  assert.ok(u.pathname.startsWith("/v3/company/9130/"));
  const path = u.pathname.slice("/v3/company/9130/".length);
  if (path === "query") {
    const sql = u.searchParams.get("query")!;
    const hit = QUERIES.find(([re]) => re.test(sql));
    assert.ok(hit, `unexpected query ${sql}`);
    return json(200, { QueryResponse: { [hit![1]]: hit![2], startPosition: 1 } });
  }
  if (path === "reports/ProfitAndLoss") { assert.equal(u.searchParams.get("start_date"), "2026-07-01"); return json(200, PL); }
  if (path === "reports/BalanceSheet") return json(200, BS);
  if (path === "reports/GeneralLedger") { assert.equal(u.searchParams.get("account"), "62,63"); return json(200, GL); }
  if (path === "companyinfo/9130") return json(200, { CompanyInfo: { CompanyName: "Sandbox Montessori" } });
  return json(404, { Fault: { Error: [{ Message: "not found" }] } });
}) as unknown as typeof fetch;

const client = qbo.qboClient(cfg, "9130", "AT", company);
assert.equal(await qbo.companyName(client, "9130"), "Sandbox Montessori");
const s = await qbo.readSnapshot(client, { fyEndMonth: 6, today: "2026-12-14", environment: "sandbox", companyName: "Sandbox Montessori" });

assert.equal(s.company.name, "Sandbox Montessori");
assert.equal(s.fiscal.label, "2026-27");
assert.deepEqual(s.cash, { total: 59930.5, accounts: [{ id: "35", name: "Checking", balance: 47000 }, { id: "36", name: "Savings", balance: 12930.5 }] });
assert.equal(s.months.length, 6);
assert.deepEqual(s.months[0], { key: 2026 * 12 + 6, label: "Jul", year: 2026, income: 1000, expenses: 24800, net: -23800, cashEnd: 50000 });
assert.deepEqual(s.months[5], { key: 2026 * 12 + 11, label: "Dec", year: 2026, income: 15000, expenses: 16012.77, net: -1012.77, cashEnd: 47000 });
assert.deepEqual(s.month, { label: "Dec so far", income: 15000, expenses: 16012.77 });
assert.equal(s.ytd.income, 120300);
assert.equal(s.ytd.expenses, 146099.19);
assert.deepEqual(s.ytd.lines.map((l) => [l.name, l.kind, l.amount]), [
  ["Tuition", "income", 108000], ["State CCAP", "income", 12300], ["Salaries", "expense", 117000], ["Rent", "expense", 28800], ["Uncategorized Expense", "expense", 299.19],
]);
assert.deepEqual(s.bills.map((b) => [b.vendor, b.what, b.due, b.amount, b.overdue]), [["Maple St LLC", "Rent, January", "2026-12-28", 4800, false], ["City Water", "Water, November", "2026-12-10", 138.4, true]]);
assert.deepEqual(s.unpaidInvoices.map((i) => [i.customer, i.daysLate]), [["Rivera family", 9], ["Chen family", 0]]);
assert.deepEqual(s.deposits, [{ id: "d1", date: "2026-12-11", what: "Stripe", amount: 17020 }]);
assert.deepEqual(s.loans.map((l) => [l.name, l.balance]), [["Loan fund start-up loan", 41250], ["Line of credit", 5000]]);
assert.deepEqual(s.uncategorized.map((u) => [u.date, u.what, u.amount, u.account]), [
  ["2026-12-06", "Home Depot", 212.77, "Uncategorized Expense"], ["2026-11-10", "AMAZON MKTPLACE PMTS", 86.42, "Uncategorized Expense"],
]);
assert.ok(seen.every((p) => !p.includes("POST")));

// A 401 from QuickBooks is a QboError the service answers by refreshing once.
const expired = qbo.qboClient(cfg, "9130", "AT", (async () => new Response("", { status: 401 })) as unknown as typeof fetch);
await assert.rejects(expired.query("SELECT * FROM Bill"), (e: any) => e instanceof qbo.QboError && e.status === 401);
// Another refusal says what QuickBooks said.
const refused = qbo.qboClient(cfg, "9130", "AT", (async () => json(400, { Fault: { Error: [{ Message: "Invalid query" }] } })) as unknown as typeof fetch);
await assert.rejects(refused.query("SELECT nonsense"), /Invalid query/);

/* ---------- staging lets the sign-in through, and nothing else of Intuit's ---------- */
const stg = { MW_STAGING: "1" } as NodeJS.ProcessEnv;
assert.equal(writeAllowed(qbo.TOKEN_URL, "POST", stg), true);
assert.equal(writeAllowed(qbo.REVOKE_URL, "POST", stg), true);
assert.equal(writeAllowed("https://sandbox-quickbooks.api.intuit.com/v3/company/1/bill", "POST", stg), false);
assert.equal(writeAllowed("https://sandbox-quickbooks.api.intuit.com/v3/company/1/query?query=x", "GET", stg), true);

console.log("finance-quickbooks: ok");

{
  const accounts = ["Rent", "Supplies", "Wages", "Uncategorized Expense", "Materials"].map((Name, Id) => ({ Name, Id: String(Id), AccountType: "Expense" }));
  const bills = [0,1,1,2,3,4].map((value, i) => ({ Id: String(i), VendorRef: {name:"Sample Shop"}, TxnDate:"2026-01-01",
    Line:[{ AccountBasedExpenseLineDetail:{AccountRef:{value:String(value)}} }] }));
  const history = (section = "Uncategorized Expense") => qbo.expenseHistory(" Sample  SHOP ", "2026-02-01", section,
    [...bills, bills[0], {...bills[0], Id:"future", TxnDate:"2026-02-01"}, {...bills[0], Id:"split", Line:bills[0].Line.concat(bills[1].Line)},
      {...bills[0], Id:"other", VendorRef:{name:"Sample Shop West"}}], accounts);
  assert.deepEqual(history(), [{category:"Supplies",count:2,total:4,rule:"open-bills-v1"}, {category:"Materials",count:1,total:4,rule:"open-bills-v1"}]);
  assert.deepEqual(history("Uncategorized Income"), []);
}
