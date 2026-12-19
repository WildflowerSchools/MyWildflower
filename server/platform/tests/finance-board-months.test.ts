// Pure report fixtures. No credentials, database or calls to Intuit.
// node --import tsx server/platform/tests/finance-board-months.test.ts
import assert from "node:assert/strict";
import { readBoardMonths, readSnapshot, type QboClient } from "../finance/quickbooks";

const col = (title: string, start: string, end: string) => ({
  ColTitle: title, ColType: "Money", MetaData: [{ Name: "StartDate", Value: start }, { Name: "EndDate", Value: end }],
});
const jan = col("Jan", "2028-01-01", "2028-01-31");
const feb = col("Feb", "2028-02-01", "2028-02-29");
const partial = col("Mar", "2028-03-01", "2028-03-16");
const total = col("Total", "2028-01-01", "2028-02-29");
const cells = (title: string, ...values: string[]) => [{ value: title }, ...values.map(value => ({ value }))];
const line = (name: string, amount: string, other: string, id = "") => ({
  type: "Data", ColData: [{ value: name, id }, ...[amount, other, "33333", "99999"].map(value => ({ value }))],
});
const section = (group: string, title: string, rows: any[], a: string, b: string) => ({
  type: "Section", group, Header: { ColData: cells(title) }, Rows: { Row: rows },
  Summary: { ColData: cells("Total " + title, a, b, "33333", "99999") },
});
const report = (columns: any[], rows: any[], basis = "Accrual") => ({
  Header: { ReportBasis: basis, StartPeriod: "2028-01-01", EndPeriod: "2028-03-16" },
  Columns: { Column: [{ ColTitle: "Account", ColType: "Account" }, ...columns] },
  Rows: { Row: rows },
});
const pl = report([jan, feb, partial, total], [
  section("Income", "Income", [
    section("", "Income", [], "300000", "400000"),
    section("", "Tuition", [
      line("Primary private detail", "1,500.00", "0"),
      line("Tuition discounts", "(200)", "0"),
    ], "1300", "0"),
    line("After-care fees", "150", "0"),
    line("Child care subsidies", "50", "0"),
    line("General income", "400", "700"),
    line("Tuition reimbursement", "80", "0"),
    line("Classroom grants", "200", "30"),
    section("", "Grant", [line("Tuition", "300", "0")], "300", "0"),
    line("Annual giving", "100", ""),
    line("Contributions", "50", "250"),
  ], "2580", "980"),
  section("OtherIncome", "Other Income", [line("Interest", "10", "0")], "10", "0"),
  section("Expenses", "Expenses", [
    line("Office equipment rent", "25", "0"), line("Rent", "300", "0"), line("Utilities", "10", "0"),
    line("Payroll", "600", "0"), line("Fundraising expenses", "40", "0"),
  ], "975", "0"),
  section("OtherExpenses", "Other Expenses", [], "3", "0"),
  section("COGS", "Cost of goods sold", [], "2", "0"),
  section("NetIncome", "Net income", [], "1610", "980"),
]);
// Reverse the balance columns to ensure the join is by month end, not position.
const bs = report([col("As of Feb", "2028-01-01", "2028-02-29"), jan, partial, total], [
  section("TotalAssets", "Assets", [
    section("CurrentAssets", "Current assets", [
      section("BankAccounts", "Bank accounts", [line("Private bank", "100", "200")], "100", "200"),
      section("AR", "Accounts receivable", [], "0", "50"),
    ], "100", "250"),
  ], "900", "1050"),
  section("LiabilitiesAndEquity", "Liabilities and equity", [
    section("Liabilities", "Liabilities", [
      section("CurrentLiabilities", "Current liabilities", [
        section("AP", "Accounts payable", [], "0", "75"),
        section("CreditCards", "Credit cards", [], "0", "25"),
        line("Payroll liability", "50", "50"),
      ], "50", "150"),
      section("LongTermLiabilities", "Long term liabilities", [
        line("Loan payable", "300", "400"), line("Other private lender", "70", "80", "lender-id"),
        line("Lease liability", "99", "99", "other-id"), line("Interest on loan", "1", "1"),
      ], "470", "580"),
    ], "520", "730"),
    section("Equity", "Equity", [], "380", "320"),
  ], "900", "1050"),
]);
const refs = [
  { Id: "lender-id", AccountSubType: "NotesPayable", CurrentBalance: 999999 },
  { Id: "other-id", AccountSubType: "OtherLongTermLiabilities", CurrentBalance: 888888 },
];
const months = readBoardMonths(pl, bs, "2028-03-16", refs);
assert.deepEqual(months.map(m => m.month), ["2028-01", "2028-02"]);
assert.deepEqual(months[0], {
  month: "2028-01", endDate: "2028-01-31", basis: "Accrual", balanceBasis: "Accrual",
  income: 2590, expenses: 980, net: 1610, studentEarnings: 1500, fundraising: 150, facilities: 310,
  cashEnd: 200, receivables: 50, accountsPayable: 75, creditCards: 25, payables: 100, loans: 480,
  assets: 1050, liabilities: 730, equity: 320, currentAssets: 250, currentLiabilities: 150,
});
assert.equal(months[1].fundraising, null, "a blank matching line cannot silently become zero");
assert.equal(months[1].studentEarnings, 0);
assert.equal(months[1].payables, 0);
assert.equal(months[1].cashEnd, 100);
assert.equal(months[1].loans, 370);
assert.doesNotMatch(JSON.stringify(months), /private|lender-id|999999|888888|33333|99999|payroll|tuition/i);

