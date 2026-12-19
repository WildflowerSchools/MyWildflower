// A version is self-contained. Only a teacher's explicit refresh reads another
// revision of the school plan. Never roll a second increase onto dated inputs.
import type { FacilityDraft } from "@shared/facilities/workingPlan";
import { cleanInputs, fromExercises, type Inputs } from "./model";
import { isDeepStrictEqual } from "node:util";
import { foundingPlan } from "./founding";
import { cashPath } from "./cashPath";
import type { Vision } from "./vision";

type Source = { answers: Record<string, unknown>; facility_draft: FacilityDraft | null; updated_at: Date };
type Calendar = { month: number; source: "fieldguide" | "default" };
type Origin = { assumptions: Record<string, unknown>; facility: FacilityDraft | null; sourceUpdatedAt: string; calendar: Calendar };

export function attachOutlook(ex: Source, fy: number, inputs: Inputs, calendar: Calendar) {
  const first = Number(ex.answers.firstYear);
  if (!Number.isInteger(first) || first < 2001 || first > 2099 || fy < first || fy >= first + 5) return null;
  return refreshOutlook({
    assumptions: ex.answers, facility: ex.facility_draft, sourceUpdatedAt: ex.updated_at.toISOString(), calendar,
  }, fy, inputs);
}

export function refreshOutlook(origin: Origin, fy: number, inputs: Inputs) {
  const { assumptions, facility, sourceUpdatedAt, calendar } = origin;
  const index = fy - Number(assumptions.firstYear);
  const vision = assumptions.vision as Vision | undefined;
  const plan = foundingPlan(assumptions, 5, facility, { index, inputs });
  const verifiedMonth = calendar.month % 12 + 1;
  const month = vision?.cash.fiscalStartMonth ?? verifiedMonth;
  const years = plan.years.map(year => ({
    ...year,
    label: month === 1 ? String(year.fiscalYear) : year.label,
    startsOn: String(year.fiscalYear) + "-" + String(month).padStart(2, "0") + "-01",
  }));
  const cash = vision ? cashPath(plan, vision) : null;
  return {
    assumptions, facility, sourceUpdatedAt, calendar, years,
    conflict: calendar.source === "fieldguide" && month !== verifiedMonth,
    months: cash?.years[index].months ?? null, tentativeLoan: cash?.tentative ?? false,
  };
}
export type Outlook = ReturnType<typeof refreshOutlook>;

// For a later fiscal year, update only those groups that still match their
// original dated estimates. Preserve teachers’ own lines and all fundraising.
export function nextYearInputs(inputs: Inputs, source: Outlook, previousYear: number, fy: number, ex: Source): Inputs {
  const first = Number(ex.answers.firstYear);
  if (!source.assumptions.vision || !ex.answers.vision || fy < first || fy >= first + 5) return inputs;
  const before = cleanInputs(fromExercises(source.assumptions, previousYear - Number(source.assumptions.firstYear), source.facility));
  const next = cleanInputs(fromExercises(ex.answers, fy - first, ex.facility_draft));
  const result = { ...inputs };
  for (const key of ["enrollment", "tuition", "staffing", "schedule", "ratios", "facilities", "publicFunding", "otherExpenses"] as const) {
    if (isDeepStrictEqual(inputs[key], before[key])) Object.assign(result, { [key]: next[key] });
  }
  if (fy !== first) result.otherExpenses = result.otherExpenses.filter(l => l.name !== "One-time costs before opening");
  return result;
}

export function reviewIssue(fy: number, i: Inputs, outlook: Outlook | null, tuitionStatus: string) {
  if (tuitionStatus !== "draft") return "Keep the earlier tuition decision intact. Make a copy to propose a complete plan.";
  if (!outlook || outlook.years.length !== 5 || !outlook.years.some(y => y.fiscalYear === fy)) {
    return "Attach a saved five-year plan that includes this fiscal year.";
  }
  if (outlook.conflict) return "The fiscal year differs from the linked school record. Check the start month in Planning and attach the corrected outlook.";
  if (!i.enrollment.programs.some(p => p.seats > 0)) return "Enter planned places for at least one program.";
  if (i.kind === "independent" && !i.tuition.rates.length && !i.publicFunding.length) return "Include the tuition schedule or public funding before board review.";
  if (i.kind === "independent") {
    for (const program of i.enrollment.programs) {
      const rates = i.tuition.rates.filter(t => t.program.toLowerCase() === program.name.toLowerCase());
      if (rates.length > 1 && rates.filter(t => t.option === program.tuitionOption).length !== 1) return `Select one tuition option for ${program.name}.`;
    }
  }
  if (!i.staffing.positions.length && !i.otherExpenses.length && !i.facilities.rentMonthly) return "Complete the annual expense detail before board review.";
  return null;
}
