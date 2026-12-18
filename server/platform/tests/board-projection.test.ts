// Run directly with npx tsx server/platform/tests/board-projection.test.ts. No database or external calls.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attachInput, prepareInput, previewInput, reviewInput, type FinancialInputs,
} from "@shared/board/financialInputs";
import { projectUpdate } from "../finance/boardProjection";
import type { BoardPlan, BoardSources } from "../finance/boardSources";
import { fiscalYear, type QboBoardMonth } from "../finance/quickbooks";

type Data = Parameters<typeof projectUpdate>[1];
const period = "2024-02";
const through = "2024-02-29";
const forecastId = "00000000-0000-4000-8000-000000000003";
const confirmed = { period, booksThrough: through, categoriesChecked: true };

function plan(id: string, expenses: number): BoardPlan {
  return {
    id, fiscalYear: 2023, approvedOn: id === forecastId ? null : "2023-11-20", updatedAt: "2024-03-04T12:00:00Z",
    students: 10, seats: 12, fte: 2, income: 50000, expenses, net: 50000 - expenses,
    studentEarnings: 46000, fundraising: 4000, supportPct: 20, subsidyPct: 10,
    programs: [
      { ageGroup: "infant", students: 1, seats: 1 }, { ageGroup: "toddler", students: 2, seats: 2 },
      { ageGroup: "preschool", students: 5, seats: 6 }, { ageGroup: "schoolage", students: 2, seats: 3 },
    ],
    lines: { tuition: 42000, publicFunding: 4000, otherIncome: 0, facilities: 6000, personnel: 30000, otherExpenses: expenses - 36000 },
  };
}

function row(endDate: string, changes: Partial<QboBoardMonth> = {}): QboBoardMonth {
  return {
    month: endDate.slice(0, 7), endDate, basis: "Accrual", balanceBasis: "Accrual",
    income: 2100, expenses: 1500, net: 600, studentEarnings: 1700, cashEnd: 1700,
    fundraising: 150, facilities: 300, assets: 5000, liabilities: 1200, equity: 3800,
    currentAssets: 3000, currentLiabilities: 800, receivables: 600, payables: 500,
    accountsPayable: 300, creditCards: 200, loans: 700, ...changes,
  };
}

function fixture(): Data {
  const enrollment: BoardSources["enrollment"] = ["2024-01", period].map(month => ({
    month, students: 9, subsidized: null, supportPct: 33.3, classrooms: [],
    ages: ["Under 1", "1–2", "3–5", "6–8", "9–11", "12 and older", "Age unknown"]
      .map(label => ({ label, students: label === "3–5" ? 3 : 1 })),
  }));
  return {
    schoolName: "Example", today: "2024-03-10", fy: fiscalYear(11, through), defaultYear: false,
    refreshedAt: "2024-03-05T12:00:00Z", refreshFailed: false, previous: null,
    sources: { original: plan("initial", 36500), ratified: plan("revision", 73000),
      forecast: null, forecastChoices: [], enrollment, actualFte: null, loans: null },
    history: [row("2023-12-31"), row("2024-01-31"), row(through, { studentEarnings: 1500 })],
  };
}

function project(extra: Partial<FinancialInputs> = {}, data = fixture()) {
  return projectUpdate(previewInput.parse({ ...confirmed, ...extra }), data);
}

test("non-June year, leap day, no data after the reporting month", () => {
  const data = fixture();
  data.history.push(row("2024-03-31", { cashEnd: 999999 }), row("2023-11-30"));
  data.sources.enrollment.push({ ...data.sources.enrollment[0], month: "2024-03", students: 99 });
  const { summary: s, blockers } = project({}, data);
  assert.deepEqual(blockers, []);
  assert.deepEqual([s.fiscalStart, s.through, s.fiscalEnd], ["2023-12-01", through, "2024-11-30"]);
  assert.equal(s.months.length, 12);
  assert.deepEqual(s.months.slice(0, 3).map(m => m.state), ["actual", "actual", "actual"]);
  for (const { month, ...rest } of s.months.slice(3)) {
    assert.ok(month > period);
    assert.deepEqual(rest, { state: "future", students: null, groups: [], income: null, expenses: null,
      net: null, cashEnd: null, studentEarnings: null });
  }
  assert.deepEqual([s.ytd.income, s.ytd.expenses, s.ytd.net, s.ytd.studentEarnings], [6300, 4500, 1800, 4900]);
  assert.equal(s.coveragePct, 108.89);
  assert.deepEqual([s.ytd.fundraising, s.ytd.facilities], [450, 900]);
});

