// The founding five-year plan (Matt, Dec 13 2026: the school profile is really the school's founding plan, its first
// five years). Built from the same answers as Wildflower's Budget Planning Exercises sheet: each year is the first
// draft budget those answers make for that year (enrollment from the year-by-year estimate, staff from the
// startup-years table), in today's dollars. Pure functions, no database.

import type { FacilityDraft } from "@shared/facilities/workingPlan";
import { compute, fiscalLabel, fromExercises, loanCheck, prePayrollCost, totalCapacity, type Question } from "./model";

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

export function foundingPlan(answers: Record<string, unknown>, count = 5, facilityDraft: FacilityDraft | null = null): FoundingPlan {
  const first = num(answers.firstYear);
  const years: FoundingYear[] = [];
  const opening = fromExercises(answers, 0, facilityDraft);
  const otherStartup = Math.round(num(answers.startupCosts));
  let cumulative = 0;
  let cumulativeCash = 0;
  for (let y = 0; y < count; y++) {
    const i = y === 0 ? opening : fromExercises(answers, y, facilityDraft);
    const c = compute(i);
    const sum = (lines: { name: string; amount: number }[], names: Set<string>) => lines.filter((l) => names.has(l.name)).reduce((n, l) => n + l.amount, 0);
    const tuition = sum(c.income, new Set(["Tuition (full rates)", "Flexible tuition and aid"]));
    const publicFunding = sum(c.income, new Set(i.publicFunding.map((f) => f.name)));
    const fees = sum(c.income, new Set(i.tuition.fees.map((f) => f.name)));
    const personnel = sum(c.expenses, new Set(["Salaries", "Payroll taxes and benefits"]));
    const facility = sum(c.expenses, new Set(["Rent", "Utilities and other facility costs"]));
    const prePayroll = y === 0 ? prePayrollCost(answers) : 0;
    const initial = y === 0 ? facilityDraft : null;
    const preRent = y === 0 ? Math.round(initial?.beforeOpening ?? i.facilities.rentMonthly * Math.min(24, num(answers.rentMonthsBefore))) : 0;
    const requiredWorkNet = Math.round(initial?.requiredWorkNet ?? 0);
    // A later edit to startup costs cannot turn the remaining amount negative.
    const startupOverlap = Math.min(otherStartup, Math.round(initial?.startupOverlap ?? 0));
    const startup = y === 0 ? otherStartup - startupOverlap + prePayroll + preRent + requiredWorkNet : 0;
    const deposit = Math.round(initial?.deposit ?? 0);
    const temporaryFloat = Math.round(initial?.temporaryFloat ?? 0);
    const assumedLease = facilityDraft?.years[y].assumed ?? false;
    const totalExpenses = c.totalExpenses + startup;
    const net = c.totalIncome - totalExpenses;
    cumulative += net;
    // Assume the landlord reimburses during the opening year. Show the
    // temporary funding gap separately, before operating receipts can mask it.
    const cashChange = net - deposit;
    cumulativeCash += cashChange;
    const fy = first > 2000 && first < 2100 ? Math.floor(first) + y : null;
    years.push({
      index: y, label: fy ? fiscalLabel(fy) : `Year ${y + 1}`, fiscalYear: fy,
      students: c.students, seats: c.seats, fte: c.fte,
      tuition, publicFunding, fees, otherIncome: c.totalIncome - tuition - publicFunding - fees, totalIncome: c.totalIncome,
      personnel, facility, otherExpenses: c.totalExpenses - personnel - facility, startup, prePayroll, preRent, totalExpenses,
      deposit, temporaryFloat, cashChange, cumulativeCash, requiredWorkNet, startupOverlap, assumedLease,
      net, cumulative, incomePerStudent: c.perStudent.income, costPerStudent: c.students ? Math.round(totalExpenses / c.students) : 0,
    });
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
  if (!capacity) missing.push("your students each year (the first row)");
  if (!num(answers.firstYear)) missing.push("your first school year (the first column)");
  if (!years[0].tuition && !years[0].publicFunding) missing.push(charter ? "charter funding per pupil" : "your tuition");
  if (!num(answers.salaryTL1)) missing.push("teacher leader pay");
  // Use the same area as the budget. A planned rental size can be known
  // before the school has checked the per-child licensing minimum.
  if (!facilityDraft && (!num(answers.rentPerSqft) || !opening.facilities.squareFeet)) missing.push("space and rent");
  if (facilityDraft && facilityDraft.startupOverlap > num(answers.startupCosts)) {
    checks.push("Startup costs have changed. Review how much of the cost of this space is already budgeted.");
  }
  const firstAssumed = years.find(y => y.assumedLease);
  if (firstAssumed) checks.push(`From ${firstAssumed.label}, projected costs assume these lease terms continue. Check renewal terms.`);
  if (!num(answers.otherCostPerStudent)) missing.push("other running costs per student");
  if (!num(answers.payrollTaxPct)) missing.push("payroll taxes and benefits");
  return {
    years,
    fullIn: capacity ? years.find((y) => y.students >= capacity)?.label ?? null : null,
    breaksEvenIn: years.find((y) => y.totalIncome > 0 && y.net >= 0)?.label ?? null,
    lowestCumulative: Math.min(0, ...years.map((y) => y.cumulative)),
    lowestCumulativeCash: Math.min(0, ...years.map((y) => y.cumulativeCash)),
    peakStartupFundingNeed: years[0].startup + years[0].deposit + years[0].temporaryFloat,
    ready: !!capacity && (years[0].tuition > 0 || years[0].publicFunding > 0),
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
