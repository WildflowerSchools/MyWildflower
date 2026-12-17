// "Test a change" on an annual plan (outside review, item A; Matt, Dec 17 2026: "a more capable scenario builder").
// A teacher asks one plain question of a plan version: what if we have fewer children, open late, lose a few children
// part-way through the year, or pay a different rent? This file works the answer out and writes nothing. It reuses
// the plan's own arithmetic (./model compute), so a tested change and a draft saved from it can never disagree.
//
// What it changes and what it leaves alone:
//   children        each program's budgeted children (continuing). Per-child fees and public funding lines move in
//                   step. Seats, staff, pay and the aid mix stay as they are until someone changes them in the draft.
//   opening late    this year only: no tuition, fees or per-child funding for the months missed. Rent, pay and every
//                   other cost carry on.
//   children leaving this year only: that many children stop paying after a given month of the school year.
//   rent            the monthly rent, and utilities when given (continuing).
// Month-end cash is an estimate from the plan's yearly totals: per-child income arrives in the teaching months, other
// income and all costs are spread evenly over twelve months. It is shown only when a starting amount is given.

import { createHash } from "node:crypto";
import { cleanInputs, compute, type Inputs } from "./model";

/** The share of a year's income a school's space should cost at most: the Facilities Toolkit's guideline. */
export const RENT_GUIDELINE_PCT = 16;

export class ScenarioError extends Error {
  status = 400;
}

export interface Change {
  students: { program: string; students: number }[];
  openLateMonths: number;
  leaving: { children: number; afterMonth: number } | null;
  rentMonthly: number | null;
  utilitiesMonthly: number | null;
}
export interface Basis {
  /** Cash expected at the start of the first month, or null when not given (no month-end balances are shown). */
  startingCash: number | null;
  /** Calendar month (1 to 12) the school year's teaching starts in. */
  firstMonth: number;
  /** How many months of the year families pay for. */
  teachingMonths: number;
}
export interface Measures {
  students: number; seats: number;
  income: number; expenses: number; net: number;
  /** Rent, utilities and other costs of the space for the year. */
  spaceCost: number;
  /** A full year's income from families, public funding and other lines (not gifts): what the guideline is set against. */
  yearIncome: number;
  /** spaceCost as a percent of yearIncome, or null when there is no income to compare with. */
  spaceShare: number | null;
  /** The most the space could cost and stay within the guideline. */
  guidelineCost: number | null;
  /** How far the space is over the guideline (0 when within). */
  overGuideline: number | null;
  ratios: "ok" | "short" | "incomplete";
  outOfRatio: number;
}
export interface Month { month: number; label: string; before: number; after: number }
export interface Preview {
  change: Change; basis: Basis;
  before: Measures; after: Measures;
  /** This year's income lost to opening late and to children leaving (already taken out of after.income). */
  oneTime: { openingLate: number; leaving: number };
  months: Month[] | null;
  lowest: { before: { label: string; amount: number }; after: { label: string; amount: number } } | null;
  firstShort: { before: string | null; after: string | null } | null;
  sentences: string[];
  cautions: string[];
  counts: string[];
  digest: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const round = (n: number) => Math.round(n);
const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(round(n)).toLocaleString("en-US")}`;
const pctText = (n: number) => `${Math.round(n * 100) / 100}%`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const whole = (v: unknown, what: string, min: number, max: number): number => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new ScenarioError(`${what} needs a number.`);
  if (!Number.isInteger(n)) throw new ScenarioError(`${what} needs a whole number.`);
  if (n < min) throw new ScenarioError(min === 0 ? `${what} can't be less than zero.` : `${what} can't be less than ${min}.`);
  if (n > max) throw new ScenarioError(`${what} can't be more than ${max}.`);
  return n;
};
const amount = (v: unknown, what: string): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new ScenarioError(`${what} needs a dollar amount.`);
  if (n < 0) throw new ScenarioError(`${what} can't be less than zero.`);
  if (n > 1e7) throw new ScenarioError(`${what} is too large.`);
  return Math.round(n * 100) / 100;
};

