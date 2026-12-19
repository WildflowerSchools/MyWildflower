// The founding five-year plan (Matt, Dec 13 2026: the school profile is really the school's founding plan, its first
// five years). Built from the same answers as Wildflower's Budget Planning Exercises sheet: each year is the first
// draft budget those answers make for that year (enrollment from the year-by-year estimate, staff from the
// startup-years table). Reviewed visions carry annual growth and financing. Pure functions, no database.

import type { FacilityDraft } from "@shared/facilities/workingPlan";
import { compute, fiscalLabel, fromExercises, fullEnrollmentInputs, loanCheck, prePayrollCost, totalCapacity, type Inputs, type Question } from "./model";
import { loanYear, membershipLine, money, openingCosts, staffingEstimate } from "./outlook";
import { annualCash } from "./cashPath";
import type { Vision } from "./vision";

export interface FoundingYear {
  index: number; label: string; fiscalYear: number | null;
  students: number; seats: number; fte: number;
  tuition: number; publicFunding: number; fees: number; otherIncome: number; totalIncome: number;
  // startup: the one-time costs before opening, counted in the first year: pay before opening (prePayroll), rent
  // before opening (preRent) and the other one-time costs.
  personnel: number; facility: number; otherExpenses: number; startup: number; prePayroll: number; preRent: number; totalExpenses: number;
  net: number; cumulative: number; incomePerStudent: number; costPerStudent: number;
  requiredWorkNet: number; startupOverlap: number; assumedLease: boolean;
  /** A refundable deposit affects cash only. The reimbursement gap is temporary. */
  deposit: number; temporaryFloat: number; cashChange: number; cumulativeCash: number;
  /** Integrated plans add estimates without changing historical results. */
  rent?: number; rentMonths?: number; fullRentShare?: number | null; unconfirmedIncome?: number;
  membership?: number; interest?: number; principal?: number; draw?: number; loanFee?: number; debtBalance?: number;
  principalByMonth?: number[]; interestByMonth?: number[];
  wages?: number; employerCosts?: number; fullTuition?: number[];
  adultsNeeded?: number; hours?: number; coverageHours?: number; summerFees?: number; summerCost?: number;
}
export interface FoundingPlan {
  years: FoundingYear[];
  /** The first year the school is full (students reach capacity), or null. */
  fullIn: string | null;
  /** The first year whose own net is zero or more, or null. */
  breaksEvenIn: string | null;
  /** The lowest running total across the years (below zero: what startup fundraising or a loan must cover). */
  lowestCumulative: number;
  /** Cash at year end, excluding any assumed return of the deposit. */
  lowestCumulativeCash: number;
  /** Before-opening funding if contractors must be paid before the landlord reimburses work. */
  peakStartupFundingNeed: number;
  /** Enough answers (capacity, and tuition or public funding) for the numbers to mean something. */
  ready: boolean;
  /** The answers the numbers still need, in plain words. */
  missing: string[];
  /** The Wildflower loan's income mix: at least a third low income and two thirds low to middle (independent schools). */
  loan: ReturnType<typeof loanCheck> | null;
  /** Things in the answers that don't agree, in plain words (the programs' students against the school's total). */
  checks: string[];
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,%\s]/g, "")) : NaN;
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};

