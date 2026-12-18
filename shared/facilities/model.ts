// Data model for the Facilities Toolkit, a faithful port of Amy Gips's
// "Wildflower School Facilities Toolkit v41" Google Sheet.
// Everything a school types in lives in one FacilitiesState object (saved as JSON).
// Everything computed lives in calc.ts. A blank input is null (numbers) or "" (text).

import { CONTENT } from "./content";

// Bound the per-project JSON, including parked deals. The AI helper table
// also stores its zero-based indices under the constraint in migration 048.
export const MAX_SPACES = 20;
export const YEARS = 10;

export type Num = number | null;

export interface Prework1 {
  schoolName: string;
  cityState: string;
  program: string; // Toddler (0-3) | Primary (3-6) | ...
  schoolType: string; // Independent | Charter | Public partnership | Other
  licensed: string; // Yes | No | Don't know
  openingDate: string; // ISO yyyy-mm-dd, "" if blank
  facilitiesContact: string;
  roles: { role: string; who: string; bigPicture: string; year0: string; onceOpen: string; adviceFrom: string }[];
  milestones: { status: string; who: string; notes: string }[]; // 18 rows, weeks are computed
  charterMilestones: { weeks: Num; status: string; who: string; notes: string }[]; // 6 rows + 1 spare
  team: { role: string; name: string; contact: string; status: string; notes: string }[];
}

export interface Prework2 {
  jurisdiction: string; // City and state for this search
  jurisdictionNotes: string; // Local office, sources and verification dates
  // Licensing answers, one per CONTENT.prework2.licensing row (13 rows).
  // Rows 0 (sq ft per child), 3 (children per toilet) and 5 (outdoor sq ft per child) are numbers;
  // row 4 (outdoor on site or park) is a choice; the rest are free text.
  licensing: { answer: string; notes: string }[];
  requirements: { name: string; kind: string; sqft: Num; notes: string }[]; // kind: Must have | Nice to have
}

export interface OurSchool {
  children: Num[]; // years 1-5 entered; 6-10 follow year 5
  tuition: Num; // year 1 average tuition per child
  otherRevenue: Num;
  classrooms: Num;
  // Assumptions (tab 1 rows 38-55, 64-67)
  guidelinePct: number; // legacy only. Active thresholds are fixed in calc.ts
  closePts: number; // legacy only
  yearlyIncrease: number; // 0.03
  sqftPerChild: number; // 50
  bathrooms: number; // 2
  sqftPerBathroom: number; // 70
  wallsPct: number; // 0.2
  rangeLowPct: number; // 0.9
  rangeHighPct: number; // 1.3
  monthsLicensing: number;
  monthsConstruction: number;
  monthsDesign: number;
  monthsLoiToLease: number;
  monthsSearch: number;
  nnnPct: number; // 0.3
  modGrossPct: number; // 0.1
  grossPct: number; // 0
  utilitiesPerSqft: number; // 2.5
}

export interface Space {
  // Tab 2
  address: string;
  link: string;
  cdfi: string; // Yes | No | Don't know
  priorUse: string;
  sqft: Num;
  leaseType: string; // NNN | Modified gross | Gross | Don't know
  askingRent: Num;
  zoning: string; // Yes | Needs a hearing | No | Don't know
  // Tab 3
  zoningLetter: string; // Yes | Asked | No
  checks: string[]; // 10 visit checks: Good | Problem | Don't know
  mustHaves: string; // Yes | Partly | No
  cityWork: string;
  licensingOk: string; // Yes | No | Not yet
  classroomSqft: Num;
  outdoorSqft: Num;
  outdoorAccess: string;
  visitNotes: string;
  quotes: { required: Num; nice: Num }[]; // 3 contractors
  // Tab 4 (landlord's offer)
  rentOffered: Num;
  rentIncrease: Num;
  nnn: Num;
  cam: Num;
  utilities: Num;
  freeMonths: Num;
  leaseYears: Num;
  monthsBeforeOpening: Num;
  personalGuarantee: string; // Yes | No | Don't know
  deposit: Num;
  ti: Num;
  ranking: Num;
  offerNotes: string;
  // Tab 5 (amount of each renovation item)
  renoAmounts: Num[]; // 11 items
}

export interface Renovations {
  items: { item: string; help: string; unit: string; low: number; high: number; kind: string }[];
  softPct: number; // 0.15
  contingencyPct: number; // 0.2
  funding: { status: string; notes: string }[];
}

export interface Afford {
  selected: number; // 1..MAX_SPACES
  counter: {
    sqft: Num; rent: Num; increase: Num; nnn: Num; cam: Num; utilities: Num; freeMonths: Num; leaseYears: Num; monthsBeforeOpening: Num;
  };
  nnnCamIncrease: number; // 0.03
  utilRepairsIncrease: number; // 0.03
  repairs: number; // 3000
}

