// Read-only projection. Never save it in a project or send it to a project
// invitee who cannot see the corresponding school in Planning.
import type { FacilitiesState, Num } from "./model";

export interface PlanningSummary {
  schoolKey: string;
  schoolName: string;
  cityState: string;
  schoolType: string;
  licensed: string;
  program: string;
  openingDate: string;
  updatedAt: string | null;
  firstYear: Num;
  capacity: Num;
  rooms: { name: string; places: number }[];
  children: Num[];
  plannedArea: Num;
  indoorPerChild: Num;
  outdoorPerChild: Num;
  rentMonthly: Num; // opening-year base
  rentBeforeOpening: Num; // estimated rent, or applied net cost before opening
  canApplySpace?: boolean;
  estimatedYearCosts?: number[]; // when supplied, compare with the actual saved plan in every year
  activeSpace?: {
    projectId: string; propertyId: string; address: string; projectVersion: number;
    appliedAt: string; annualIncrease: number; yearCosts: number[]; year5Extras: number; startupOverlap: number;
  };
  nonSpaceExpenses: Num; // full enrollment, Year 5, before this address's recurring costs
  missing: { label: string; step: string }[];
}

export function emptyPlanning(schoolKey: string, schoolName = ""): PlanningSummary {
  return {
    schoolKey, schoolName, cityState: "", schoolType: "", licensed: "", program: "", openingDate: "",
    updatedAt: null, firstYear: null, capacity: null, rooms: [], children: Array(5).fill(null),
    plannedArea: null, indoorPerChild: null, outdoorPerChild: null,
    rentMonthly: null, rentBeforeOpening: null, nonSpaceExpenses: null, missing: [],
  };
}

type View = FacilitiesState & { planning?: PlanningSummary | null };
export const readPlanning = (state: FacilitiesState) => (state as View).planning;

export function isPlanningField(path: string): boolean {
  const [group, key] = path.replace(/^\//, "").split(/[./]/);
  if (group === "planning") return true;
  if (group === "prework1") return !key || ["schoolName", "cityState", "schoolType", "licensed", "program", "openingDate"].includes(key);
  if (group === "school") return !key || ["children", "classrooms", "tuition", "otherRevenue", "yearlyIncrease", "guidelinePct", "closePts"].includes(key);
  return false;
}

/** Project-specific observations, terms and licensing evidence survive changing a plan.
 * Passing null is an explicit redaction. An unlinked project skips this function. */
export function withPlanning(state: FacilitiesState, planning: PlanningSummary | null): View {
  const p = planning ?? emptyPlanning("");
  const { schoolName, cityState, schoolType, licensed, program, openingDate } = p;
  const local = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([path]) => !isPlanningField(path)));
  return {
    ...state, planning, ai: { filled: local(state.ai.filled), confirmed: local(state.ai.confirmed) },
    prework1: { ...state.prework1, schoolName, cityState, schoolType, licensed, program, openingDate },
    school: {
      ...state.school, children: [...p.children], classrooms: p.rooms.length || null,
      tuition: null, otherRevenue: null, yearlyIncrease: .03, guidelinePct: .13, closePts: .07,
    },
  };
}