/** Keep the chosen annual version in its own fiscal year when taking a board snapshot. */
export function foundingPlan(answers: Record<string, unknown>, count = 5, facilityDraft: FacilityDraft | null = null,
  detail?: { index: number; inputs: Inputs }): FoundingPlan {
  const v = answers.vision as Vision | undefined;
  const round = v ? money : Math.round;
  const first = num(answers.firstYear);
  const years: FoundingYear[] = [];
  const opening = detail?.index === 0 ? detail.inputs : fromExercises(answers, 0, facilityDraft);
  const costs = openingCosts(answers, prePayrollCost(answers), opening.facilities.rentMonthly, facilityDraft);
  let cumulative = 0;
  let cumulativeCash = 0;
  for (let y = 0; y < count; y++) {
    const edited = detail?.index === y;
    // A revised annual budget affects a later estimate, never a locked assessment.
    const i = edited ? detail.inputs : y === 0 ? opening : fromExercises(answers, y, facilityDraft, years[y - 2]?.totalIncome);
    const c = compute(i);
    const expense = (name: string) => c.expenses.find(l => l.name === name)?.amount ?? 0;
    const line = (name: string) => round(i.otherExpenses.find(l => l.name === name)?.amount ?? 0);
    const basedOnEnrollment = (lines: Inputs["publicFunding"]) =>
      round(lines.reduce((sum, l) => sum + round(l.perStudent * l.students), 0));
    const tuition = round(c.income[0].amount + (c.income[1]?.name === "Flexible tuition and aid" ? c.income[1].amount : 0));
    const publicFunding = basedOnEnrollment(i.publicFunding);
    const fees = basedOnEnrollment(i.tuition.fees);
    const personnel = round(expense("Salaries") + expense("Payroll taxes and benefits"));
    const facility = round(expense("Rent") + expense("Utilities and other facility costs"));
    const { prePayroll, preRent, requiredWorkNet, startupOverlap } = y === 0 ? costs :
      { prePayroll: 0, preRent: 0, requiredWorkNet: 0, startupOverlap: 0 };
    // Integrated annual drafts already carry the one-time cost as an editable line.
    const startup = y ? 0 : v ? line("One-time costs before opening") : costs.startup;
    const deposit = y ? 0 : round(facilityDraft?.deposit ?? 0);
    const temporaryFloat = y ? 0 : round(facilityDraft?.temporaryFloat ?? 0);
    const assumedLease = facilityDraft?.years[y]?.assumed ?? false;
    const totalExpenses = round(c.totalExpenses + (v ? 0 : startup));
    const net = round(c.totalIncome - totalExpenses);
    cumulative = round(cumulative + net);
    const cashChange = round(net - deposit);
    cumulativeCash = round(cumulativeCash + cashChange);
    const extra = v && {
      ...loanYear(v, y), ...staffingEstimate(i, v),
      unconfirmedIncome: Math.max(0, money(c.fundraising.total - i.fundraising.institutions
        .reduce((sum, grant) => sum + (grant.status === "awarded" ? grant.ask : 0), 0))),
      wages: expense("Salaries"), employerCosts: expense("Payroll taxes and benefits"),
      rent: expense("Rent"), rentMonths: i.facilities.rentMonths,
      membership: line(membershipLine), interest: line("Wildflower loan interest"),
      summerCost: line("Summer program costs"),
      summerFees: basedOnEnrollment(i.tuition.fees.filter(f => f.name === "Summer program")),
      fullTuition: i.tuition.rates.map(r => r.annual),
    };
    const fy = first > 2000 && first < 2100 ? Math.floor(first) + y : null;
    years.push({
      ...extra, index: y, label: !fy ? `Year ${y + 1}` : v?.cash.fiscalStartMonth === 1 ? String(fy) : fiscalLabel(fy), fiscalYear: fy,
      students: c.students, seats: c.seats, fte: c.fte,
      tuition, publicFunding, fees, otherIncome: round(c.totalIncome - tuition - publicFunding - fees), totalIncome: c.totalIncome,
      personnel, facility, otherExpenses: round(totalExpenses - personnel - facility - startup), startup, prePayroll, preRent, totalExpenses,
      deposit, temporaryFloat, cashChange, cumulativeCash, requiredWorkNet, startupOverlap, assumedLease,
      net, cumulative, incomePerStudent: c.perStudent.income, costPerStudent: c.students ? round(totalExpenses / c.students) : 0,
    });
  }
  if (v) {
    const cash = annualCash(years, v);
    years.forEach((year, k) => Object.assign(year, cash[k]));
    if (years[4]) {
      const full = fullEnrollmentInputs(answers, 4, facilityDraft, years[2].totalIncome);
      const expenses = compute(full).totalExpenses;
      const base = full.facilities.rentMonthly * full.facilities.rentMonths;
      const loanMissing = !v.loanAmount && ["Started", "Submitted", "Approved"].includes(String(answers.loanApplicationStage));
      years[4].fullRentShare = expenses && !loanMissing && detail?.index !== 4 ? money(base * 100 / expenses) : null;
    }
  }
  const charter = String(answers.kind ?? "").toLowerCase() === "charter";
  const capacity = totalCapacity(answers);
  const missing: string[] = [];
  const checks: string[] = [];
  const totals = Array.isArray(answers.enrollmentByYear) ? (answers.enrollmentByYear as unknown[]) : [];
  for (const y of years) {
    const said = totals[y.index];
    if (said !== null && said !== undefined && String(said).trim() !== "" && num(said) !== y.students) {
      checks.push(`Your programs add up to ${y.students} students in ${y.label}, not the ${num(said)} on the Students row.`);
      break;
    }
  }
  if (num(answers.capacity) && capacity > num(answers.capacity)) {
    checks.push(`The programs list ${capacity} places. Check the school’s ${num(answers.capacity)} planned places.`);
  }
  const over = years.find(y => capacity > 0 && y.students > capacity);
  if (over) checks.push(`${over.label} has ${over.students} students for ${capacity} planned places. Check enrollment or space.`);
  if (v) {
    if (v.rooms.some(r => !r.ratio)) checks.push("Verify the licensing ratio for each room. A room without a ratio has one adult in the cost estimate.");
    const extra = years.find(y => y.coverageHours);
    if (extra) checks.push(`${extra.label} includes ${extra.coverageHours} additional hours. Check shifts and qualifications before relying on this coverage.`);
    const share = years[4]?.fullRentShare;
    if (share != null && share > 13) checks.push(`Base rent is ${share}% of operating expenses at full enrollment. ${share >= 20 ? "Test a less expensive space before committing." : "Check the lease and other operating costs."}`);
  }
  if (!capacity) missing.push("your planned places");
  if (!num(answers.firstYear)) missing.push("your first school year (the first column)");
  const firstWithStudents = years.find(y => y.students > 0);
  const funded = !!firstWithStudents && (firstWithStudents.tuition > 0 || firstWithStudents.publicFunding > 0);
  if (!firstWithStudents) missing.push("the first year with students");
  if (!funded && (firstWithStudents || !capacity)) missing.push(charter ? "charter funding per pupil" : "your tuition");
  if (!num(answers.salaryTL1)) missing.push("teacher leader pay");
  // Use the same area as the budget. A planned rental size can be known
  // before the school has checked the per-child licensing minimum.
  if (!facilityDraft && (!num(answers.rentPerSqft) || !opening.facilities.squareFeet)) missing.push("space and rent");
  if (facilityDraft && facilityDraft.startupOverlap > num(answers.startupCosts)) {
    checks.push("Startup costs have changed. Review how much of the cost of this space is already budgeted.");
  }
  const firstAssumed = years.find(y => y.assumedLease);
  if (firstAssumed) checks.push(`From ${firstAssumed.label}, projected costs assume these lease terms continue. Check renewal terms.`);
  if (!v && !num(answers.otherCostPerStudent)) missing.push("other running costs per student");
  if (!v && !num(answers.payrollTaxPct)) missing.push("payroll taxes and benefits");
  return {
    years,
    fullIn: capacity ? years.find((y) => y.students >= capacity)?.label ?? null : null,
    breaksEvenIn: years.find((y) => y.totalIncome > 0 && y.net >= 0)?.label ?? null,
    lowestCumulative: Math.min(0, ...years.map((y) => y.cumulative)),
    lowestCumulativeCash: Math.min(0, ...years.map((y) => y.cumulativeCash)),
    peakStartupFundingNeed: round(years[0].startup + years[0].deposit + years[0].temporaryFloat),
    ready: !!capacity && funded,
    missing,
    loan: charter ? null : loanCheck(answers),
    checks,
  };
}

/** An answer as plain text, for the Google Sheet's assumptions tab. */
export function answerText(q: Question, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (q.type === "years" && Array.isArray(v)) {
    return v.map((x, n) => (x === null || x === "" ? null : `Year ${n + 1}: ${x}`)).filter(Boolean).join(", ");
  }
  if (q.type === "table" && Array.isArray(v)) {
    return (v as unknown[][])
      .filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim()))
      .map((r) => r.map((c, n) => (String(c ?? "").trim() ? `${n ? `${q.columns?.[n] ?? ""}: ` : ""}${String(c).trim()}` : "")).filter(Boolean).join(", "))
      .join("\n");
  }
  if (q.type === "money") return `$${num(v).toLocaleString("en-US")}`;
  if (q.type === "percent") return `${num(v)}%`;
  return String(v);
}