const labels = readBoardMonths(report([jan, feb], [
  section("Income", "Income", [line("PPR", "500", "0"), line("Aftercare", "140", "10"),
    line("Prepaid aftercare", "80", "30"), line("PPR reimbursement", "25", "0")], "745", "40"),
  section("Expenses", "Expenses", [line("Renovations", "210", "0")], "210", "0"),
]), null, "2028-03-16");
assert.equal(labels[0].studentEarnings, 640);
assert.equal(labels[0].facilities, 210);

const plain = report([jan, feb], [
  section("Income", "Income", [line("Income", "15000", "660"), line("Rent reimbursement", "7", "3")], "15007", "663"),
  section("Expenses", "Expenses", [line("Supplies", "6", "0")], "6", "-"),
]);
const incomplete = readBoardMonths(plain, null, "2028-03-16");
assert.equal(incomplete[0].studentEarnings, null);
assert.equal(incomplete[0].facilities, null);
assert.equal(incomplete[0].cashEnd, null);
assert.equal(incomplete[0].net, 15001);
assert.equal(incomplete[1].expenses, null);
assert.equal(incomplete[1].net, null);
const otherBasis = readBoardMonths({ ...pl, Header: { ReportBasis: "Cash" } }, { ...bs, Header: {} }, "2028-03-16")[0];
assert.equal(otherBasis.basis, "Cash");
assert.equal(otherBasis.income, null);
assert.equal(otherBasis.studentEarnings, null);
assert.equal(otherBasis.balanceBasis, null);
assert.equal(otherBasis.cashEnd, null);
assert.deepEqual(readBoardMonths(report([jan, jan, total], []), null, "2028-03-16"), [], "duplicate month splits and report totals");
assert.deepEqual(readBoardMonths(report([col("Feb", "2028-02-04", "2028-02-29")], []), null, "2028-03-16"), []);
assert.deepEqual(readBoardMonths(report([feb], []), null, "2028-02-29"), [], "today's balance is not a closed month");
assert.deepEqual(readBoardMonths({ ...pl, Header: { EndPeriod: "2028-01-15" } }, null, "2028-03-16"), []);

const empty = { ...pl, Header: { ...pl.Header, Option: [{ Name: "NoReportData", Value: "true" }] } };
assert.deepEqual(readBoardMonths(empty, null, "2028-03-16"), []);
const options = { fyEndMonth: 6, today: "2028-07-11", environment: "sandbox" };
const requests: Record<string, string>[] = [];
let fail = false;
const fake: QboClient = {
  get: async () => { throw new Error("unexpected operation"); },
  query: async sql => sql.includes("AccountType = 'Bank'") ? [{ Id: "1", Name: "Private bank", CurrentBalance: 123456 }] : [],
  report: async (name, params) => {
    requests.push(params);
    if (params.accounting_method) {
      if (fail) throw new Error("supplemental report unavailable");
      return name === "BalanceSheet" ? bs : pl;
    }
    return report([col("July", "2028-07-01", "2028-07-11")], [], "Cash");
  },
};
const live = await readSnapshot(fake, options);
assert.equal(requests.length, 2);
assert.deepEqual(live.boardMonths, []);
const enhanced = await readSnapshot(fake, { ...options, boardHistory: true });
assert.equal(requests.length, 6);
for (const extra of requests.slice(-2)) {
  assert.deepEqual(extra, { start_date: "2027-07-01", end_date: "2028-06-30", summarize_column_by: "Month", accounting_method: "Accrual" });
}
assert.equal(enhanced.cash.total, 123456);
assert.equal(enhanced.boardMonths?.[0].cashEnd, 200);
assert.deepEqual(enhanced.months, live.months);
assert.deepEqual(enhanced.ytd, live.ytd);
fail = true;
assert.deepEqual(await readSnapshot(fake, { ...options, boardHistory: true }), live, "optional report failures preserve the existing snapshot");
console.log("QuickBooks board months, dates, accounting basis, categories, privacy and fallback checks passed");