/** The school-year basis as given, with the usual September start and ten paid months when not given. */
export function cleanBasis(raw: any): Basis {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    startingCash: r.startingCash === null || r.startingCash === undefined || r.startingCash === "" ? null : (() => {
      const n = typeof r.startingCash === "string" ? Number(r.startingCash.replace(/[$,\s]/g, "")) : r.startingCash;
      if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 1e8) throw new ScenarioError("Cash at the start needs a dollar amount.");
      return Math.round(n * 100) / 100;
    })(),
    firstMonth: r.firstMonth === undefined || r.firstMonth === null || r.firstMonth === "" ? 9 : whole(r.firstMonth, "The first month", 1, 12),
    teachingMonths: r.teachingMonths === undefined || r.teachingMonths === null || r.teachingMonths === "" ? 10 : whole(r.teachingMonths, "Months families pay for", 1, 12),
  };
}

/** The change as given, checked against the plan it is asked of. Only these named changes are accepted. */
export function cleanChange(raw: any, inputs: Inputs, basis: Basis): Change {
  const r = raw && typeof raw === "object" ? raw : {};
  const programs = inputs.enrollment.programs;
  const students: Change["students"] = [];
  if (r.students !== undefined && r.students !== null) {
    if (!Array.isArray(r.students)) throw new ScenarioError("Say how many children for each program.");
    for (const s of r.students) {
      const name = typeof s?.program === "string" ? s.program.trim() : "";
      const program = programs.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (!program) throw new ScenarioError(`This plan has no program called "${name.slice(0, 80)}".`);
      if (students.some((x) => x.program === program.name)) throw new ScenarioError(`${program.name} is listed twice.`);
      const n = whole(s?.students, `Children in ${program.name}`, 0, 10000);
      if (n !== program.students) students.push({ program: program.name, students: n });
    }
  }
  const openLateMonths = r.openLateMonths === undefined || r.openLateMonths === null || r.openLateMonths === "" ? 0 : whole(r.openLateMonths, "Months late", 0, basis.teachingMonths);
  if (openLateMonths >= basis.teachingMonths) throw new ScenarioError(`Opening ${openLateMonths} months late leaves no paid months this year. Try this in next year's plan instead.`);
  let leaving: Change["leaving"] = null;
  if (r.leaving && typeof r.leaving === "object" && r.leaving.children !== undefined && r.leaving.children !== null && r.leaving.children !== "" && Number(r.leaving.children) !== 0) {
    const total = programs.reduce((n, p) => n + (students.find((s) => s.program === p.name)?.students ?? p.students), 0);
    const children = whole(r.leaving.children, "Children leaving", 0, 10000);
    if (children > total) throw new ScenarioError(`Only ${total} children are in this plan, so ${children} can't leave.`);
    const afterMonth = whole(r.leaving.afterMonth, "The last month they pay for", 0, basis.teachingMonths);
    leaving = { children, afterMonth };
  }
  const rentMonthly = amount(r.rentMonthly, "Monthly rent");
  const utilitiesMonthly = amount(r.utilitiesMonthly, "Monthly utilities");
  const change: Change = {
    students, openLateMonths, leaving,
    rentMonthly: rentMonthly === inputs.facilities.rentMonthly ? null : rentMonthly,
    utilitiesMonthly: utilitiesMonthly === inputs.facilities.utilitiesMonthly ? null : utilitiesMonthly,
  };
  return change;
}

export const isEmptyChange = (c: Change) => !c.students.length && !c.openLateMonths && !c.leaving && c.rentMonthly === null && c.utilitiesMonthly === null;