export interface Loi {
  overrides: Record<string, string>; // the team's own edits to "Your offer", by term name
  credibility: { status: string; notes: string }[];
  tracker: { asked: string; response: string; agreed: string }[];
  /** Earlier rounds of the negotiation tracker, one row per term per round (dealFlow.ts saveRound). */
  history: TrackerHistoryRow[];
}

export interface TrackerHistoryRow { round: Num; term: string; asked: string; response: string; agreed: string; at: string }

export interface LeaseCheck {
  deal: string;
  items: { status: string; notes: string }[];
}

export interface AfterSign {
  fields: Record<string, string>; // by label; dates as ISO strings, numbers as text
  licensing: { answer: string }[];
  checklist: { done: string; notes: string; owner: string }[];
}

export interface FacilitiesState {
  properties?: import("./property").PropertyState;
  /** Stable question identities and evidence. Current wording and area still live in prework2. */
  priorities?: import("./priorities").PriorityState;
  version: 1;
  prework1: Prework1;
  prework2: Prework2;
  school: OurSchool;
  spaces: Space[]; // always MAX_SPACES after normalization
  reno: Renovations;
  afford: Afford;
  loi: Loi;
  lease: LeaseCheck;
  after: AfterSign;
  /** Fields the AI filled (path with "/" for ".", to where the value came from) and the team's ticks (to when). See aiMarks.ts. */
  ai: { filled: Record<string, string>; confirmed: Record<string, string> };
}

export function blankSpace(): Space {
  return {
    address: "", link: "", cdfi: "", priorUse: "", sqft: null, leaseType: "", askingRent: null, zoning: "",
    zoningLetter: "", checks: Array(10).fill(""), mustHaves: "", cityWork: "", licensingOk: "",
    classroomSqft: null, outdoorSqft: null, outdoorAccess: "", visitNotes: "",
    quotes: [0, 1, 2].map(() => ({ required: null, nice: null })),
    rentOffered: null, rentIncrease: null, nnn: null, cam: null, utilities: null, freeMonths: null,
    leaseYears: null, monthsBeforeOpening: null, personalGuarantee: "", deposit: null, ti: null,
    ranking: null, offerNotes: "", renoAmounts: Array(11).fill(null),
  };
}

const C = CONTENT;

/** Suggestions stay in the examples disclosure until the school chooses its own priorities. */
export function requirementExamples(): Prework2["requirements"] {
  return [
    { name: "Entry and cubbies", kind: "Must have", sqft: 120, notes: "Where children arrive, hang coats and change shoes. Sometimes part of the classroom." },
    { name: "Office or staff space", kind: "Must have", sqft: 100, notes: "Desk space for the school leader and staff. Some schools use a corner of the classroom." },
    { name: "Storage for Montessori materials", kind: "Must have", sqft: 50, notes: "Enough to rotate materials, ideally a large walk-in space." },
    { name: "Safe drop-off and pick-up", kind: "Must have", sqft: null, notes: "Parking, a loading zone or a quiet side street." },
    { name: "Kitchenette or food prep area", kind: "Nice to have", sqft: 100, notes: "Needed if you serve food or snacks that require prep. Check the food rules above." },
    { name: "Laundry or utility closet", kind: "Nice to have", sqft: 50, notes: "Washer and dryer, mop sink, cleaning supplies." },
    { name: "Movement or indoor play space", kind: "Nice to have", sqft: null, notes: "" },
    { name: "Space for meetings and family events", kind: "Nice to have", sqft: null, notes: "" },
    { name: "Natural light", kind: "Nice to have", sqft: null, notes: "" },
    { name: "Room to grow (more classrooms later)", kind: "Nice to have", sqft: null, notes: "" },
    { name: "Near public transit", kind: "Nice to have", sqft: null, notes: "" },
  ];
}