test("enrollment uses the latest dated headcount and combines age bands", () => {
  const { summary: s } = project();
  assert.equal(s.months[0].students, null);
  assert.equal(s.ytd.students, 9);
  assert.equal(s.ytd.supportPct, 33.3);
  assert.deepEqual(s.ytd.groups.map(g => [g.label, g.students]), [["Under 3", 2], ["3–5", 3], ["6 and up", 3], ["Age unknown", 1]]);
  assert.deepEqual(s.original?.groups.map(g => g.students), [3, 5, 2]);
  assert.match(s.highlights.join(" "), /1 student below/);
  assert.match(s.highlights.join(" "), /unchanged.*\$200/);
  const total = project({ months: { [period]: { students: 0 } } }).summary;
  assert.equal(total.ytd.students, 0);
  assert.deepEqual(total.ytd.groups, []);
  assert.equal(total.ytd.supportPct, null);
  const split = project({ months: { [period]: { young: 0, primary: 5, older: 2 } }, supportPct: 0, fte: 0 });
  assert.deepEqual(split.blockers, []);
  assert.deepEqual([split.summary.ytd.students, split.summary.ytd.supportPct, split.summary.ytd.fte], [7, 0, 0]);
  assert.ok(split.summary.reported.some(r => r.includes(period)));
});

test("a gap invalidates only affected totals; no backfilling from another month or basis", () => {
  const data = fixture();
  data.history.splice(1, 1);
  const missing = project({}, data).summary;
  assert.equal(missing.months[1].income, null);
  assert.equal(missing.ytd.net, null);
  assert.equal(missing.ytd.fundraising, null);
  assert.equal(missing.coveragePct, null);
  assert.equal(missing.position.cash, 1700);
  assert.match(missing.caveats.join(" "), /missing|gaps/);
  data.history.push(row("2024-01-30"), row("2024-01-31", { month: "2023-12" }));
  assert.equal(project({}, data).summary.months[1].income, null);
  data.history.push(row("2024-01-31", { studentEarnings: null, fundraising: 0 }));
  const partial = project({}, data).summary;
  assert.deepEqual([partial.ytd.net, partial.ytd.studentEarnings, partial.coveragePct, partial.ytd.fundraising], [1800, null, null, 300]);
  const filled = project({ months: { "2024-01": { studentEarnings: 0 } } }, data).summary;
  assert.equal(filled.ytd.studentEarnings, 3200);
  data.history[1].balanceBasis = "Cash";
  assert.equal(project({}, data).summary.position.cash, null);
  assert.equal(project({}, data).summary.position.receivables, null);
  data.history[1].basis = "Cash";
  assert.equal(project({}, data).summary.ytd.income, null);
  assert.ok(project({}, data).blockers.length > 0);
});

test("a cash-only statement or enrollment override cannot establish accrual income", () => {
  const data = fixture();
  data.history = [row(through, { basis: "Cash" })];
  const { summary, blockers } = project({ months: { [period]: { students: 7 } } }, data);
  assert.equal(summary.basis, null);
  assert.equal(summary.position.cash, 1700);
  assert.equal(summary.ytd.income, null);
  assert.ok(blockers.length);
});

test("reported zeroes are real, including an all-manual update without QuickBooks", () => {
  const data = fixture();
  data.history = []; data.refreshedAt = null;
  const zero = { income: 0, expenses: 0, studentEarnings: 0, cashEnd: 0 };
  const { summary: s, supporting, blockers } = project({
    months: { "2023-12": zero, "2024-01": zero, [period]: zero },
    restricted: 0, creditCards: 0, facilities: 0, fundraising: 0, nextPayment: 0, nextDue: "2024-03-15",
    lowAmount: 0, lowDate: "2024-04-05",
  }, data);
  assert.deepEqual(blockers, []);
  assert.equal(s.basis, "Accrual");
  assert.deepEqual([s.ytd.income, s.ytd.net, s.ytd.facilities, s.ytd.fundraising, s.ytd.studentEarnings], [0, 0, 0, 0, 0]);
  assert.equal(s.coveragePct, null);
  assert.deepEqual([s.position.available, s.position.days, s.position.availableDays, s.position.payables], [0, 0, 0, null]);
  assert.deepEqual(s.lowPoint, { amount: 0, date: "2024-04-05" });
  assert.match(supporting.sourceNotes.join(" "), /No connected QuickBooks/);
  assert.ok(project({}, data).blockers.length > 0);
});

test("cash uses original annual expenses / 365, with restrictions and no floor on shortfalls", () => {
  const data = fixture();
  const { summary: s } = project({ restricted: 600, accountsPayable: 0 }, data);
  assert.equal(s.revised, true);
  assert.equal(s.ratified?.expenses, 73000);
  assert.equal(s.position.dailyCost, 100);
  assert.deepEqual([s.position.cash, s.position.days, s.position.available, s.position.availableDays], [1700, 17, 1100, 11]);
  assert.equal(s.position.payables, 200);
  const unknown = project({}, data).summary.position;
  assert.deepEqual([unknown.available, unknown.availableDays], [null, null]);
  const gap = project({ restricted: 2200, lowAmount: -200, lowDate: "2024-04-05" }, data).summary;
  assert.deepEqual([gap.position.available, gap.position.availableDays], [-500, -5]);
  assert.match(gap.highlights.join(" "), /\$500/);
  assert.match(gap.highlights.join(" "), /\$200.*2024-04-05/);
  data.sources.original = null;
  assert.equal(project({}, data).summary.position.days, null);
  data.sources.original = plan("empty", 0);
  assert.equal(project({}, data).summary.position.dailyCost, null);
});

