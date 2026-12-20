// node --import tsx server/platform/tests/plan-cash-path.test.ts
import assert from "node:assert/strict";
import { annualCash, cashPath, cashPressure, cleanCash, type CashSettings } from "../plan/cashPath";
import { foundingPlan, type FoundingYear } from "../plan/founding";
import { fromExercises } from "../plan/model";
import { visionResult } from "../plan/vision";

const base = visionResult({ firstYear: 2028, capacity: 12, tuitionFull: 12000 }, null);
const cents = (n: number) => Math.round(n * 100);
const total = (items: number[]) => items.reduce((n, value) => n + cents(value), 0) / 100;

function year(inputs: Partial<FoundingYear> = {}): FoundingYear {
  const line = {
    index: 0, label: "Year 1", fiscalYear: 2028, students: 10, seats: 12, fte: 0,
    tuition: 0, publicFunding: 0, fees: 0, otherIncome: 0, personnel: 0, facility: 0, otherExpenses: 0,
    startup: 0, prePayroll: 0, preRent: 0, cumulative: 0, incomePerStudent: 0, costPerStudent: 0,
    requiredWorkNet: 0, startupOverlap: 0, assumedLease: false, deposit: 0, temporaryFloat: 0,
    cashChange: 0, cumulativeCash: 0, ...inputs,
  };
  const totalIncome = total([line.tuition, line.publicFunding, line.fees, line.otherIncome]);
  const totalExpenses = total([line.personnel, line.facility, line.otherExpenses, line.startup]);
  return { ...line, totalIncome, totalExpenses, net: total([totalIncome, -totalExpenses]) };
}

function run(years: FoundingYear[], settings: Partial<CashSettings> = {}, loanConfirmed = false) {
  const vision = { ...base.vision, loanConfirmed, cash: cleanCash({ openingCash: 0, ...settings }) };
  const result = cashPath({ ...base.plan, years }, vision);
  const annual = annualCash(years, vision);
  for (const [i, y] of result.years.entries()) {
    assert.equal(y.months.length, 12);
    assert.equal(y.cashChange, total(y.months.map(m => m.receipts - m.payments)));
    assert.equal(y.closing, total([y.opening, y.cashChange]));
    assert.equal(y.closing, annual[i].cumulativeCash);
    assert.equal(y.cashChange, annual[i].cashChange);
    assert.equal(y.cashChange, total([y.net, -y.unconfirmedIncome, y.claimTiming, y.draw, -y.loanFee, -y.principal, -y.deposit]));
    if (i) assert.equal(y.opening, result.years[i - 1].closing);
    assert.equal(y.pending, total([result.years[i - 1]?.pending ?? 0, years[i].publicFunding, ...y.months.map(m => -m.publicReceived)]));
  }
  return result;
}

// A June claim follows the service date into July. The family advance is received once,
// applied as service is provided and never counted as a second cash installment.
{
  const years = [year({ tuition: 12000, publicFunding: 12000 }), year({ fiscalYear: 2029 })];
  const settings = { familyPrepayment: 12000, publicLagMonths: 1, serviceMonths: 12 };
  const [a, b] = run(years, settings).years;
  assert.equal(a.months[0].familyReceived, 12000);
  assert.equal(a.months[3].advance, 8000);
  assert.equal(a.months[1].familyReceived, 0);
  assert.equal(a.months[0].publicEarned, 1000);
  assert.equal(a.months[0].publicReceived, 0);
  assert.equal(a.pending, 1000);
  assert.equal(a.cashChange, 23000);
  assert.equal(a.net, 24000);
  assert.equal(b.months[0].label, "Jul 2029");
  assert.equal(b.months[0].publicReceived, 1000);
  assert.equal(b.pending, 0);
  assert.equal(b.closing, 24000);
  const delayed = run(years, { ...settings, publicLagMonths: 2 }).years;
  assert.equal(delayed[0].net, a.net);
  for (const i of [0, 1]) {
    assert.deepEqual([a, b][i].months.map(m => m.delayedClosing), delayed[i].months.map(m => m.closing));
  }
}

