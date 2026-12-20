// Planning only. Projected transactions never touch payroll, a bank or a family ledger.
import { enrollmentRisk } from "./enrollmentRisk";
import { z } from "zod";
import type { FoundingPlan, FoundingYear } from "./founding";
import type { Vision } from "./vision";

const cents = (amount: number) => Math.round(amount * 100);
const dollars = (amount: number) => amount / 100;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const amount = z.number().finite().min(0).max(1e9).transform(n => dollars(cents(n)));
const month = z.number().int().min(1).max(12);
const settings = z.object({
  openingCash: z.number().finite().min(-1e9).max(1e9).transform(n => dollars(cents(n))).nullable().default(null),
  reserve: amount.default(0),
  fiscalStartMonth: month.default(7),
  serviceStartMonth: month.nullable().default(null),
  serviceMonths: month.nullable().default(null),
  publicLagMonths: z.number().int().min(0).max(12).default(0),
  payStartMonth: month.nullable().default(null),
  payMonths: month.default(12),
  familyPrepayment: amount.default(0),
  debitBeforeReceipts: amount.nullable().default(null),
});
export type CashSettings = z.infer<typeof settings>;

export function cleanCash(raw: unknown): CashSettings {
  const result = settings.safeParse(raw ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error("Check the cash setting " + issue.path.join(" ") + ". " + issue.message);
  }
  return result.data;
}

// Whole cents, with the remainder in the final installment. Never create a negative final payment.
function installment(total: number, index: number, count: number) {
  if (index < 0 || index >= count) return 0;
  const regular = Math.trunc(total / count);
  return index === count - 1 ? total - regular * (count - 1) : regular;
}

// An annual budget line can be edited after creating a draft. Never apply an old
// monthly schedule if it no longer reconciles to the reviewed annual amount.
function debtSchedule(total: number, monthly?: number[]) {
  const amounts = monthly?.map(cents);
  if (amounts?.length === 12 && amounts.reduce((a, b) => a + b, 0) === total) return amounts;
  return Array.from({ length: 12 }, (_, i) => installment(total, i, 12));
}

type Balance = { label: string; closing: number };

// A brief return to the reserve differs from staying above it for the rest of the forecast.
export function cashPressure(rows: readonly Balance[], reserve: number) {
  if (!rows.length) return null;
  const below = rows.filter(m => m.closing < reserve);
  // Count separate dips and their duration. Recovery is bounded by the forecast horizon.
  let episodes = 0, streak = 0, longest = 0, lastIndex = -1;
  rows.forEach((row, i) => {
    if (row.closing >= reserve) { streak = 0; return; }
    if (!streak) episodes++;
    longest = Math.max(longest, ++streak);
    lastIndex = i;
  });
  const last = below.at(-1);
  const sustained = last && rows[lastIndex + 1];
  const low = rows.reduce((a, b) => a.closing <= b.closing ? a : b);
  return {
    firstTight: below[0]?.label ?? null,
    firstNegative: rows.find(m => m.closing < 0)?.label ?? null,
    monthsBelow: below.length, episodes, longest,
    monthsAfterRecovery: sustained ? rows.length - lastIndex - 1 : 0,
    negativeGap: dollars(Math.max(0, -cents(low.closing))),
    lowMonth: low.label, low: low.closing,
    shortfall: dollars(Math.max(0, cents(reserve) - cents(low.closing))),
    recovered: sustained?.label ?? null,
  };
}

function calendar(v: Vision) {
  const weeks = Math.max(0, ...v.rooms.map(r => r.weeks));
  const suggestedStart = weeks >= 48 ? 7 : weeks > 40 ? 8 : 9;
  const start = v.cash.serviceStartMonth ?? suggestedStart;
  const count = v.cash.serviceMonths ?? (weeks >= 48 ? 12 : weeks > 40 ? 11 : weeks > 36 ? 10 : 9);
  const months = Array.from({ length: 12 }, (_, i) => (v.cash.fiscalStartMonth - 1 + i) % 12 + 1);
  const service = months.filter(m => (m - start + 12) % 12 < count);
  const summer = months.filter(m => !service.includes(m));
  return { start, suggestedStart, count, months, service, summer };
}