/** The plan with the continuing changes made: children per program (per-child lines in step) and the space's cost. */
export function applyChange(inputs: Inputs, change: Change): Inputs {
  const next = cleanInputs(JSON.parse(JSON.stringify(inputs)));
  const before = next.enrollment.programs.reduce((n, p) => n + p.students, 0);
  for (const s of change.students) {
    const p = next.enrollment.programs.find((x) => x.name === s.program);
    if (p) p.students = s.students;
  }
  const after = next.enrollment.programs.reduce((n, p) => n + p.students, 0);
  if (after !== before) {
    // A fee or a public funding line counts its own children. It moves by the same share as enrollment, and never above it.
    const scale = (n: number) => (before ? Math.min(after, Math.round(n * (after / before))) : n);
    for (const f of next.tuition.fees) f.students = scale(f.students);
    for (const f of next.publicFunding) f.students = scale(f.students);
  }
  if (change.rentMonthly !== null) next.facilities.rentMonthly = change.rentMonthly;
  if (change.utilitiesMonthly !== null) next.facilities.utilitiesMonthly = change.utilitiesMonthly;
  return next;
}

/** The year's income that depends on children attending: tuition after aid, per-child fees and per-child public funding. */
function perChildIncome(i: Inputs): number {
  const none = cleanInputs(JSON.parse(JSON.stringify(i)));
  for (const p of none.enrollment.programs) p.students = 0;
  for (const f of none.tuition.fees) f.students = 0;
  for (const f of none.publicFunding) f.students = 0;
  return compute(i).totalIncome - compute(none).totalIncome;
}

function measures(i: Inputs, lostThisYear = 0): Measures {
  const c = compute(i);
  const f = i.facilities;
  const spaceCost = round(f.rentMonthly * f.rentMonths + f.utilitiesMonthly * 12 + f.otherAnnual);
  const yearIncome = c.totalIncome - c.fundraising.total;
  const has = yearIncome > 0;
  const guidelineCost = has ? round((RENT_GUIDELINE_PCT / 100) * yearIncome) : null;
  return {
    students: c.students, seats: c.seats,
    income: round(c.totalIncome - lostThisYear), expenses: c.totalExpenses, net: round(c.net - lostThisYear),
    spaceCost, yearIncome,
    spaceShare: has ? Math.round((spaceCost / yearIncome) * 10000) / 100 : null,
    guidelineCost,
    overGuideline: guidelineCost === null ? null : Math.max(0, spaceCost - guidelineCost),
    ratios: c.coverage.missingRules.length ? "incomplete" : c.coverage.outOfRatio ? "short" : "ok",
    outOfRatio: c.coverage.outOfRatio,
  };
}

/** Per-child income month by month over the school year, after opening late and children leaving. */
function teachingIncome(yearly: number, students: number, basis: Basis, change: Pick<Change, "openLateMonths" | "leaving"> | null): number[] {
  const T = basis.teachingMonths;
  const monthly = yearly / T;
  const perChild = students ? monthly / students : 0;
  return Array.from({ length: T }, (_, k) => {
    const n = k + 1; // the nth month of the school year
    if (change && n <= change.openLateMonths) return 0;
    const gone = change?.leaving && n > change.leaving.afterMonth ? change.leaving.children : 0;
    return monthly - perChild * gone;
  });
}

