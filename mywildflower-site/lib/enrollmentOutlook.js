// Next year's class, worked out from the enrollment board (Matt, Dec 13 2026): which current children age out, how
// likely the rest are to come back, and how much each admissions stage counts toward the new class. Pure functions.

export const LIKELIHOODS = [0, 25, 50, 75, 100];
export const WEIGHTED_STAGES = ["inquiry", "visit", "applied", "accepted", "waitlist"];
export const DEFAULT_WEIGHTS = { inquiry: 10, visit: 25, applied: 50, accepted: 80, waitlist: 20 };

const label = (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

/** This school year and next, as session labels ("2026-27"), and the first day of next fall (September 1). */
export function schoolYears(today = new Date()) {
  const fall = today.getMonth() >= 6 ? today.getFullYear() : today.getFullYear() - 1;
  return { now: label(fall), next: label(fall + 1), nextFall: new Date(fall + 1, 8, 1), nextFallYear: fall + 1 };
}

/** Whole years old on a date, or null without a birthday. */
export function ageOn(birthday, date) {
  if (!birthday) return null;
  const [y, m, d] = String(birthday).slice(0, 10).split("-").map(Number);
  if (!y) return null;
  let age = date.getFullYear() - y;
  if (date.getMonth() + 1 < m || (date.getMonth() + 1 === m && date.getDate() < d)) age--;
  return age;
}

/** The oldest age a program takes, from names like "Primary class: 3 to 6 years" (months count as part of a year). */
export function topAge(program) {
  const m = /(\d+(?:\/\d+)?)\s*(months?|years?)?\s*(?:to|-|–)\s*(\d+)\s*(months?|years?)/i.exec(program || "");
  if (!m) return null;
  const n = Number(m[3]);
  return /month/i.test(m[4]) ? n / 12 : n;
}

/**
 * Current students and next fall: each child's age then, whether they age out of their program, and how likely they
 * are to return (a child with no likelihood set counts as 100%). Cohorts group returning children by age next fall.
 */
export function reenrollment(kids, today = new Date()) {
  const yrs = schoolYears(today);
  const current = kids.filter((c) => c.stage === "enrolled" && (!c.session || c.session === yrs.now));
  const rows = current.map((c) => {
    const ageNext = ageOn(c.birthday, yrs.nextFall);
    const top = topAge(c.program);
    const agingOut = ageNext !== null && top !== null && ageNext >= top;
    const pct = agingOut ? 0 : c.reenrollPct ?? null;
    return { ...c, ageNow: ageOn(c.birthday, today), ageNext, agingOut, pct, expected: agingOut ? 0 : (pct ?? 100) / 100 };
  }).sort((a, b) => Number(a.agingOut) - Number(b.agingOut) || (b.ageNext ?? -1) - (a.ageNext ?? -1) || a.childName.localeCompare(b.childName));
  const groups = new Map();
  for (const r of rows.filter((x) => !x.agingOut)) {
    const k = r.ageNext === null ? "Age not known" : `${r.ageNext} next fall`;
    const g = groups.get(k) ?? { label: k, age: r.ageNext ?? 99, children: 0, expected: 0, notSet: 0 };
    g.children++; g.expected += r.expected; if (r.pct === null) g.notSet++;
    groups.set(k, g);
  }
  const cohorts = [...groups.values()].sort((a, b) => a.age - b.age);
  return {
    years: yrs, rows, cohorts,
    current: rows.length,
    agingOut: rows.filter((r) => r.agingOut).length,
    expected: rows.reduce((n, r) => n + r.expected, 0),
    notSet: rows.filter((r) => !r.agingOut && r.pct === null).length,
  };
}

/** Next year's projected class: the expected returners, families already enrolled for next year, and the pipeline weighted by stage. */
export function projectedClass(kids, weights = DEFAULT_WEIGHTS, today = new Date()) {
  const re = reenrollment(kids, today);
  const nextYear = (c) => !c.session || c.session === re.years.next;
  const enrolledNext = kids.filter((c) => c.stage === "enrolled" && c.session === re.years.next).length;
  const stages = WEIGHTED_STAGES.map((k) => {
    const count = kids.filter((c) => c.stage === k && nextYear(c)).length;
    const weight = Number.isFinite(Number(weights?.[k])) ? Number(weights[k]) : DEFAULT_WEIGHTS[k];
    return { key: k, count, weight, expected: (count * weight) / 100 };
  });
  const pipeline = stages.reduce((n, s) => n + s.expected, 0);
  return { re, enrolledNext, stages, pipeline, total: re.expected + enrolledNext + pipeline };
}

/** Seats for next year: next year's adopted plan, else the latest adopted plan (null when there is none). */
export function seatsFrom(adopted, nextYear) {
  const years = (adopted?.years || []).filter((y) => y.plan?.programs?.length);
  const y = years.find((x) => x.fiscalYear === nextYear) || years[0];
  return y ? { seats: y.plan.programs.reduce((n, p) => n + (p.seats || 0), 0), from: y.fiscalLabel } : null;
}

export const one = (n) => (Math.round(n * 10) / 10).toLocaleString("en-US");