// The annual plan supplies every amount. This pass owns timing, including a receivable that
// crosses a fiscal boundary. Both the five-year totals and month detail call this same function.
function schedule(years: FoundingYear[], v: Vision) {
  const { cash } = v;
  const term = calendar(v);
  const claims: number[] = [];
  let pending = 0;
  let balance = cents(cash.openingCash ?? 0);
  let debt = 0;
  let withoutLoan = balance;
  const pay = term.months.filter(m => (m - (cash.payStartMonth ?? cash.fiscalStartMonth) + 12) % 12 < cash.payMonths);
  return years.map((year, y) => {
    const opening = balance;
    const openingClaims = pending;
    const tuition = cents(year.tuition);
    const prepayment = y === 0 ? Math.min(cents(cash.familyPrepayment), Math.max(0, tuition)) : 0;
    let advance = prepayment;
    const summer = cents(year.summerFees ?? 0);
    const summerCost = cents(year.summerCost ?? 0);
    // Annual line editing also permits rent quoted for part of a month.
    const paidMonths = Math.ceil(Math.min(12, Math.max(0, year.rentMonths ?? 12)));
    const rent = cents(year.rent ?? 0);
    const membership = cents(year.membership ?? 0);
    const interest = cents(year.interest ?? 0);
    const principalSchedule = debtSchedule(cents(year.principal ?? 0), year.principalByMonth);
    const interestSchedule = debtSchedule(interest, year.interestByMonth);
    const overhead = cents(year.totalExpenses) - cents(year.startup) - cents(year.personnel)
      - cents(year.facility) - membership - interest - summerCost;
    const excluded = cents(year.unconfirmedIncome ?? 0);
    const otherIncome = cents(year.totalIncome) - tuition - cents(year.fees) - cents(year.publicFunding) - excluded;
    let received = 0, paid = 0;
    const months = term.months.map((m, i) => {
      const offset = y * 12 + i;
      const startOfMonth = balance;
      const beforeReceipts = v.loanConfirmed ? startOfMonth : withoutLoan;
      const annual = (amount: number) => installment(amount, i, 12);
      const inTerm = (amount: number) => installment(amount, term.service.indexOf(m), term.count);
      const earned = inTerm(tuition);
      const applied = Math.min(advance, Math.max(0, earned));
      advance -= applied;
      const families = earned - applied + (i === 0 ? prepayment : 0);
      const offTerm = (amount: number) => term.summer.length
        ? installment(amount, term.summer.indexOf(m), term.summer.length) : annual(amount);
      const fees = inTerm(cents(year.fees) - summer) + offTerm(summer);
      const other = annual(overhead) + offTerm(summerCost);
      const claim = inTerm(cents(year.publicFunding));
      claims[offset + cash.publicLagMonths] = claim;
      const publicReceived = claims[offset] ?? 0;
      pending += claim - publicReceived;

      const payroll = installment(cents(year.personnel), pay.indexOf(m), pay.length);
      const rentPayment = installment(rent, i - (12 - paidMonths), paidMonths);
      const facility = rentPayment + annual(cents(year.facility) - rent);
      const dues = inTerm(membership);
      const loanInterest = interestSchedule[i];
      const principal = principalSchedule[i];
      const draw = i === 0 ? cents(year.draw ?? 0) : 0;
      const fee = i === 0 ? cents(year.loanFee ?? 0) : 0;
      debt += draw - principal;
      const startup = i === 0 ? cents(year.startup) : 0;
      const deposit = i === 0 ? cents(year.deposit) : 0;
      // Facilities assumes reimbursement within the year. Use its final month until timing is known.
      const work = i === 0 ? cents(year.temporaryFloat) : 0;
      const reimbursement = i === 11 ? cents(year.temporaryFloat) : 0;
      const receipts = families + fees + publicReceived + annual(otherIncome) + draw + reimbursement;
      const payments = payroll + facility + other + dues + loanInterest + principal + fee + startup + deposit + work;
      received += receipts;
      paid += payments;
      balance += receipts - payments;
      withoutLoan += receipts - draw - (payments - loanInterest - principal - fee);
      // This is an ordering test on a subset of the month's costs, never another expense.
      const earlyDebit = cash.debitBeforeReceipts === null ? payroll : cents(cash.debitBeforeReceipts);
      // A second timing check can catch a shortfall even when payroll alone clears.
      // An explicit debit (including zero) replaces both timing checks.
      const payrollRentGap = cash.debitBeforeReceipts === null && payroll > 0 && rentPayment > 0
        && beforeReceipts >= payroll ? Math.max(0, payroll + rentPayment - beforeReceipts) : 0;
      const gap = earlyDebit > 0 ? Math.max(0, earlyDebit - beforeReceipts) : 0;
      const dateYear = year.fiscalYear && year.fiscalYear + Number(m < cash.fiscalStartMonth);
      const label = monthNames[m - 1] + (dateYear ? " " + dateYear : " · Year " + (y + 1));
      return {
        label, opening: dollars(startOfMonth), receipts: dollars(receipts), payments: dollars(payments),
        closing: dollars(balance), withoutLoan: dollars(withoutLoan), earlyDebit: dollars(earlyDebit), debitGap: dollars(gap),
        familyEarned: dollars(earned), familyReceived: dollars(families), advance: dollars(advance), fees: dollars(fees),
        publicEarned: dollars(claim), publicReceived: dollars(publicReceived), pending: dollars(pending),
        otherIncome: dollars(annual(otherIncome)), draw: dollars(draw), reimbursement: dollars(reimbursement),
        payroll: dollars(payroll), baseRent: dollars(rentPayment), payrollRentGap: dollars(payrollRentGap), facility: dollars(facility), dues: dollars(dues), other: dollars(other),
        startup: dollars(startup), deposit: dollars(deposit), work: dollars(work), loanFee: dollars(fee),
        principal: dollars(principal), interest: dollars(loanInterest), debt: dollars(debt),
        // If *all* public receipts clear one month later, only this month's receipt is still missing.
        delayedClosing: dollars(balance - publicReceived),
      };
    });
    const pressure = cashPressure(months, cash.reserve)!;
    const delayed = cashPressure(months.map(m => ({ label: m.label, closing: m.delayedClosing })), cash.reserve)!;
    const without = cashPressure(months.map(m => ({ label: m.label, closing: m.withoutLoan })), cash.reserve)!;
    return {
      label: year.label, fiscalYear: year.fiscalYear, months, opening: dollars(opening), closing: dollars(balance), net: year.net,
      receipts: dollars(received), payments: dollars(paid), cashChange: dollars(received - paid),
      pending: dollars(pending), debt: dollars(debt), prepayment: dollars(prepayment),
      claimTiming: dollars(openingClaims - pending), deposit: year.deposit,
      draw: year.draw ?? 0, loanFee: year.loanFee ?? 0, principal: year.principal ?? 0,
      ...pressure, delayed, without, unconfirmedIncome: dollars(excluded),
    };
  });
}