/** What a change does to a plan. Writes nothing. */
export function testChange(rawInputs: unknown, rawChange: unknown, rawBasis: unknown): Preview & { afterInputs: Inputs } {
  const inputs = cleanInputs(rawInputs);
  const basis = cleanBasis(rawBasis);
  const change = cleanChange(rawChange, inputs, basis);
  const afterInputs = applyChange(inputs, change);

  const baseYearly = perChildIncome(inputs), afterYearly = perChildIncome(afterInputs);
  const studentsAfter = afterInputs.enrollment.programs.reduce((n, p) => n + p.students, 0);
  const baseFlow = teachingIncome(baseYearly, 0, basis, null);
  const lateOnly = teachingIncome(afterYearly, studentsAfter, basis, { openLateMonths: change.openLateMonths, leaving: null });
  const afterFlow = teachingIncome(afterYearly, studentsAfter, basis, change);
  const sum = (a: number[]) => a.reduce((n, x) => n + x, 0);
  const openingLate = round(afterYearly - sum(lateOnly));
  const leaving = round(sum(lateOnly) - sum(afterFlow));

  const before = measures(inputs);
  const after = measures(afterInputs, openingLate + leaving);

  // Month-end cash: per-child income in the teaching months, everything else spread evenly over the year.
  let months: Month[] | null = null, lowest: Preview["lowest"] = null, firstShort: Preview["firstShort"] = null;
  if (basis.startingCash !== null) {
    const cb = compute(inputs), ca = compute(afterInputs);
    const steady = (c: typeof cb, yearly: number) => (c.totalIncome - yearly) / 12 - c.totalExpenses / 12;
    let b = basis.startingCash, a = basis.startingCash;
    months = Array.from({ length: 12 }, (_, k) => {
      b += (baseFlow[k] ?? 0) + steady(cb, baseYearly);
      a += (afterFlow[k] ?? 0) + steady(ca, afterYearly);
      const month = ((basis.firstMonth - 1 + k) % 12) + 1;
      return { month, label: MONTHS[month - 1], before: round(b), after: round(a) };
    });
    const low = (key: "before" | "after") => months!.reduce((m, x) => (x[key] < m[key] ? x : m));
    lowest = { before: { label: low("before").label, amount: low("before").before }, after: { label: low("after").label, amount: low("after").after } };
    firstShort = { before: months.find((m) => m.before < 0)?.label ?? null, after: months.find((m) => m.after < 0)?.label ?? null };
  }

  /* ---- the answer in sentences ---- */
  const sentences: string[] = [];
  const T = basis.teachingMonths;
  if (after.students !== before.students) {
    const diff = before.students - after.students;
    const monthly = (baseYearly - afterYearly) / T;
    sentences.push(`You planned for ${plural(before.students, "child", "children")}. With ${after.students}, ${diff > 0 ? `${plural(diff, "place", "places")} would be empty` : `you would have ${plural(-diff, "more child", "more children")}`}, and you'd collect ${money(Math.abs(monthly))} ${monthly >= 0 ? "less" : "more"} in each month families pay.`);
  }
  if (change.openLateMonths) sentences.push(`Opening ${plural(change.openLateMonths, "month", "months")} late, you'd collect ${money(openingLate)} less this year. Rent, pay and other costs carry on in the months before you open. Later years are not affected.`);
  if (change.leaving) {
    const lost = Math.max(0, T - Math.max(change.leaving.afterMonth, change.openLateMonths));
    sentences.push(`If ${plural(change.leaving.children, "child stops", "children stop")} paying after month ${change.leaving.afterMonth} of the school year, you'd collect ${money(leaving)} less over the ${plural(lost, "month", "months")} left this year. Their places stay in the plan for later years.`);
  }
  if (change.rentMonthly !== null || change.utilitiesMonthly !== null) {
    const diff = after.spaceCost - before.spaceCost;
    sentences.push(`The space would cost ${money(after.spaceCost)} a year, ${diff === 0 ? "the same as now" : `${money(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than in the plan`}.`);
  }
  if (months && lowest) {
    const third = months[2];
    sentences.push(`By the end of ${third.label} you'd have ${money(third.after)} instead of ${money(third.before)}.`);
    if (firstShort?.after && firstShort.after !== firstShort.before) sentences.push(`Cash would first run short at the end of ${firstShort.after}. The lowest month-end would be ${money(lowest.after.amount)}, in ${lowest.after.label}.`);
  }
  if (after.spaceShare !== null && after.guidelineCost !== null) {
    const within = after.overGuideline === 0;
    sentences.push(`The space would take ${pctText(after.spaceShare)} of a full year's income${before.spaceShare !== null && before.spaceShare !== after.spaceShare ? ` (${pctText(before.spaceShare)} in the plan)` : ""}. The guideline is ${RENT_GUIDELINE_PCT}%. ${within
      ? `That is ${money(after.guidelineCost - after.spaceCost)} under it.`
      : `To fit, the space could cost ${money(after.guidelineCost)} a year: ask about ${money(after.overGuideline!)} less in yearly costs, or try a different space.`}`);
  }
  if (after.net !== before.net) sentences.push(`This year would end ${after.net >= 0 ? `${money(after.net)} ahead` : `${money(-after.net)} short`}, instead of ${before.net >= 0 ? `${money(before.net)} ahead` : `${money(-before.net)} short`}.`);

  /* ---- what could not be settled, said rather than guessed ---- */
  const cautions: string[] = [];
  if (after.spaceShare === null) cautions.push("This plan has no income from families or public funding yet, so the space can't be set against the guideline.");
  if (after.seats && after.students > after.seats) cautions.push(`That is ${after.students - after.seats} more children than the plan has seats for. The seats were not changed.`);
  if (after.students < before.students) cautions.push("Staff and pay are unchanged. If fewer adults would be needed, change the positions in the draft and check the ratios again.");
  if (after.ratios === "short" && after.outOfRatio > before.outOfRatio) cautions.push(`With these numbers, ${plural(after.outOfRatio, "part", "parts")} of the day would not have enough adults for the ratios.`);
  if (after.ratios === "incomplete") cautions.push("Licensing ratios are not entered for every age group, so staffing could not be checked.");
  if (change.students.length && afterInputs.tuition.fees.concat(afterInputs.publicFunding).length) cautions.push("Fees and public funding lines that count children were moved by the same share as enrollment. Check them in the draft.");
  if (change.leaving && afterInputs.enrollment.programs.length > 1) cautions.push("Children leaving are priced at the plan's average per child, because the test does not ask which program they are in.");
  if (basis.startingCash === null) cautions.push("Enter the cash you expect at the start of the school year to see month-end balances.");
  cautions.push("A space that fits the numbers is not a space you may use. Confirm the licensed capacity and zoning with the licensing office before relying on this.");

  const counts = [
    "Per-child income (tuition after aid, fees and per-child public funding) arrives evenly over the months families pay.",
    "Gifts, grants and other income, and every cost, are spread evenly over twelve months.",
    `The guideline sets rent, utilities and other costs of the space against a full year's income from families, public funding and other lines. Gifts are left out, and so are this year's one-time losses.`,
    "Month-end balances are estimates. They do not show whether a payroll in the middle of a month is covered.",
    "Nothing here changes enrollment, contracts, a lease or the plan you started from.",
  ];

  const digest = createHash("sha256").update(JSON.stringify({ inputs, change, basis })).digest("hex");
  return { change, basis, before, after, oneTime: { openingLate, leaving }, months, lowest, firstShort, sentences, cautions, counts, digest, afterInputs };
}

/** A short name for the change, for the draft saved from it. */
export function changeName(change: Change, after: Measures): string {
  const parts: string[] = [];
  if (change.students.length) parts.push(plural(after.students, "child", "children"));
  if (change.openLateMonths) parts.push(`opening ${plural(change.openLateMonths, "month", "months")} late`);
  if (change.leaving) parts.push(`${change.leaving.children} leaving mid-year`);
  if (change.rentMonthly !== null) parts.push(`rent ${money(change.rentMonthly)} a month`);
  else if (change.utilitiesMonthly !== null) parts.push(`utilities ${money(change.utilitiesMonthly)} a month`);
  return `What if: ${parts.join(", ")}`.slice(0, 200);
}

/**
 * The plan a tested change becomes when saved as a draft: the continuing changes, plus this year's one-time losses as
 * named lines so the draft's bottom line is the one the test showed.
 */
export function draftInputs(p: Pick<Preview, "change" | "oneTime"> & { afterInputs: Inputs }): Inputs {
  const next = cleanInputs(JSON.parse(JSON.stringify(p.afterInputs)));
  if (p.oneTime.openingLate > 0) next.otherExpenses.push({ name: `Tuition not collected: opening ${plural(p.change.openLateMonths, "month", "months")} late`, amount: p.oneTime.openingLate, group: "other" });
  if (p.oneTime.leaving > 0 && p.change.leaving) next.otherExpenses.push({ name: `Tuition not collected: ${plural(p.change.leaving.children, "child", "children")} leaving after month ${p.change.leaving.afterMonth}`, amount: p.oneTime.leaving, group: "other" });
  return next;
}