// Ordering is an exposure, not a new debit. Both paths have the same immediate shortfall.
for (const [net, expected] of [[800, 5640], [-200, -360]]) {
  const path = run([year({ tuition: 12 * (10000 + net), personnel: 120000 })], {
    openingCash: 840, reserve: 1000, fiscalStartMonth: 9, serviceMonths: 12, debitBeforeReceipts: 900,
  });
  const first = path.years[0];
  assert.equal(first.months[0].debitGap, 60);
  assert.equal(first.months[5].label, "Feb 2029");
  assert.equal(first.months[5].closing, expected);
  assert.equal(first.months[0].payments, 10000);
  if (net < 0) {
    assert.equal(first.firstNegative, "Jan 2029");
    assert.equal(first.recovered, null);
  } else assert.equal(first.firstTight, null);
}
const uneven = cashPressure([90, 120, 40, 100, 200].map((closing, i) => ({ label: String(i), closing })), 100);
assert.equal(uneven?.recovered, "3");
assert.equal(uneven?.monthsBelow, 2);
assert.equal(uneven?.shortfall, 60);

// Fixed costs, a refundable deposit, reimbursable work and debt each affect cash only once.
{
  const years = [year({ draw: 100000, loanFee: 1000, startup: 8000, deposit: 5000, temporaryFloat: 3400 }),
    year({ fiscalYear: 2029, principal: 25000, interest: 1200, otherExpenses: 1200 })];
  const draft = run(years);
  const confirmed = run(years, {}, true);
  const [a, b] = draft.years;
  assert.equal(a.months[0].closing, 82600);
  assert.equal(a.closing, 86000);
  assert.equal(a.net, -8000);
  assert.equal(a.without.low, -16400);
  assert.equal(b.closing, 59800);
  assert.equal(b.debt, 75000);
  assert.equal(b.months[11].withoutLoan, -13000);
  assert.equal(draft.pressure?.low, -16400);
  assert.equal(confirmed.pressure?.low, 59800);
  assert.equal(confirmed.years[1].closing, b.closing);
}

// One annual amount can be earned and paid in different months. Reconcile to cents.
{
  const [a] = run([year({ tuition: 100.01, personnel: 200.02, facility: 500, rent: 500, rentMonths: 10 })],
    { payStartMonth: 8, payMonths: 10, serviceStartMonth: 9, serviceMonths: 9 }).years;
  assert.equal(a.months[0].payroll, 0);
  assert.equal(a.months[1].payroll, 20);
  assert.equal(a.months[1].facility, 0);
  assert.equal(a.months[2].facility, 50);
  assert.equal(a.months[1].familyEarned, 0);
  assert.equal(a.months[10].familyEarned, 11.13);
  assert.equal(a.months[10].payroll, 20.02);
  assert.equal(a.closing, -600.01);
}
assert.equal(cleanCash(null).openingCash, null);
assert.equal(cleanCash({ openingCash: 0 }).openingCash, 0);
assert.equal(cleanCash({ debitBeforeReceipts: 0 }).debitBeforeReceipts, 0);
assert.throws(() => cleanCash({ fiscalStartMonth: 0 }), /fiscalStartMonth/);
assert.throws(() => cleanCash({ familyPrepayment: -100 }), /familyPrepayment/);
assert.throws(() => cleanCash({ publicLagMonths: 0.5 }), /publicLagMonths/);
assert.throws(() => cleanCash({ reserve: Infinity }), /reserve/);

// The reviewed annual detail supersedes a previous estimate of interest. Weighted asks
// can still appear in a budget, but none of them covers payroll.
{
  const [a] = run([year({
    interest: 1200, interestByMonth: Array(12).fill(300), otherExpenses: 1200,
    otherIncome: 3600, unconfirmedIncome: 2400,
  })]).years;
  assert.equal(a.net, 2400);
  assert.equal(a.months[0].interest, 100);
  assert.equal(a.closing, 0);
  assert.equal(a.receipts, 1200);
}