test("explicit forecast, prior shared forecast, and dates remain separate from source IDs", () => {
  const data = fixture();
  assert.ok(project({ forecastId }, data).blockers.length);
  data.previous = { period: "2024-01", forecast: project().summary.original! };
  data.sources.forecast = plan(forecastId, 51000);
  data.sources.forecastChoices = [{ id: forecastId, label: "Draft", updatedAt: data.sources.forecast.updatedAt }];
  const { summary: s, supporting, blockers } = project({ forecastId }, data);
  assert.deepEqual(blockers, []);
  assert.deepEqual([s.previousPeriod, s.previous?.net, s.forecast?.net], ["2024-01", 13500, -1000]);
  assert.deepEqual([supporting.originalId, supporting.ratifiedId, supporting.forecastId], ["initial", "revision", forecastId]);
  assert.match(supporting.sourceNotes.join(" "), /2024-03-04/);
  assert.ok(!JSON.stringify(s).includes(forecastId));
  assert.match(s.highlights.join(" "), /14,500/);
});

test("a read timestamp is not a reconciliation or an account review", () => {
  const data = fixture();
  data.refreshFailed = true;
  const unverified = project({ booksThrough: "2024-01-31" }, data);
  assert.equal(unverified.summary.months[1].state, "actual");
  assert.equal(unverified.summary.months[2].state, "provisional");
  assert.ok(unverified.blockers.length);
  assert.match(unverified.summary.caveats.join(" "), /read failed/);
  for (const patch of [{ categoriesChecked: false }, { booksThrough: undefined }, { booksThrough: "2024-03-11" }]) {
    const out = project(patch, data);
    assert.ok(out.blockers.length);
    assert.equal(out.summary.months[2].state, "provisional");
  }
  data.refreshFailed = false;
  assert.equal(project({}, data).summary.months[2].state, "actual");
});

test("dates, age counts, requests and closed statements require coherent inputs", () => {
  const invalid: Partial<FinancialInputs>[] = [
    { months: { "2023-11": { expenses: 1 } } }, { months: { "2024-03": { students: 1 } } },
    { months: { [period]: { primary: 2 } } }, { months: { [period]: { primary: 2, older: 0, young: 1, students: 3 } } },
    { months: { [period]: { income: 9999 } } },
    { lowAmount: 0 }, { lowDate: "2024-04-10" }, { lowDate: through, lowAmount: 200 },
    { nextPayment: 100 }, { nextDue: "2024-03-10" }, { nextDue: through, nextPayment: 200 },
    { narrative: { purpose: "ratification", context: "", actions: "", request: "  " } },
  ];
  for (const patch of invalid) assert.ok(project(patch).blockers.length, JSON.stringify(patch));
});

test("strict forms reject impossible dates, identifiers, counts, extra keys, and unconfirmed writes", () => {
  for (const patch of [
    { period: "2024-13" }, { period: "2024-2" }, { booksThrough: "2023-02-29" }, { nextDue: "2024-04-31" },
    { forecastId: "May draft" }, { supportPct: 101 }, { restricted: -1 }, { nextPayment: -0.1 },
    { fte: -1 }, { fte: 10001 }, { loans: Infinity }, { lowAmount: 1e10 + 1 }, { lowDate: "tomorrow" },
    { months: { [period]: { students: 0.1 } } }, { months: { [period]: { primary: -1 } } },
    { months: { [period]: { young: 10001 } } }, { months: { [period]: { child: "Example" } } },
    { months: { "2024-00": {} } }, { categoriesChecked: "yes" }, { rawData: {} },
    { narrative: { request: "a".repeat(651), purpose: "update", context: "", actions: "" } },
  ]) assert.equal(previewInput.safeParse({ ...confirmed, ...patch }).success, false, JSON.stringify(patch));
  const prepare = { ...confirmed, expectedRevision: 0, previewKey: "a".repeat(32), confirmed: true };
  assert.ok(prepareInput.safeParse(prepare).success);
  for (const patch of [{ confirmed: false }, { previewKey: "a" }, { expectedRevision: -1 }, { expectedRevision: 1.5 }]) {
    assert.ok(!prepareInput.safeParse({ ...prepare, ...patch }).success);
  }
  assert.ok(!reviewInput.safeParse({ id: forecastId, confirmed: true, decision: "review", checks: { bank: true } }).success);
  assert.ok(!attachInput.safeParse({ id: forecastId, confirmed: false, meetingId: forecastId }).success);
});
