import type { Q } from "../db";
import { foundingPlan } from "../plan/founding";
import { cleanAnswers, compute, fromExercises, programsFor, totalCapacity } from "../plan/model";
import { emptyPlanning, type PlanningSummary } from "@shared/facilities/planning";

type Row = {
  school_name: string;
  state: string | null;
  updated_at: Date | string | null;
  answers: Record<string, unknown> | null;
};

/** Inside the caller's asUser transaction. Read only its saved Planning revision.
 * Project membership alone cannot authorize this read. Never match by school name,
 * forward an access token, or send individual salaries or tuition to a project. */
export async function schoolFacts(q: Q, schoolKey: string, userId: string): Promise<PlanningSummary | null> {
  const [row] = await q<Row>(`
    SELECT m.school_name, b.state, p.updated_at, p.answers
    FROM wf_my_menu_schools() m
    LEFT JOIN plan_exercises p ON p.school_key = m.school_key
    LEFT JOIN wf_my_school_fg_ids() link ON link.school_key = m.school_key
    LEFT JOIN board_boards b ON b.id = link.fg_school_id AND b.archived_at IS NULL
    WHERE m.school_key = $1 AND current_setting('app.user_id', true) = $2
      AND m.school_key IN (SELECT wf_my_school_keys()) AND wf_plan_school_ok(m.school_key)
    LIMIT 1`, [schoolKey, userId]);
  return row ? projectPlan(schoolKey, row) : null;
}

export function projectPlan(schoolKey: string, row: Row): PlanningSummary {
  const p = emptyPlanning(schoolKey, row.school_name);
  p.cityState = row.state ?? "";
  p.updatedAt = row.updated_at ? new Date(row.updated_at).toISOString() : null;
  // The Planning form saves table cells as strings. Preserve numeric cells
  // from older saved editions before applying Planning's input validation.
  const raw = row.answers ?? {};
  const programDetails = Array.isArray(raw.programDetails) ? raw.programDetails.map(r =>
    Array.isArray(r) ? r.map(c => typeof c === "number" ? String(c) : c) : []) : [];
  const a = cleanAnswers({ ...raw, programDetails });
  p.schoolType = String(a.kind ?? "");
  p.licensed = a.licensingPath === "Licensed" ? "Yes" : a.licensingPath === "License-exempt" ? "No" : a.licensingPath ? "Don't know" : "";
  p.openingDate = String(a.firstDayOfSchool ?? "");
  const year = Number(a.firstYear);
  p.firstYear = Number.isInteger(year) && year >= 1900 && year <= 9999 ? year : null;
  const capacity = totalCapacity(a);
  p.capacity = capacity || null;
  const rooms = Array.isArray(a.programDetails) ? a.programDetails.filter(r => r[0]) : [];
  p.rooms = rooms.map(r => ({ name: String(r[0]), places: Number(r[1]) })).filter(r => r.places > 0 && Number.isFinite(r.places));
  p.program = Array.isArray(a.program) ? a.program.join(", ") : p.rooms.map(r => r.name).join(", ");
  if (!rooms.length && p.program && capacity && Array.isArray(a.program) && a.program.length === 1) {
    p.rooms = [{ name: p.program, places: capacity }];
  }
  p.children = p.children.map((_, y) => {
    const enrollment = Array.isArray(a.enrollmentByYear) ? a.enrollmentByYear[y] : null;
    if (enrollment == null && !rooms.some(r => r.slice(3, 4 + y).some((n: string) => n !== ""))) return null;
    return programsFor(a, y, enrollment ?? capacity, capacity).reduce((n, r) => n + r.students, 0);
  });

  // Recompute at full enrollment, independent of the ramp and one-time costs.
  // Use a single full row to avoid a per-program Year 5 count overriding capacity.
  const inputs = fromExercises({ ...a, programDetails: [], enrollmentByYear: [null, null, null, null, capacity], staffByYear: [] }, 4);
  p.plannedArea = inputs.facilities.squareFeet || null;
  p.indoorPerChild = typeof a.sqftIndoor === "number" ? a.sqftIndoor : null;
  p.outdoorPerChild = typeof a.sqftOutdoor === "number" ? a.sqftOutdoor : null;
  if (inputs.facilities.squareFeet > 0 && a.rentPerSqft != null) p.rentMonthly = inputs.facilities.rentMonthly;
  if (p.rentMonthly != null && a.rentMonthsBefore != null) p.rentBeforeOpening = foundingPlan(a, 1).years[0].preRent;
  const missing = (label: string, step: string) => p.missing.push({ label, step });
  if (!capacity) missing("Planned places", "enrollment");
  if (!p.firstYear) missing("First school year", "enrollment");
  if (!a.staffTeacherLeaders || Number(a.staffTeacherLeaders) > 2 || a.staffAssistants == null || a.staffBeforeAfter == null) missing("Staffing at full enrollment", "schedule");
  if (inputs.staffing.positions.some(r => r.count && !r.salary) || (Number(a.staffTeacherLeaders) > 1 && !a.salaryTL2)) missing("Staff pay", "compensation");
  if (a.payrollTaxPct == null || a.otherCostPerStudent == null) missing("Payroll and running costs", "costs");
  // The founding plan has no structured interest schedule. An active loan
  // prevents calculating an expense share until Planning can supply it.
  if (["Started", "Submitted", "Approved"].includes(String(a.loanApplicationStage))) missing("Loan interest unavailable", "startup");
  if (!p.missing.length) {
    inputs.facilities.rentMonthly = 0;
    for (const role of inputs.staffing.positions) role.salary *= 1.03 ** 4;
    const expenses = compute(inputs).totalExpenses;
    if (expenses > 0) p.nonSpaceExpenses = expenses;
  }
  return p;
}