// Exercise fiscal years that do and do not overlap the end of a teaching term.
for (const fiscalStartMonth of [1, 4, 7, 9]) for (const publicLagMonths of [0, 2, 12]) {
  for (const serviceMonths of [9, 10, 11, 12]) {
    const inputs = { tuition: 15743.83, publicFunding: 876.44, fees: 400, summerFees: 100,
      membership: 4920.05, personnel: 4000.12, otherExpenses: 5420.33, summerCost: 100 };
    const result = run([year(inputs), year({ ...inputs, fiscalYear: 2029 })], {
      serviceMonths, fiscalStartMonth, publicLagMonths, familyPrepayment: 123.11,
    });
    for (const y of result.years) {
      assert.equal(total(y.months.map(m => m.familyReceived)), inputs.tuition);
      assert.equal(total(y.months.map(m => m.publicEarned)), inputs.publicFunding);
      assert.equal(total(y.months.map(m => m.fees)), inputs.fees);
      assert.equal(total(y.months.map(m => m.dues)), inputs.membership);
      assert.equal(y.months.filter(m => m.familyEarned > 0).length, serviceMonths);
    }
  }
}

// Exercise the real public preview path too. A draft and its monthly report must reconcile.
const projected = visionResult({}, null, {
  ...base.vision, mixVoucher: 25, subsidyPerStudent: 8000, loanAmount: 100000, loanFeePct: 1,
  cash: { openingCash: 1234.56, publicLagMonths: 2, familyPrepayment: 250, serviceMonths: 12 },
});
assert.equal(projected.cash.years[0].months[0].loanFee, 1000);
const before = structuredClone(projected.answers);
const detail = fromExercises(projected.answers);
detail.fundraising.institutions.push({
  name: "Example grant", ask: 1250, kind: "foundation", likelihood: 80,
  status: "applied", deadline: "", campaign: "", restricted: "no", note: "",
});
const amended = () => foundingPlan(projected.answers, 5, null, { index: 0, inputs: detail }).years[0];
const pending = amended();
assert.equal(pending.unconfirmedIncome, 1000);
assert.equal(pending.cashChange, projected.plan.years[0].cashChange);
detail.fundraising.institutions[0].status = "awarded";
const awarded = amended();
assert.equal(awarded.unconfirmedIncome, 0);
assert.equal(awarded.cashChange, total([pending.cashChange, 1250]));
assert.deepEqual(projected.answers, before);
for (const [index, y] of projected.plan.years.entries()) {
  const c = projected.cash.years[index];
  assert.equal(c.closing, y.cumulativeCash);
  assert.equal(c.cashChange, y.cashChange);
  assert.equal(c.debt, total(projected.plan.years.slice(0, index + 1).map(row => (row.draw ?? 0) - (row.principal ?? 0))));
  assert.equal(y.cashChange, total([y.net, y.draw ?? 0, -(y.loanFee ?? 0), -(y.principal ?? 0), -y.deposit,
    projected.cash.years[index - 1]?.pending ?? 0, -c.pending]));
}

const reserveCheck = (...amounts: number[]) => cashPressure(amounts.map((closing, i) => ({ label: String(i), closing })), 1000)!;
const brief = reserveCheck(840, 1000, 1010, 1100, 1200, 1300, 1400);
assert.equal(brief.shortfall, 160);
assert.equal(brief.monthsAfterRecovery, 6);
assert.equal(brief.negativeGap, 0);
const recurring = reserveCheck(500, 1000, 800, 700, 1200);
assert.equal(recurring.episodes, 2);
assert.equal(recurring.longest, 2);
assert.equal(recurring.shortfall, 500);
assert.equal(recurring.monthsAfterRecovery, 1);
assert.equal(reserveCheck(1000, 1000).episodes, 0);
assert.equal(reserveCheck(999).monthsAfterRecovery, 0);
const overdrawn = run([year({ startup: 1200.25 })], { reserve: 1000, openingCash: 1000 });
assert.equal(overdrawn.years[0].negativeGap, 200.25);
assert.equal(overdrawn.years[0].shortfall, 1200.25);
assert.match(overdrawn.insights[0].title, /negative/);
assert.match(overdrawn.insights[0].detail, /200.25 needed to reach zero/);

// A small summer dip with six months of recovery merits a different prompt than a deep one.
const bridge = (startup: number) => run([year({ startup, tuition: 10000 })],
  { openingCash: 1000, reserve: 1000, serviceStartMonth: 8, serviceMonths: 10 }).comparison!;