export function annualCash(years: FoundingYear[], v: Vision) {
  return schedule(years, v).map(y => ({ cashChange: y.cashChange, cumulativeCash: y.closing }));
}

type Insight = {
  title: string;
  detail: string;
  action: string;
  section: "cash" | "pay" | "costs" | "enrollment" | "tuition" | "space";
};

// Each trial starts from the same saved assumptions. Model timing in whole cents,
// retaining cash beyond the last service month and any outstanding public claims.
function compareCash(plan: FoundingPlan, v: Vision, rows: ReturnType<typeof schedule>[number]["months"], tentative: boolean) {
  if (!rows.length) return null;
  const { reserve, openingCash, publicLagMonths } = v.cash;
  const baseline = rows.map(m => ({ label: m.label, closing: tentative ? m.withoutLoan : m.closing }));
  const base = cashPressure(baseline, reserve)!;
  const delayed = cashPressure(rows.map((m, i) => ({
    label: m.label, closing: dollars(cents(baseline[i].closing) - cents(m.publicReceived)),
  })), reserve)!;
  const lowIndex = baseline.findIndex(m => m.label === base.lowMonth);
  const following = baseline.slice(lowIndex + 1, lowIndex + 7);
  const rebuilding = following.filter((m, i) => m.closing > baseline[lowIndex + i].closing).length;
  const severity = openingCash === null ? "Check opening cash"
    : base.firstNegative ? "Cash goes negative"
    : !base.firstTight ? delayed.firstNegative ? "A delay could make cash negative"
      : delayed.firstTight ? "A delay could use the reserve" : "Month-end reserve covered in both cases"
    : !base.recovered || base.episodes > 1 || base.longest > 1 ? "Reserve gap persists or returns"
    : base.shortfall >= reserve / 2 ? "At least half the reserve is used"
    : following.length === 6 && rebuilding === 6 && !delayed.firstNegative ? "Brief dip with six months of growth"
    : "Check the recovery";
  const trial = (title: string, detail: string, balances: Balance[]) => {
    const p = cashPressure(balances, reserve)!;
    return { title, detail, low: p.low, month: p.lowMonth, monthsBelow: p.monthsBelow,
      change: dollars(cents(p.low) - cents(base.low)), endChange: dollars(cents(balances.at(-1)!.closing) - cents(baseline.at(-1)!.closing)) };
  };
  const options: ReturnType<typeof trial>[] = [];
  const reschedule = (changes: Partial<CashSettings>) =>
    schedule(plan.years, { ...v, cash: { ...v.cash, ...changes } }).flatMap(y =>
      y.months.map(m => ({ label: m.label, closing: tentative ? m.withoutLoan : m.closing })));
  if (tentative) options.push(trial("If the proposed loan closes",
    "Includes the planned draw, fees, interest and principal payments.", rows));
  if (publicLagMonths && rows.some(m => m.publicEarned > 0)) options.push(trial(
    "Receive public funding one month sooner", "Check claim dates with the payer. Earnings stay the same.",
    reschedule({ publicLagMonths: publicLagMonths - 1 })));
  if (openingCash !== null && base.shortfall > 0) {
    const available = Math.max(0, cents(plan.years[0].tuition) - cents(v.cash.familyPrepayment));
    const advance = Math.min(available, cents(base.shortfall), cents(1e9) - cents(v.cash.familyPrepayment));
    if (advance > 0) {
      const earlier = reschedule({ familyPrepayment: dollars(cents(v.cash.familyPrepayment) + advance) });
      if (earlier.some((m,i) => m.closing !== baseline[i].closing)) options.push(trial(
        "Collect " + usd.format(dollars(advance)) + " more tuition in advance",
        "Voluntary payment in the first month, credited against later bills. No extra income.", earlier));
    }
    const firstGap = baseline.findIndex(b => b.closing < reserve);
    const rentIndex = rows.findIndex(m => m.baseRent > 0);
    if (rentIndex >= 0 && rentIndex <= lowIndex) {
      const rent = rows[rentIndex];
      options.push(trial("Negotiate one free month of base rent",
        usd.format(rent.baseRent) + " waived in " + rent.label + ". This assumes a waiver in writing, with no later repayment or change to other charges.",
        baseline.map((m,i) => ({ label: m.label, closing: i < rentIndex ? m.closing : dollars(cents(m.closing) + cents(rent.baseRent)) }))));
    }
    options.push(trial("Secure a " + usd.format(base.shortfall) + " unrestricted grant",
      "One payment before the first shortfall. Assumes new funding with no restrictions or added costs. Future income is unchanged.",
      baseline.map((m,i) => ({ label: m.label, closing: i < firstGap
        ? m.closing : dollars(cents(m.closing) + cents(base.shortfall)) }))));
  }
  return { rule: "cash-timing-v2", severity, reserve, openingCash, publicLagMonths, tentative, base, delayed,
    enrollment: openingCash === null ? null : enrollmentRisk(
      rows.map((m,i) => ({ ...m, closing: baseline[i].closing })), plan.years[0].students, publicLagMonths, reserve, v.cash.familyPrepayment),
    following: following.length, rebuilding, options };
}