/** A new, empty toolkit with Wildflower's default assumptions. */
export function blankState(): FacilitiesState {
  return {
    version: 1,
    prework1: {
      schoolName: "", cityState: "", program: "", schoolType: "", licensed: "", openingDate: "",
      facilitiesContact: "Amy Gips amy.gips@wildflowerschools.org",
      roles: C.prework1.roles.map((r: any) => ({ ...r, who: "" })),
      milestones: C.prework1.milestones.map((m: any) => ({ status: "Not started", who: m.who, notes: m.notes })),
      charterMilestones: [...C.prework1.charterMilestones.map((m: any) => ({ weeks: null, status: "Not started", who: m.who, notes: m.notes })), { weeks: null, status: "", who: "", notes: "" }],
      team: C.prework1.team.map((role: string) => ({ role, name: "", contact: "", status: "", notes: "" })),
    },
    prework2: {
      jurisdiction: "", jurisdictionNotes: "",
      licensing: C.prework2.licensing.map(() => ({ answer: "", notes: "" })),
      requirements: [],
    },
    school: {
      children: [null, null, null, null, null], tuition: null, otherRevenue: null, classrooms: null,
      guidelinePct: 0.13, closePts: 0.07, yearlyIncrease: 0.03, sqftPerChild: 50, bathrooms: 2, sqftPerBathroom: 70,
      wallsPct: 0.2, rangeLowPct: 0.9, rangeHighPct: 1.3,
      monthsLicensing: 1, monthsConstruction: 4, monthsDesign: 1, monthsLoiToLease: 1, monthsSearch: 4,
      nnnPct: 0.3, modGrossPct: 0.1, grossPct: 0, utilitiesPerSqft: 2.5,
    },
    spaces: Array.from({ length: MAX_SPACES }, blankSpace),
    reno: {
      items: C.reno.items.map((i: any) => ({ ...i })),
      softPct: 0.15, contingencyPct: 0.2,
      funding: C.reno.funding.map(() => ({ status: "", notes: "" })),
    },
    afford: {
      selected: 1,
      counter: { sqft: null, rent: null, increase: null, nnn: null, cam: null, utilities: null, freeMonths: null, leaseYears: null, monthsBeforeOpening: null },
      nnnCamIncrease: 0.03, utilRepairsIncrease: 0.03, repairs: 3000,
    },
    loi: {
      overrides: {},
      credibility: C.loi.credibility.map(() => ({ status: "", notes: "" })),
      tracker: C.loi.tracker.map(() => ({ asked: "", response: "", agreed: "" })),
      history: [],
    },
    lease: { deal: "", items: C.lease.items.map(() => ({ status: "", notes: "" })) },
    after: {
      fields: {},
      licensing: C.after.licensing.filter((l: any) => l.question).map(() => ({ answer: "" })),
      checklist: C.after.checklist.map(() => ({ done: "", notes: "", owner: "" })),
    },
    ai: { filled: {}, confirmed: {} },
  };
}

/** The sample numbers in Amy's sheet ("Sample Montessori", Minneapolis), for the "Try with sample data" button and tests. */
export function sampleState(): FacilitiesState {
  const s = blankState();
  s.prework2.requirements = requirementExamples();
  Object.assign(s.prework1, {
    schoolName: "Sample Montessori", cityState: "Minneapolis, MN", program: "Primary (3-6)",
    schoolType: "Independent", licensed: "Yes", openingDate: "2027-09-01",
  });
  s.prework1.roles[0].who = "Teacher Leader 1";
  s.prework1.roles[1].who = "Teacher Leader 2";
  s.prework2.licensing[0].answer = "35";
  s.prework2.licensing[3].answer = "15";
  s.prework2.licensing[4].answer = "Don't know";
  s.prework2.licensing[5].answer = "75";
  Object.assign(s.school, { children: [18, 22, 25, 25, 25], tuition: 17000, otherRevenue: 10000, classrooms: 1 });
  const sp1 = s.spaces[0], sp2 = s.spaces[1];
  Object.assign(sp1, {
    address: "Lake St (sample)", cdfi: "Yes", priorUse: "Office", sqft: 2400, leaseType: "NNN", askingRent: 18, zoning: "Yes",
    zoningLetter: "Asked", checks: ["Good", "Good", "Good", "Good", "Good", "Good", "Don't know", "Good", "Good", "Good"],
    mustHaves: "Yes", cityWork: "Fire alarm", licensingOk: "Not yet", classroomSqft: 1650, outdoorSqft: 1800, visitNotes: "Zoning desk, Dec 1",
    rentIncrease: 0.03, nnn: 3, cam: 2, utilities: 6000, freeMonths: 3, leaseYears: 7, monthsBeforeOpening: 4,
    personalGuarantee: "No", deposit: 8000, ti: 80000, ranking: 1,
    renoAmounts: [2400, 30, 1, 1, 0, 0, 0, 800, 1200, 0, 1],
  });
  Object.assign(sp2, {
    address: "Church hall (sample)", cdfi: "No", priorUse: "Church fellowship hall", sqft: 2800, leaseType: "Modified gross", askingRent: 14, zoning: "Needs a hearing",
    zoningLetter: "No", checks: ["Good", "Good", "Problem", "Good", "Good", "Good", "Good", "Good", "Don't know", "Good"],
    mustHaves: "Partly", cityWork: "Sprinklers, accessible bathroom", licensingOk: "Not yet", classroomSqft: 1900, outdoorSqft: 0,
    rentIncrease: 0.025, nnn: 1, cam: 1, utilities: 4000, freeMonths: 0, leaseYears: 5, monthsBeforeOpening: 2,
    personalGuarantee: "No", deposit: 3500, ti: 0, ranking: 2,
    renoAmounts: [2800, 0, 2, 1, 2800, 1, 2800, 2800, 0, 1, 1],
  });
  s.lease.deal = "Space 1 (sample)";
  s.lease.items[0].status = "OK";
  s.lease.items[1].status = "OK";
  s.lease.items[5] = { status: "Problem", notes: "Sample: draft has rent starting when we get the keys." };
  s.lease.items[9].status = "OK";
  return s;
}