const shallow = bridge(160);
assert.equal(shallow.severity, "Brief dip with six months of growth");
assert.equal(bridge(500).severity, "At least half the reserve is used");
assert.equal(shallow.options[0].change, 160);
assert.equal(shallow.options[0].endChange, 0);
assert.equal(shallow.options[1].endChange, 160);
assert.equal(shallow.options[1].monthsBelow, 0);
assert.equal(overdrawn.comparison!.severity, "Cash goes negative");
const unknown = run([year({ startup: 200 })], { openingCash: null }).comparison!;
assert.equal(unknown.severity, "Check opening cash");
assert.deepEqual(unknown.options, []);
const timing = run([year({ publicFunding: 12000, personnel: 12000 })],
  { openingCash: 1000, serviceMonths: 12, publicLagMonths: 1 }).comparison!;
assert.equal(timing.base.low, 0);
assert.equal(timing.delayed.low, -1000);
assert.equal(timing.options[0].change, 1000);
assert.equal(timing.options[0].endChange, 1000);
assert.equal(timing.severity, "A delay could make cash negative");
const proposed = run([year({ draw: 1500, publicFunding: 12000, personnel: 12000 })],
  { serviceMonths: 12 }).comparison!;
assert.equal(proposed.base.low, 0);
assert.equal(proposed.delayed.low, -1000);
assert.equal(proposed.options[0].change, 1500);
assert.equal(proposed.rule, "cash-timing-v2");

// Pebblebloom. Payroll fits and month end looks healthy, but rent can clear first.
const ordered = (debitBeforeReceipts: number | null) => run([year({
  personnel: 22000, rent: 72000, facility: 72000, publicFunding: 14000,
})], { openingCash: 26000, payMonths: 1, payStartMonth: 7, serviceStartMonth: 7,
  serviceMonths: 1, debitBeforeReceipts });
const july = ordered(null).years[0].months[0];
assert.equal(july.closing, 12000);
assert.equal(july.debitGap, 0);
assert.equal(july.payrollRentGap, 2000);
assert.equal(ordered(0).years[0].months[0].payrollRentGap, 0);
assert.equal(ordered(28000).years[0].months[0].debitGap, 2000);
const waiver = ordered(null).comparison!.options.find(o => o.title.includes("base rent"))!;
assert.equal(waiver.endChange, 6000);
assert.equal(waiver.change, 6000);
assert.equal(ordered(null).years[0].months[0].closing, july.closing);
// Lanternfern. A smaller licensed cohort can reverse the result even if rent is unchanged.
// The fixture uses net contribution per place and holds staffing and overhead constant.
const capacityCase = (places: number) => run([year({ students: places, seats: places,
  tuition: places * 12000, facility: 42000, personnel: 168000 })], { serviceMonths: 12 });
assert.equal(capacityCase(20).years[0].cashChange, 30000);
assert.equal(capacityCase(16).years[0].cashChange, -18000);
assert.equal(capacityCase(16).comparison!.base.negativeGap, 18000);
console.log("Monthly cash path checks passed.");

const startRisk = (settings: Partial<CashSettings> = {}) => run([
  year({ students: 10, tuition: 12000, publicFunding: 12000, personnel: 24000 }),
], { serviceMonths: 12, openingCash: 1500, reserve: 1000, ...settings }).comparison!.enrollment;
const risk = startRisk()!;
assert.equal(risk.short.endChange,-200);
assert.equal(risk.longer.endChange,-600);
assert.equal(risk.combined!.endChange,-1600);
assert.equal(risk.combined!.low.closing,-100);
assert.equal(risk.combined!.low.waiting,1000);
assert.equal(risk.combined!.low.missed,600);
assert.equal(risk.longer.gap,100);
assert.equal(risk.combined!.gap,1100);
assert.equal(startRisk({publicLagMonths:12})!.longer.endChange,-300);
assert.equal(startRisk({familyPrepayment:100}),null);
assert.equal(startRisk({openingCash:null}),null);
assert.equal(run([year({students:0})]).comparison!.enrollment,null);
assert.equal(run([year({students:1,tuition:100})]).comparison!.enrollment!.combined,null);