export function cashPath(plan: FoundingPlan, v: Vision) {
  const years = schedule(plan.years, v);
  const all = years.flatMap(y => y.months);
  const firstDebit = all.find(m => m.debitGap > 0 || m.payrollRentGap > 0);
  const tentative = !v.loanConfirmed && all.some(m => m.draw > 0);
  const pressure = cashPressure(all.map(m => ({
    label: m.label, closing: tentative ? m.withoutLoan : m.closing,
  })), v.cash.reserve);
  const insights: Insight[] = [];
  const term = calendar(v);
  const first = years[0], last = years.at(-1);
  const steady = plan.years.at(-1);
  const money = (value: number) => usd.format(value);
  if (first && last && steady && pressure) {
    const excess = plan.years.find(y => y.students > y.seats);
    const coverage = plan.years.find(y => (y.coverageHours ?? 0) > 0);
    if (excess) {
      insights.push({
        title: "Enrollment exceeds planned places",
        detail: excess.label + " has " + excess.students + " children for " + excess.seats
          + " places. Check each room’s capacity and adult coverage before relying on the additional tuition.",
        action: "Review places", section: "enrollment",
      });
    }
    if (coverage) {
      insights.push({
        title: "Who can cover the additional hours?",
        detail: coverage.label + " includes " + coverage.coverageHours
          + " extra paid hours. Check availability and qualifications, or compare a shorter day.",
        action: "Review coverage", section: "pay",
      });
    }
    if (steady.students && !steady.tuition && !steady.publicFunding) {
      insights.push({
        title: "How will the planned places be funded?",
        detail: "The last year has children but no tuition or public funding. Check projected rates and who will pay before comparing cash.",
        action: "Review funding", section: "tuition",
      });
    } else if ((steady.fullRentShare ?? 0) >= 20) {
      insights.push({
        title: "Check the rent before committing",
        detail: "At full enrollment, base rent takes " + steady.fullRentShare
          + "% of operating expenses. Compare a smaller space or a lower quote.",
        action: "Review space", section: "space",
      });
    }
    if (v.cash.openingCash === null) {
      insights.push({
        title: "How much is available before the first bill?",
        detail: "This estimate starts at $0. Enter usable cash after restrictions, before the costs shown here.",
        action: "Check opening cash", section: "cash",
      });
    }
    if (firstDebit) {
      const type = firstDebit.payrollRentGap ? "the combined payroll and rent payment" : v.cash.debitBeforeReceipts === null ? "payroll" : "the early debit";
      insights.push({
        title: "Check the order of payments in " + firstDebit.label,
        detail: "If " + type + " clears before receipts, the gap is " + money(firstDebit.payrollRentGap || firstDebit.debitGap)
          + (tentative ? " without the proposed loan." : ".") + " Verify the bank cutoff and which funds can clear first.",
        action: "Review cash timing", section: "cash",
      });
    }
    if (tentative) {
      insights.push({
        title: "What happens if the loan waits?",
        detail: "Without borrowing or its payments, the first year ends at " + money(first.months[11].withoutLoan)
          + ". Verify the draw conditions and date before committing.",
        action: "Review borrowing", section: "costs",
      });
    }
    if (pressure.firstTight) {
      const negative = pressure.firstNegative;
      const recurring = pressure.episodes > 1;
      const months = pressure.monthsBelow === 1 ? "1 month" : pressure.monthsBelow + " months";
      const recovery = pressure.recovered
        ? " From " + pressure.recovered + ", the remaining " + (pressure.monthsAfterRecovery === 1
          ? "month meets the goal." : pressure.monthsAfterRecovery + " months meet the goal.")
        : " The forecast ends below the goal.";
      const followUp = negative ? " Check what must be paid before the next receipt."
        : recurring || !pressure.recovered ? " Compare regular payments with reliable income."
        : " Check when the next receipts will clear.";
      const insight: Insight = {
        title: negative ? "Cash turns negative in " + negative
          : recurring ? "Cash dips below the reserve more than once" : "Below the reserve in " + pressure.firstTight,
        detail: (tentative ? "Without the proposed loan, cash" : "Cash") + " is below the goal for " + months
          + ". The largest gap to the goal is " + money(pressure.shortfall) + " in " + pressure.lowMonth + "."
          + (negative ? " That includes " + money(pressure.negativeGap) + " needed to reach zero." : "")
          + recovery + followUp,
        action: negative ? "Review cash timing" : recurring || !pressure.recovered ? "Review ongoing costs" : "Check receipt dates",
        section: negative || (!recurring && pressure.recovered) ? "cash" : "costs",
      };
      // Only the first insight appears in the sidebar. Avoid presenting an assumed zero as known.
      if (negative && v.cash.openingCash !== null) insights.unshift(insight);
      else insights.push(insight);
    }
    if (last.cashChange < 0 && last.cashChange + (steady.principal ?? 0) >= 0) {
      insights.push({
        title: "Check the repayment schedule",
        detail: "Principal of " + money(steady.principal ?? 0) + " moves the last year’s cash change below zero. Verify the repayment dates.",
        action: "Check loan terms", section: "costs",
      });
    } else if (!excess && last.net < 0) {
      const open = steady.seats > steady.students;
      insights.push({
        title: "Recurring costs exceed income",
        detail: "The final year falls short by " + money(-last.net) + ". " + (open
          ? "Check which open places could be filled with current staffing and permissions."
          : "All planned places are filled. Test the price mix against family budgets before changing it."),
        action: open ? "Review enrollment" : "Review tuition", section: open ? "enrollment" : "tuition",
      });
    }
    if (!insights.length) {
      insights.push({
        title: "Check the lowest month",
        detail: pressure.lowMonth + " ends at " + money(pressure.low) + ". Verify the payment dates behind that estimate.",
        action: "See monthly cash", section: "cash",
      });
    }
  }
  return {
    years, pressure, tentative, insights, comparison: compareCash(plan, v, all, tentative),
    serviceStartMonth: term.start, suggestedStart: term.suggestedStart, serviceMonths: term.count,
  };
}
