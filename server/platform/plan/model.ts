// The annual plan model: what one version of a school's plan for a year holds (its inputs), how its budget
// lines and totals are worked out, whether its daily schedule and staffing meet the licensing ratios, and how
// the Budget Planning Exercises' answers become a school's first draft. Pure functions, no database.
//
// The parts can be used alone or together: the enrollment plan (programs and students), tuition and aid,
// the daily schedule (who is there when), staffing (who works which room and hours) checked against the
// ratio and group-size rules, and the budget that all of it adds up to.

import type { FacilityDraft } from "@shared/facilities/workingPlan";
import { applyOutlook, money, openingCosts } from "./outlook";
import type { Vision } from "./vision";

export type AgeGroup = "infant" | "toddler" | "twos" | "preschool" | "schoolage";
export const AGE_GROUPS: Record<AgeGroup, string> = { infant: "Infants", toddler: "Toddlers", twos: "Twos", preschool: "Preschool (3 to 6)", schoolage: "School age (6 and up)" };
export interface Program { name: string; seats: number; students: number; ageGroup: AgeGroup; rooms: number; tuitionOption?: string }
/** A part of the day: which share of enrolled children are there (before and after care are usually a share). */
export interface Block { name: string; start: string; end: string; attendance: number; programs?: string[] }
/** A licensing rule for one age group: children per adult, and the largest group in one room (0 = no limit). */
export interface RatioRule { ageGroup: AgeGroup; childrenPerAdult: number; maxGroup: number }
export interface TuitionRate { program: string; option: string; annual: number }
export interface PerStudentLine { name: string; perStudent: number; students: number }
/** room: the program they work in ("" = floats wherever needed). start and end: their hours on a usual day. */
/** The licensing role a position fills, as the state's staffing rules name them ("" = not a licensed role, e.g. a cook). */
export type LicensedRole = "" | "director" | "lead_teacher" | "assistant_teacher" | "aide";
export const LICENSED_ROLES: Record<Exclude<LicensedRole, "">, string> = { director: "Director", lead_teacher: "Lead teacher", assistant_teacher: "Assistant teacher", aide: "Aide" };
/**
 * personId / personName: the actual person in the job (their Field Guide id), so their qualifications can be checked
 * against the state's rules for the licensed role. Empty while the job is open or the plan is a what-if.
 */
export interface Position { role: string; count: number; fte: number; salary: number; room: string; start: string; end: string; licensedRole?: LicensedRole; personId?: string; personName?: string }
export interface Line { name: string; amount: number; group?: ExpenseGroup }
export type ExpenseGroup = "education" | "admin" | "professional" | "other";

export interface Inputs {
  /** New integrated annual drafts reconcile to cents. Historical budgets round lines to dollars. */
  precision?: "cents";
  kind: "independent" | "charter";
  state: string; // two-letter code, for the licensing card shown beside the ratios
  enrollment: { programs: Program[] };
  tuition: {
    rates: TuitionRate[];
    // Flexible tuition: the share of students at each level, and how much less the two lower levels pay. Students on a
    // state subsidy or voucher (voucher) pay no tuition here: their funding is a public funding line.
    mix: { full: number; moderate: number; reduced: number; voucher?: number };
    moderateDiscount: number;
    reducedDiscount: number;
    fees: PerStudentLine[]; // before care, after care, summer: yearly price per child and how many children
  };
  publicFunding: PerStudentLine[]; // child care subsidy, pre-K, charter per-pupil rates
  staffing: { positions: Position[]; payrollTaxPct: number; benefitsPerFte: number };
  schedule: { blocks: Block[] };
  ratios: RatioRule[];
  facilities: { rentMonthly: number; rentMonths: number; utilitiesMonthly: number; otherAnnual: number; squareFeet: number };
  otherIncome: Line[];
  otherExpenses: Line[];
  fundraising: Fundraising;
}

/* ---------- fundraising ---------- */
// Matt, Dec 13 2026: "Another aspect of annual planning is fundraising planning - has a people, institutions, and a
// campaigns aspect to it. And then has a plan to actuals components." (Keeping in touch with donors, the CRM part,
// comes later.)

/** A campaign: an appeal, an event, a giving day. otherGifts: what it should bring from people not listed by name. */
export interface Campaign { name: string; kind: "appeal" | "event" | "giving_day" | "other"; month: string; goal: number; otherGifts: number; cost: number }
/** A person the school will ask: how much, how likely (percent), in which campaign and month. */
export interface DonorAsk { name: string; ask: number; likelihood: number; campaign: string; month: string; note: string }
/** A foundation, business or government funder, and where the request stands. */
export interface FunderAsk {
  name: string; kind: "foundation" | "corporate" | "government" | "other"; ask: number; likelihood: number;
  status: "prospect" | "applied" | "awarded" | "declined"; deadline: string; campaign: string; restricted: "no" | "yes"; note: string;
}
export interface Fundraising { campaigns: Campaign[]; people: DonorAsk[]; institutions: FunderAsk[] }
export const FUNDER_KINDS = { foundation: "Foundation", corporate: "Business", government: "Government", other: "Other" } as const;
export const FUNDER_STATUS = { prospect: "Not asked yet", applied: "Applied", awarded: "Awarded", declined: "Declined" } as const;
export const CAMPAIGN_KINDS = { appeal: "Appeal", event: "Event", giving_day: "Giving day", other: "Other" } as const;

/** What a request is expected to bring: awarded counts in full, declined not at all, the rest by how likely it is. */
export const expectedFromFunder = (f: Pick<FunderAsk, "ask" | "likelihood" | "status">) =>
  f.status === "awarded" ? f.ask : f.status === "declined" ? 0 : f.ask * (f.likelihood / 100);
export const expectedFromPerson = (p: Pick<DonorAsk, "ask" | "likelihood">) => p.ask * (p.likelihood / 100);
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The fundraising plan added up: by source, by campaign (against its goal), and what to watch. */
export function fundraisingPlan(i: Inputs) {
  const round = i.precision === "cents" ? money : Math.round;
  const f = i.fundraising;
  const people = f.people.reduce((n, p) => n + expectedFromPerson(p), 0);
  const institutions = f.institutions.reduce((n, x) => n + expectedFromFunder(x), 0);
  const other = f.campaigns.reduce((n, c) => n + c.otherGifts, 0);
  const cost = f.campaigns.reduce((n, c) => n + c.cost, 0);
  const campaigns = f.campaigns.map((c) => {
    const expected = c.otherGifts
      + f.people.filter((p) => sameName(p.campaign, c.name)).reduce((n, p) => n + expectedFromPerson(p), 0)
      + f.institutions.filter((x) => sameName(x.campaign, c.name)).reduce((n, x) => n + expectedFromFunder(x), 0);
    return { name: c.name, kind: c.kind, month: c.month, goal: round(c.goal), expected: round(expected), cost: round(c.cost) };
  });
  const asked = f.people.reduce((n, p) => n + p.ask, 0) + f.institutions.filter((x) => x.status !== "declined").reduce((n, x) => n + x.ask, 0);
  const warnings: string[] = [];
  for (const c of campaigns) if (c.goal && c.expected < c.goal) warnings.push(`${c.name} is expected to bring ${dollars(c.expected)}, short of its ${dollars(c.goal)} goal.`);
  const names = new Set(f.campaigns.map((c) => c.name.trim().toLowerCase()));
  const loose = [...f.people.map((p) => p.campaign), ...f.institutions.map((x) => x.campaign)].filter((c) => c.trim() && !names.has(c.trim().toLowerCase()));
  if (loose.length) warnings.push(`Some asks name a campaign that isn't in the list: ${Array.from(new Set(loose)).join(", ")}.`);
  const restricted = f.institutions.filter((x) => x.restricted === "yes").reduce((n, x) => n + expectedFromFunder(x), 0);
  return {
    people: round(people), institutions: round(institutions), otherGifts: round(other), cost: round(cost),
    total: round(people + institutions + other), net: round(people + institutions + other - cost), asked: round(asked), restricted: round(restricted),
    campaigns, warnings,
  };
}

/** The budget's fundraising lines: what each source is expected to bring (asks weighted by how likely they are). */
function fundraisingIncome(i: Inputs) {
  const f = fundraisingPlan(i);
  return [
    { name: "Gifts from individuals", amount: f.people, note: `${i.fundraising.people.length} people asked, weighted by how likely` },
    { name: "Grants from foundations, businesses and government", amount: f.institutions, note: f.restricted ? `${dollars(f.restricted)} restricted to a purpose` : undefined },
    { name: "Campaign and event gifts from others", amount: f.otherGifts },
  ];
}

const num = (v: unknown, min = 0, max = 1e9): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,%\s]/g, "")) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
};
const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const pick = <T extends string>(v: unknown, allowed: readonly T[], dflt: T): T => (allowed.includes(v as T) ? (v as T) : dflt);
/** A month as YYYY-MM ("" when not set). */
const monthOf = (v: unknown) => { const m = /^(\d{4})-(\d{2})/.exec(String(v ?? "")); return m && +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2]}` : ""; };
const dateOf = (v: unknown) => { const m = /^\d{4}-\d{2}-\d{2}$/.exec(String(v ?? "").trim()); return m ? m[0] : ""; };
const list = <T>(v: unknown, f: (x: any) => T, max = 40): T[] => (Array.isArray(v) ? v.slice(0, max).map(f) : []);
const pct = (v: unknown) => num(v, 0, 100);
const time = (v: unknown, dflt: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? "").trim()); return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, "0")}:${m[2]}` : dflt; };
const minutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
/** The age group a program's name points to ("Toddler community", "Primary (3 to 6)"), or null when it says nothing about age. */
export const ageGroupFromName = (name: string): AgeGroup | null => {
  const n = name.toLowerCase();
  return /nido|infant/.test(n) ? "infant" : /toddler|young child|months to 3|under 3|1 to 3|0 to 3/.test(n) ? "toddler" : /\btwos\b|two[- ]year/.test(n) ? "twos"
    : /elementary|adolescen|school age|6 to|9 to|12 to/.test(n) ? "schoolage" : /primary|preschool|pre-k|children.s house|casa|3 to 6|kindergarten/.test(n) ? "preschool" : null;
};
const ageGroup = (v: unknown, name = ""): AgeGroup => {
  if (v === "infant" || v === "toddler" || v === "twos" || v === "preschool" || v === "schoolage") return v;
  return ageGroupFromName(name) ?? "preschool";
};
export const DEFAULT_BLOCKS: Block[] = [
  { name: "Before care", start: "07:30", end: "08:30", attendance: 30 },
  { name: "Morning work period", start: "08:30", end: "11:30", attendance: 100 },
  { name: "Lunch and outside", start: "11:30", end: "13:00", attendance: 100 },
  { name: "Rest and afternoon", start: "13:00", end: "15:00", attendance: 100 },
  { name: "After care", start: "15:00", end: "17:30", attendance: 40 },
];

export const EXPENSE_GROUPS: Record<ExpenseGroup, string> = {
  education: "Classroom and program",
  admin: "Administration and technology",
  professional: "Professional services",
  other: "Other",
};

export function blankInputs(kind: "independent" | "charter" = "independent"): Inputs {
  return {
    kind,
    state: "",
    enrollment: { programs: [{ name: "Primary (3 to 6)", seats: 0, students: 0, ageGroup: "preschool", rooms: 1 }] },
    tuition: { rates: [], mix: { full: 100, moderate: 0, reduced: 0 }, moderateDiscount: 0, reducedDiscount: 0, fees: [] },
    publicFunding: [],
    staffing: {
      positions: [
        { role: "Teacher leader", count: 1, fte: 1, salary: 0, room: "Primary (3 to 6)", start: "08:00", end: "16:00" },
        { role: "Assistant", count: 1, fte: 1, salary: 0, room: "Primary (3 to 6)", start: "08:00", end: "16:00" },
      ],
      payrollTaxPct: 0, benefitsPerFte: 0,
    },
    schedule: { blocks: DEFAULT_BLOCKS.map((b) => ({ ...b })) },
    ratios: [{ ageGroup: "preschool", childrenPerAdult: 0, maxGroup: 0 }],
    facilities: { rentMonthly: 0, rentMonths: 12, utilitiesMonthly: 0, otherAnnual: 0, squareFeet: 0 },
    otherIncome: [],
    fundraising: { campaigns: [], people: [], institutions: [] },
    otherExpenses: [
      { name: "Classroom materials", amount: 0, group: "education" },
      { name: "Food and snacks", amount: 0, group: "education" },
      { name: "Insurance", amount: 0, group: "admin" },
      { name: "Technology and software", amount: 0, group: "admin" },
      { name: "Bookkeeping, payroll and tax filing", amount: 0, group: "professional" },
    ],
  };
}

/** Anything a person sends becomes well-formed inputs: unknown keys dropped, numbers bounded. */
export function cleanInputs(raw: any): Inputs {
  const r = raw && typeof raw === "object" ? raw : {};
  const per = (x: any): PerStudentLine => ({ name: text(x?.name) || "Unnamed", perStudent: num(x?.perStudent), students: num(x?.students, 0, 10000) });
  const group = (g: unknown): ExpenseGroup => (g === "education" || g === "admin" || g === "professional" ? g : "other");
  return {
    ...(r.precision === "cents" ? { precision: "cents" as const } : {}),
    kind: r.kind === "charter" ? "charter" : "independent",
    state: /^[A-Za-z]{2}$/.test(String(r.state ?? "")) ? String(r.state).toUpperCase() : "",
    enrollment: { programs: list(r.enrollment?.programs, (p) => ({
      name: text(p?.name) || "Program", seats: num(p?.seats, 0, 10000), students: num(p?.students, 0, 10000),
      ageGroup: ageGroup(p?.ageGroup, text(p?.name)), rooms: Math.max(1, Math.round(num(p?.rooms, 1, 20))),
      ...(text(p?.tuitionOption) ? { tuitionOption: text(p.tuitionOption) } : {}),
    }), 20) },
    tuition: {
      rates: list(r.tuition?.rates, (t) => ({ program: text(t?.program), option: text(t?.option) || "Full day, 5 days", annual: num(t?.annual) }), 60),
      mix: { full: pct(r.tuition?.mix?.full), moderate: pct(r.tuition?.mix?.moderate), reduced: pct(r.tuition?.mix?.reduced), voucher: pct(r.tuition?.mix?.voucher) },
      moderateDiscount: pct(r.tuition?.moderateDiscount),
      reducedDiscount: pct(r.tuition?.reducedDiscount),
      fees: list(r.tuition?.fees, per, 20),
    },
    publicFunding: list(r.publicFunding, per, 20),
    staffing: {
      positions: list(r.staffing?.positions, (p) => ({
        role: text(p?.role) || "Staff", count: num(p?.count, 0, 200), fte: num(p?.fte, 0, 1), salary: num(p?.salary),
        room: text(p?.room), start: time(p?.start, "08:00"), end: time(p?.end, "16:00"),
        licensedRole: (["director", "lead_teacher", "assistant_teacher", "aide"].includes(p?.licensedRole) ? p.licensedRole : "") as LicensedRole,
        personId: /^[0-9a-f-]{36}$/i.test(String(p?.personId ?? "")) ? String(p.personId).toLowerCase() : "",
        personName: text(p?.personName).slice(0, 200),
      }), 40),
      payrollTaxPct: pct(r.staffing?.payrollTaxPct),
      benefitsPerFte: num(r.staffing?.benefitsPerFte),
    },
    facilities: {
      rentMonthly: num(r.facilities?.rentMonthly), rentMonths: num(r.facilities?.rentMonths, 0, 12),
      utilitiesMonthly: num(r.facilities?.utilitiesMonthly), otherAnnual: num(r.facilities?.otherAnnual), squareFeet: num(r.facilities?.squareFeet, 0, 1e6),
    },
    schedule: { blocks: Array.isArray(r.schedule?.blocks)
      ? list(r.schedule.blocks, (b) => ({
          name: text(b?.name) || "Part of the day", start: time(b?.start, "08:00"), end: time(b?.end, "09:00"), attendance: pct(b?.attendance),
          ...(Array.isArray(b?.programs) ? { programs: list(b.programs, name => text(name), 20) } : {}),
        }), r.precision === "cents" ? 100 : 20)
          .sort((a, b) => a.start.localeCompare(b.start))
      : DEFAULT_BLOCKS.map((b) => ({ ...b })) },
    ratios: list(r.ratios, (x) => ({ ageGroup: ageGroup(x?.ageGroup), childrenPerAdult: num(x?.childrenPerAdult, 0, 50), maxGroup: num(x?.maxGroup, 0, 200) }), 8)
      .filter((x, i, all) => all.findIndex((y) => y.ageGroup === x.ageGroup) === i),
    otherIncome: list(r.otherIncome, (l) => ({ name: text(l?.name) || "Other income", amount: num(l?.amount) })),
    fundraising: {
      campaigns: list(r.fundraising?.campaigns, (c) => ({
        name: text(c?.name) || "Campaign", kind: pick(c?.kind, ["appeal", "event", "giving_day", "other"] as const, "appeal"), month: monthOf(c?.month),
        goal: num(c?.goal), otherGifts: num(c?.otherGifts), cost: num(c?.cost),
      }), 10),
      people: list(r.fundraising?.people, (p) => ({
        name: text(p?.name) || "Someone", ask: num(p?.ask), likelihood: pct(p?.likelihood ?? 50), campaign: text(p?.campaign), month: monthOf(p?.month), note: text(p?.note, 500),
      }), 60),
      institutions: list(r.fundraising?.institutions, (x) => ({
        name: text(x?.name) || "Funder", kind: pick(x?.kind, ["foundation", "corporate", "government", "other"] as const, "foundation"), ask: num(x?.ask),
        likelihood: pct(x?.likelihood ?? 50), status: pick(x?.status, ["prospect", "applied", "awarded", "declined"] as const, "prospect"),
        deadline: dateOf(x?.deadline), campaign: text(x?.campaign), restricted: pick(x?.restricted, ["no", "yes"] as const, "no"), note: text(x?.note, 500),
      }), 30),
    },
    otherExpenses: list(r.otherExpenses, (l) => ({ name: text(l?.name) || "Other expense", amount: num(l?.amount), group: group(l?.group) })),
  };
}

export interface Computed {
  students: number; seats: number;
  income: { name: string; amount: number; note?: string }[];
  expenses: { name: string; amount: number; note?: string }[];
  totalIncome: number; totalExpenses: number; net: number;
  perStudent: { income: number; expenses: number };
  personnelShare: number; facilityShare: number; // of total expenses, percent
  fte: number;
  coverage: Coverage;
  fundraising: ReturnType<typeof fundraisingPlan>;
  warnings: string[];
}

export interface CoverageRow {
  block: string; start: string; end: string; program: string; children: number; rooms: number;
  need: number | null; have: number; groupOk: boolean; ok: boolean | null;
}
export interface Coverage {
  rows: CoverageRow[];
  /** Floating staff help where a room is short; ok is false when even they aren't enough. */
  blocks: { block: string; start: string; end: string; short: number; floaters: number; ok: boolean | null }[];
  missingRules: AgeGroup[];
  outOfRatio: number; // parts of the day not covered
  hoursOpen: number;
}

/**
 * Does the day meet the ratios? For each part of the day and each program: the children there (enrolled ×
 * attendance), the adults the rule needs (per room, rounded up), the adults whose hours cover that whole part
 * of the day, and whether each room stays within the largest group allowed.
 */
export function coverage(i: Inputs): Coverage {
  const rows: CoverageRow[] = [];
  const blocks: Coverage["blocks"] = [];
  const missing = new Set<AgeGroup>();
  const covers = (p: Position, b: Block) => minutes(p.start) <= minutes(b.start) && minutes(p.end) >= minutes(b.end);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  for (const b of i.schedule.blocks) {
    let short = 0, anyUnknown = false;
    for (const p of i.enrollment.programs) {
      if (b.programs && !b.programs.includes(p.name)) continue;
      const children = Math.round((p.students * b.attendance) / 100);
      const rule = i.ratios.find((r) => r.ageGroup === p.ageGroup);
      // Children fill rooms at the program's seats per room, so a small before-care group uses one room.
      const perRoomSeats = p.seats && p.rooms ? p.seats / p.rooms : 0;
      const rooms = !children ? 0 : perRoomSeats ? Math.min(p.rooms, Math.max(1, Math.ceil(children / perRoomSeats))) : p.rooms;
      const perRoom = rooms ? children / rooms : 0;
      const need = !children ? 0 : rule?.childrenPerAdult ? rooms * Math.ceil(perRoom / rule.childrenPerAdult) : null;
      if (children && !rule?.childrenPerAdult) { missing.add(p.ageGroup); anyUnknown = true; }
      const have = i.staffing.positions.filter((x) => x.count && same(x.room, p.name) && covers(x, b)).reduce((n, x) => n + Math.round(x.count), 0);
      const groupOk = !rule?.maxGroup || perRoom <= rule.maxGroup;
      if (need !== null && have < need) short += need - have;
      rows.push({ block: b.name, start: b.start, end: b.end, program: p.name, children, rooms, need, have, groupOk, ok: need === null ? null : have >= need && groupOk });
    }
    const floaters = i.staffing.positions.filter((x) => x.count && !x.room.trim() && covers(x, b)).reduce((n, x) => n + Math.round(x.count), 0);
    const groupsOk = rows.filter((r) => r.block === b.name && r.start === b.start).every((r) => r.groupOk);
    blocks.push({ block: b.name, start: b.start, end: b.end, short, floaters, ok: anyUnknown ? null : short <= floaters && groupsOk });
  }
  const first = i.schedule.blocks[0], last = i.schedule.blocks.reduce<Block | undefined>(
    (last, b) => !last || minutes(last.end) < minutes(b.end) ? b : last, undefined);
  return {
    rows, blocks, missingRules: Array.from(missing),
    outOfRatio: blocks.filter((b) => b.ok === false).length,
    hoursOpen: first && last ? Math.max(0, (minutes(last.end) - minutes(first.start)) / 60) : 0,
  };
}

/** Adults each program needs in each part of the day, in plain words, for planning staffing. */
export function staffingNeeds(i: Inputs): string[] {
  const c = coverage(i);
  return i.enrollment.programs.map((p) => {
    const rows = c.rows.filter((r) => r.program === p.name && r.need !== null && r.children > 0);
    if (!rows.length) return `${p.name}: enter the ratio for ${AGE_GROUPS[p.ageGroup].toLowerCase()} to see how many adults it needs.`;
    const parts = rows.map((r) => `${r.need} from ${r.start} to ${r.end}`);
    return `${p.name} needs ${parts.join(", ")}.`;
  });
}

/** Lines and totals for one fiscal year. */
export function compute(i: Inputs): Computed {
  const round = i.precision === "cents" ? money : Math.round;
  const warnings: string[] = [];
  const students = i.enrollment.programs.reduce((n, p) => n + p.students, 0);
  const seats = i.enrollment.programs.reduce((n, p) => n + p.seats, 0);
  if (seats && students > seats) warnings.push("More students are budgeted than there are seats.");

  // Use the selected schedule when one is available. Older drafts did not
  // record a choice, so they keep their original first-listed rate.
  let gross = 0;
  const unpriced: string[] = [];
  for (const p of i.enrollment.programs) {
    const matching = i.tuition.rates.filter(t => sameName(t.program, p.name));
    const option = p.tuitionOption;
    const rate = option && matching.length > 1 ? matching.find(t => sameName(t.option, option)) :
      matching[0] ?? (i.enrollment.programs.length === 1 ? i.tuition.rates[0] : undefined);
    if (!rate && p.students) unpriced.push(p.name);
    gross += p.students * (rate?.annual ?? 0);
  }
  if (unpriced.length && i.kind === "independent") warnings.push(`No tuition rate for ${unpriced.join(", ")}.`);
  const m = i.tuition.mix;
  const voucher = m.voucher ?? 0;
  const mixTotal = m.full + m.moderate + m.reduced + voucher;
  if (mixTotal && Math.abs(mixTotal - 100) > 0.5) warnings.push(`The flexible tuition levels add up to ${mixTotal}%, not 100%.`);
  // Voucher students pay no tuition: their whole tuition is off, and the subsidy comes in as public funding.
  const share = mixTotal ? (m.moderate * i.tuition.moderateDiscount + m.reduced * i.tuition.reducedDiscount + voucher * 100) / (mixTotal * 100) : 0;
  const aid = gross * share;

  const income = [
    { name: "Tuition (full rates)", amount: round(gross) },
    ...(aid ? [{ name: "Flexible tuition and aid", amount: -round(aid), note: `${round(share * 100)}% of full tuition${voucher ? `, counting ${voucher}% of students on subsidies or vouchers` : ""}` }] : []),
    ...i.publicFunding.map((f) => ({ name: f.name, amount: round(f.perStudent * f.students), note: `${f.students} × $${f.perStudent.toLocaleString("en-US")}` })),
    ...i.tuition.fees.map((f) => ({ name: f.name, amount: round(f.perStudent * f.students), note: `${f.students} × $${f.perStudent.toLocaleString("en-US")}` })),
    ...fundraisingIncome(i),
    ...i.otherIncome.map((l) => ({ name: l.name, amount: round(l.amount) })),
  ].filter((l) => l.amount !== 0 || l.name.startsWith("Tuition"));

  const fte = i.staffing.positions.reduce((n, p) => n + p.count * p.fte, 0);
  const salaries = i.staffing.positions.reduce((n, p) => n + p.count * p.fte * p.salary, 0);
  const taxes = salaries * (i.staffing.payrollTaxPct / 100);
  const benefits = fte * i.staffing.benefitsPerFte;
  if (i.staffing.positions.some((p) => p.count && !p.salary)) warnings.push("Some positions have no salary yet.");
  const rent = i.facilities.rentMonthly * i.facilities.rentMonths;
  const facility = rent + i.facilities.utilitiesMonthly * 12 + i.facilities.otherAnnual;

  const groups = new Map<ExpenseGroup, number>();
  for (const l of i.otherExpenses) groups.set(l.group ?? "other", (groups.get(l.group ?? "other") ?? 0) + l.amount);
  const expenses = [
    { name: "Salaries", amount: round(salaries), note: `${Math.round(fte * 100) / 100} full-time equivalent` },
    { name: "Payroll taxes and benefits", amount: round(taxes + benefits) },
    { name: "Rent", amount: round(rent), note: i.facilities.rentMonths !== 12 ? `${i.facilities.rentMonths} months` : undefined },
    { name: "Utilities and other facility costs", amount: round(i.facilities.utilitiesMonthly * 12 + i.facilities.otherAnnual) },
    ...(["education", "admin", "professional", "other"] as ExpenseGroup[]).map((g) => ({ name: EXPENSE_GROUPS[g], amount: round(groups.get(g) ?? 0) })),
    { name: "Fundraising costs", amount: round(fundraisingPlan(i).cost), note: "events and campaigns" },
  ].filter((l) => l.amount !== 0 || l.name === "Salaries" || l.name === "Rent");

  for (const w of fundraisingPlan(i).warnings) warnings.push(w);
  const cov = coverage(i);
  if (cov.missingRules.length) warnings.push(`Enter the licensing ratio for ${cov.missingRules.map((g) => AGE_GROUPS[g].toLowerCase()).join(" and ")}.`);
  if (cov.outOfRatio) warnings.push(`${cov.outOfRatio} part${cov.outOfRatio === 1 ? "" : "s"} of the day ${cov.outOfRatio === 1 ? "doesn't" : "don't"} have enough adults for the ratios.`);
  const totalIncome = round(income.reduce((n, l) => n + l.amount, 0));
  const totalExpenses = round(expenses.reduce((n, l) => n + l.amount, 0));
  // What the bottom line rests on, so "nothing to look at" can't sit beside a deficit, costs not entered yet, or a
  // surplus that needs gifts nobody has agreed to yet.
  const net = round(totalIncome - totalExpenses);
  if (students && !salaries) warnings.unshift("No pay is entered yet, so the result is income before staff costs, not a surplus.");
  else if (students && !totalExpenses) warnings.unshift("No costs are entered yet, so the result is income, not a surplus.");
  if (net < 0) warnings.push(`Expenses are ${dollars(-net)} more than income.`);
  const f = i.fundraising;
  const notAgreed = f.people.reduce((n, x) => n + expectedFromPerson(x), 0) + f.institutions.filter((x) => x.status !== "awarded").reduce((n, x) => n + expectedFromFunder(x), 0);
  if (net >= 0 && notAgreed > 0 && net - notAgreed < 0) warnings.push(`The result counts ${dollars(notAgreed)} of gifts and grants not awarded yet. Without them it is a deficit of ${dollars(notAgreed - net)}.`);
  return {
    students, seats, income, expenses, totalIncome, totalExpenses, net,
    perStudent: { income: students ? round(totalIncome / students) : 0, expenses: students ? round(totalExpenses / students) : 0 },
    personnelShare: totalExpenses ? Math.round(((salaries + taxes + benefits) / totalExpenses) * 100) : 0,
    facilityShare: totalExpenses ? Math.round((facility / totalExpenses) * 100) : 0,
    fte: Math.round(fte * 100) / 100,
    coverage: cov,
    fundraising: fundraisingPlan(i),
    warnings,
  };
}

/* ---------- the Budget Planning Exercises ---------- */

export type QuestionType = "text" | "longtext" | "number" | "money" | "percent" | "choice" | "multi" | "years" | "table" | "date" | "link";
export interface Question {
  id: string; label: string; help?: string; type: QuestionType; options?: string[]; columns?: string[]; rows?: number; only?: "independent" | "charter";
  /** Kept in MyWildflower only, until Field Guide's list of school facts has it. */
  local?: true;
}
export interface Section { key: string; title: string; intro: string; questions: Question[] }

// The questions of Wildflower's Budget Planning Exercises (Google Sheets version), in the same order.
export const EXERCISES: Section[] = [
  {
    key: "enrollment", title: "Enrollment",
    intro: "Most schools don't start at full capacity. Will you start with one age or several? How many students will you add each year, and how many will leave? If a student leaves mid-year, will you fill the seat?",
    questions: [
      { id: "kind", label: "Is your school independent or charter?", type: "choice", options: ["Independent", "Charter"] },
      // Several ages at once are one answer ("Toddler community: ...; Primary class: ..."), so a combination needs no option of its own.
      { id: "program", label: "Which ages will you serve?", type: "multi", options: ["Nido (infant environment): 2 months to 12/15 months", "Toddler community: 12/15 months to 3 years", "Primary class: 3 to 6 years", "Elementary class: 6 to 9 years", "Elementary class: 9 to 12 years", "Elementary class: 6 to 12 years", "Other"] },
      { id: "capacity", label: "How many students will you have when your school is full?", type: "number" },
      { id: "firstYear", label: "Your first school year (the fall it starts)", type: "number" },
      { id: "enrollmentByYear", label: "Your best estimate of students in each year, from opening until you are full", type: "years", help: "Leave later years blank once you are full." },
      {
        id: "programDetails", label: "More than one program? Each program's seats, tuition and students by year", type: "table",
        columns: ["Program", "Seats when full", "Yearly full tuition", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "Year 6", "Year 7"], rows: 3, local: true,
        help: "One row per program, for example Toddler or Primary. Leave tuition blank to use your full tuition, and years blank to share your school's total by seats.",
      },
    ],
  },
  {
    key: "schedule", title: "Schedule and staffing",
    intro: "Your schedule and staffing plan become the biggest part of your budget: compensation.",
    questions: [
      { id: "dayHours", label: "What are the hours of your regular school day?", type: "text", help: "For example 8:30 to 3:00, Monday to Friday." },
      { id: "beforeCare", label: "Will you offer before school care? If yes, what hours, and what share of students do you expect?", type: "longtext" },
      { id: "afterCare", label: "Will you offer after school care? If yes, what hours, and what share of students do you expect?", type: "longtext" },
      { id: "programOptions", label: "Will every student enroll five full days a week? If not, describe your options and how many students you expect in each.", type: "longtext" },
      { id: "vacationCare", label: "Will you offer vacation or summer care? If yes, describe the options and expected enrollment.", type: "longtext" },
      { id: "ratios", label: "What adult to student ratios will your school keep?", type: "text", help: "Check your state's licensing rules (Library > state licensing cards)." },
      { id: "ratiosMontessori", label: "And the Montessori best practice ratio you'd like to keep, if different", type: "text", help: "AMI's guidance on ratios is a good place to look. Staffing to it costs more than the licensing minimum.", local: true },
      { id: "staffTeacherLeaders", label: "At full enrollment: how many teacher leaders?", type: "number" },
      { id: "staffAssistants", label: "At full enrollment: how many assistants?", type: "number" },
      { id: "staffBeforeAfter", label: "At full enrollment: how many before and after school staff?", type: "number" },
      { id: "staffSchedule", label: "Your staffing schedule at full enrollment: who works which hours?", type: "longtext", help: "For example: Assistant 1, 10:00 to 6:00, Monday to Friday (40 hours)." },
      { id: "staffByYear", label: "During your startup years, how many people will work at the school? (Use decimals for part time.)", type: "table", columns: ["Role", "Year 1", "Year 2", "Year 3", "Year 4"], rows: 4 },
    ],
  },
  {
    key: "compensation", title: "Compensation",
    intro: "In Visioning you thought about a teacher leader's salary when the school is full. Answer for each teacher leader.",
    questions: [
      { id: "salaryTL1", label: "Yearly salary: teacher leader 1", type: "money" },
      { id: "salaryTL2", label: "Yearly salary: teacher leader 2 (if any)", type: "money" },
      { id: "salaryThoughts", label: "Your thinking about teacher leader pay, and the range you'd consider", type: "longtext" },
      { id: "salaryAssistant", label: "Yearly salary for an assistant", type: "money" },
      { id: "hourlyRate", label: "If you have hourly staff (before and after school), what is the rate per hour?", type: "money" },
      { id: "contractors", label: "Will you have other paid contractors in your regular program? What will they cost?", type: "longtext" },
      { id: "payrollStart", label: "There is a lot of work before the doors open. When would you start payroll for teacher leaders and assistants? (Weeks or months, and percent time per person.)", type: "longtext" },
      {
        id: "prePayroll", label: "Pay before opening, person by person", type: "table", columns: ["Person or role", "Months paid before opening", "Percent time", "Yearly pay (blank: from above)"], rows: 3, local: true,
        help: "For example: Teacher leader 1, 6 months, 50%. This is added to your one-time costs before opening, with payroll taxes.",
      },
    ],
  },
  {
    key: "revenue", title: "Revenue",
    intro: "Research your revenue sources. These numbers don't need to be right: they are a place to start.",
    questions: [
      { id: "mixFull", label: "At full enrollment, the share of students paying full tuition", type: "percent", only: "independent" },
      { id: "mixModerate", label: "The share paying moderately reduced tuition", type: "percent", only: "independent" },
      { id: "mixReduced", label: "The share paying significantly reduced tuition (low income)", type: "percent", only: "independent" },
      { id: "mixVoucher", label: "The share using state subsidies or vouchers", type: "percent", only: "independent", local: true, help: "These students pay no tuition: their subsidy or voucher is their funding. For the Wildflower loan, at least a third of students must be low income (significantly reduced plus vouchers), and at least two thirds low to middle income (adding moderately reduced)." },
      { id: "hudLowIncome", label: "Your county's HUD low income limit for a family of 4", type: "money", help: "From the HUD Income Limits summary for your county. Wildflower uses the HUD definition of low income." },
      { id: "subsidies", label: "What do you know about state subsidies and vouchers? Rates, how families apply, rules, and when payments arrive?", type: "longtext", only: "independent" },
      { id: "subsidyPerStudent", label: "Your estimate of yearly subsidy or voucher funding per student who uses one", type: "money", only: "independent" },
      { id: "localTuition", label: "Tuition at 3 to 5 nearby programs", type: "table", columns: ["School", "Ages", "Yearly tuition", "Montessori? (yes or no)", "Flexible tuition or aid?"], rows: 5 },
      { id: "tuitionFull", label: "Your yearly tuition: full", type: "money", only: "independent" },
      { id: "tuitionModerate", label: "Your yearly tuition: moderately reduced", type: "money", only: "independent" },
      { id: "tuitionReduced", label: "Your yearly tuition: significantly reduced", type: "money", only: "independent" },
      { id: "feeBefore", label: "Before care: yearly price per child", type: "money" },
      { id: "careBefore", label: "Before care: how many children, once you are full", type: "number", local: true },
      { id: "feeAfter", label: "After care: yearly price per child", type: "money" },
      { id: "careAfter", label: "After care: how many children, once you are full", type: "number", local: true },
      { id: "feeSummer", label: "Summer school or care: price per child", type: "money" },
      { id: "careSummer", label: "Summer: how many children, once you are full", type: "number", local: true },
      { id: "frlShare", label: "The share of students eligible for free and reduced lunch", type: "percent", only: "charter" },
      { id: "charterRates", label: "Charter funding per pupil (with your Operations Guide or charter leader)", type: "table", columns: ["Revenue source", "Yearly rate per pupil", "Notes"], rows: 11, only: "charter", help: "Per pupil (general education), compensatory or FRL related, ELL, other categorical, lease aid, state and federal special education, federal CSP, Title, transportation, other." },
      { id: "charterEligibility", label: "Are all your ages or grades eligible for charter funding? If not, how will you fund the others?", type: "longtext", only: "charter" },
      { id: "otherFunding", label: "Other funding you know of (local grants and so on)", type: "longtext" },
    ],
  },
  {
    key: "facilities", title: "Facilities",
    intro: "Most teacher leaders find a space in Startup, once the school is a legal entity with a bank account. In Planning we work with averages, to give you a price range when you start looking.",
    questions: [
      { id: "sqftIndoor", label: "Square feet you need indoors per student, under your state's licensing rules", type: "number", help: "Often 35." },
      { id: "sqftOutdoor", label: "Square feet you need outdoors per student", type: "number", help: "Often 75." },
      { id: "sqftRent", label: "How much space do you plan to rent, in square feet?", type: "number", local: true, help: "It can differ from the minimum: room to grow, extra program space, or a tighter budget. Rent is worked out from this when you fill it in." },
      { id: "rentPerSqft", label: "Average yearly rent per square foot in your neighborhood", type: "money", help: "LoopNet is a good source." },
      { id: "rentMonthsBefore", label: "How many months before opening would you start paying rent?", type: "number" },
      { id: "facilityOther", label: "Anything else to budget for your space?", type: "longtext" },
      { id: "sampleProperties", label: "Links to a few sample properties", type: "longtext" },
    ],
  },
  {
    // Not in the exercises sheet, which leaves these costs to the budget template. Without them the five-year plan
    // shows a surplus no school has, so the founding plan asks for them as three rough figures.
    key: "costs", title: "Other costs",
    intro: "Three rough figures, so the five-year plan shows what running the school really costs. The annual plan breaks them out line by line later. Your Operations Guide can tell you what schools near you spend.",
    questions: [
      { id: "payrollTaxPct", label: "Payroll taxes and benefits, as a share of pay", type: "percent", help: "Employer payroll taxes plus any health or retirement benefits you plan to offer.", local: true },
      { id: "otherCostPerStudent", label: "Other running costs per student, per year", type: "money", help: "Classroom materials, food, insurance, technology, bookkeeping and the like.", local: true },
      { id: "startupCosts", label: "Other one-time costs before you open", type: "money", help: "Furniture and materials, licensing and legal fees, and the like. Pay and rent before opening are added from your answers above.", local: true },
    ],
  },
  {
    // Facts that Startup Journey milestones establish and Field Guide had no place for until Dec 14 2026 (the
    // milestone alignment sheet's "new fact needed" rows). Answered here as the school gets to them; each milestone
    // page points here. The advice process dates and the stage are written by the milestones themselves.
    key: "startup", title: "Startup Journey",
    intro: "Record these as you reach the matching Startup Journey milestones. They are kept in Field Guide with the rest of your school's facts, so Wildflower staff can see where your school stands without asking.",
    questions: [
      { id: "opsHandbookUrl", label: "Your Startup Operations Handbook (link)", type: "link", help: "Startup Journey milestone: Begin your Startup Operations Handbook" },
      { id: "licensingPath", label: "Does your school need a child care license?", type: "choice", options: ["Licensed", "License-exempt", "Not known yet"], help: "Startup Journey milestone: Research licensing process. Record the license application, agency and dates under Filings, along with your state tax exemption and charity registration." },
      { id: "bankName", label: "Your school's bank (the bank's name only, never account numbers)", type: "text", help: "Startup Journey milestone: Open a bank account" },
      { id: "bankOpenedOn", label: "Bank account opened on", type: "date" },
      { id: "calendarType", label: "School calendar", type: "choice", options: ["School year", "Year-round"], help: "Startup Journey milestone: Prepare school calendar" },
      { id: "firstDayOfSchool", label: "First day with students", type: "date" },
      { id: "benefitsProvider", label: "Employee benefits provider", type: "text", help: "Startup Journey milestone: Purchase employee benefits" },
      { id: "loanApplicationStage", label: "Wildflower loan application", type: "choice", options: ["Not applying", "Started", "Submitted", "Approved", "Declined"], help: "Startup Journey milestone: Begin or apply for a Sunlight loan" },
    ],
  },
];

const a = (answers: Record<string, unknown>, id: string) => answers[id];

const tableRows = (answers: Record<string, unknown>, id: string) =>
  (Array.isArray(a(answers, id)) ? (a(answers, id) as unknown[]) : []).filter((r): r is unknown[] => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""));
const blankCell = (c: unknown) => c === undefined || c === null || String(c).trim() === "";

/** Students when full: the capacity answer, or the programs' seats added up when that is more. */
export function totalCapacity(answers: Record<string, unknown>): number {
  const seats = tableRows(answers, "programDetails").reduce((n, r) => n + num(r[1], 0, 10000), 0);
  return Math.max(num(a(answers, "capacity"), 0, 10000), seats);
}

/** The minimum indoor space for a school this size, as the exercises work it out (plus 25% not counted for licensing). */
export function indoorSquareFeet(answers: Record<string, unknown>): number {
  return Math.round(totalCapacity(answers) * num(a(answers, "sqftIndoor")) * 1.25);
}

/** The minimum outdoor space for a school this size. */
export function outdoorSquareFeet(answers: Record<string, unknown>): number {
  return Math.round(totalCapacity(answers) * num(a(answers, "sqftOutdoor")));
}

/**
 * Each program's seats, students in the given year and full tuition. From the per-program table when it has rows (a
 * blank year carries the program's last year forward, or shares the school's total by seats); otherwise from the
 * program answer (one program, or several joined with "; ", sharing the school's numbers evenly).
 */
export function programsFor(answers: Record<string, unknown>, yearIndex: number, totalStudents: number, capacity: number) {
  const full = num(a(answers, "tuitionFull"));
  const share = (total: number, parts: number[]) => {
    const sum = parts.reduce((n, x) => n + x, 0);
    const out = parts.map((x) => Math.floor(sum ? (total * x) / sum : total / parts.length));
    let left = total - out.reduce((n, x) => n + x, 0);
    for (let k = 0; left > 0 && out.length; k = (k + 1) % out.length, left--) out[k]++;
    return out;
  };
  const rows = tableRows(answers, "programDetails").filter((r) => text(r[0]));
  if (rows.length) {
    const seats = rows.map((r) => num(r[1], 0, 10000));
    const shared = share(totalStudents, seats.some((x) => x) ? seats : rows.map(() => 1));
    return rows.map((r, k) => {
      let students = NaN;
      for (let y = Math.min(yearIndex, 6); y >= 0 && Number.isNaN(students); y--) if (!blankCell(r[3 + y])) students = num(r[3 + y], 0, 10000);
      return { name: text(r[0]), seats: seats[k] || (Number.isNaN(students) ? shared[k] : students), students: Number.isNaN(students) ? shared[k] : students, tuition: num(r[2]) || full };
    });
  }
  const names = (text(a(answers, "program"), 500) || "Program").split(/\s*;\s*/).filter(Boolean);
  const seats = share(capacity, names.map(() => 1)), students = share(totalStudents, names.map(() => 1));
  return names.map((name, k) => ({ name, seats: seats[k], students: students[k], tuition: full }));
}

/** The answers' pay before opening, with payroll taxes and benefits: each person's yearly pay × months / 12 × percent time. */
export function prePayrollCost(answers: Record<string, unknown>): number {
  let leaders = 0;
  const tl1 = num(a(answers, "salaryTL1")), tl2 = (answers.vision as Vision | undefined)?.salaryTL2 ?? (num(a(answers, "salaryTL2")) || tl1);
  const total = tableRows(answers, "prePayroll").reduce((n, r) => {
    const who = text(r[0]);
    const pay = num(r[3]) || (/assist/i.test(who) ? num(a(answers, "salaryAssistant")) : /teacher|leader|\btl/i.test(who) ? (leaders++ === 0 ? tl1 : tl2) : 0);
    const months = num(r[1], 0, 24);
    let share = blankCell(r[2]) ? 100 : num(r[2], 0, 100);
    if (share > 0 && share <= 1 && !/%/.test(String(r[2]))) share *= 100;
    return n + (pay * months * share) / 1200;
  }, 0);
  return (answers.vision ? money : Math.round)(total * (1 + pct(a(answers, "payrollTaxPct")) / 100));
}

/** What the Wildflower loan asks of a school's families: at least a third low income, at least two thirds low to middle. */
export function loanCheck(answers: Record<string, unknown>) {
  const low = pct(a(answers, "mixReduced")) + pct(a(answers, "mixVoucher"));
  const lowToMiddle = low + pct(a(answers, "mixModerate"));
  const answered = ["mixFull", "mixModerate", "mixReduced", "mixVoucher"].some((id) => !blankCell(a(answers, id)));
  return { answered, lowIncome: low, lowToMiddle, meets: low >= 33 && lowToMiddle >= 66 };
}

/** A first draft budget for the opening year (or a later year) from the exercises' answers. */
export function fromExercises(answers: Record<string, unknown>, yearIndex = 0, facilityDraft: FacilityDraft | null = null,
  revenueTwoYearsEarlier?: number): Inputs {
  return annualInputs(answers, yearIndex, facilityDraft, false, revenueTwoYearsEarlier);
}

/** Rent is checked at planned capacity. Do not alter earlier years used to assess membership. */
export function fullEnrollmentInputs(answers: Record<string, unknown>, yearIndex = 4, facilityDraft: FacilityDraft | null = null,
  revenueTwoYearsEarlier?: number): Inputs {
  return annualInputs(answers, yearIndex, facilityDraft, true, revenueTwoYearsEarlier);
}

function annualInputs(answers: Record<string, unknown>, yearIndex: number, facilityDraft: FacilityDraft | null,
  fullEnrollment: boolean, revenueTwoYearsEarlier?: number): Inputs {
  const vision = answers.vision as Vision | undefined;
  const kind = String(a(answers, "kind") ?? "").toLowerCase() === "charter" ? "charter" : "independent";
  const i = blankInputs(kind);
  const capacity = totalCapacity(answers);
  const count = Array.isArray(answers.enrollmentByYear) ? answers.enrollmentByYear[yearIndex] : null;
  // A blank retains the full-school estimate. An explicit zero earns no tuition.
  const programs = programsFor(answers, yearIndex, blankCell(count) ? capacity : num(count, 0, 10000), capacity);
  if (fullEnrollment) for (const row of programs) row.students = row.seats;
  const students = programs.reduce((n, p) => n + p.students, 0);
  const program = programs[0].name;
  // A program whose own name says nothing about age ("Program") takes the age the startup plan's "Which ages will
  // you serve?" answer gives, when that names exactly one. It used to become preschool, which set the wrong staffing ratio.
  const servedAges = Array.from(new Set(text(a(answers, "program"), 500).split(/\s*;\s*/).map(ageGroupFromName).filter((g): g is AgeGroup => !!g)));
  i.enrollment.programs = programs.map((p) => ({ name: p.name, seats: p.seats, students: p.students,
    ageGroup: ageGroupFromName(p.name) ?? (servedAges.length === 1 ? servedAges[0] : "preschool"), rooms: 1 }));
  i.ratios = i.enrollment.programs.map((p) => p.ageGroup).filter((g, k, all) => all.indexOf(g) === k).map((g) => ({ ageGroup: g, childrenPerAdult: 0, maxGroup: 0 }));

  if (kind === "independent") {
    const full = num(a(answers, "tuitionFull"));
    i.tuition.rates = programs.filter((p) => p.tuition).map((p) => ({ program: p.name, option: "Full day, 5 days", annual: p.tuition }));
    // Before the vouchers question, the reduced share counted students on subsidies too; those answers keep that meaning.
    const legacy = blankCell(a(answers, "mixVoucher"));
    i.tuition.mix = { full: pct(a(answers, "mixFull")), moderate: pct(a(answers, "mixModerate")), reduced: pct(a(answers, "mixReduced")), voucher: legacy ? 0 : pct(a(answers, "mixVoucher")) };
    if (!i.tuition.mix.full && !i.tuition.mix.moderate && !i.tuition.mix.reduced && !i.tuition.mix.voucher) i.tuition.mix.full = 100;
    const off = (v: number) => (full && v && v < full ? Math.round((1 - v / full) * 100) : 0);
    i.tuition.moderateDiscount = off(num(a(answers, "tuitionModerate")));
    i.tuition.reducedDiscount = off(num(a(answers, "tuitionReduced")));
    const subsidy = num(a(answers, "subsidyPerStudent"));
    const onSubsidy = legacy ? i.tuition.mix.reduced : i.tuition.mix.voucher ?? 0;
    if (subsidy && onSubsidy) i.publicFunding.push({ name: "Subsidies and vouchers", perStudent: subsidy, students: Math.round(students * (onSubsidy / 100)) });
  } else {
    const rows = Array.isArray(a(answers, "charterRates")) ? (a(answers, "charterRates") as unknown[][]) : [];
    for (const r of rows) {
      const name = text(r?.[0]); const rate = num(r?.[1]);
      if (name && rate) i.publicFunding.push({ name, perStudent: rate, students });
    }
  }
  // Before, after and summer care: the children expected once full, fewer while the school fills.
  const filled = capacity ? Math.min(1, students / capacity) : Number(students > 0);
  for (const [id, count, name] of [["feeBefore", "careBefore", "Before care"], ["feeAfter", "careAfter", "After care"], ["feeSummer", "careSummer", "Summer program"]] as const) {
    if (id === "feeSummer" && answers.calendarType === "Year-round") continue;
    const fee = num(a(answers, id));
    if (fee) i.tuition.fees.push({ name, perStudent: fee, students: Math.round(num(a(answers, count), 0, 10000) * filled) });
  }

  // Staffing: the startup-years table when it has this year, else the full-enrollment plan.
  const table = !fullEnrollment && Array.isArray(a(answers, "staffByYear")) ? (a(answers, "staffByYear") as unknown[][]) : [];
  // A blank cell, or a year past the table's last column, falls back to the full-enrollment answer.
  const fromTable = (re: RegExp) => {
    const row = table.find((r) => re.test(String(r?.[0] ?? "")));
    const cell = row?.[1 + yearIndex];
    return cell === undefined || cell === null || String(cell).trim() === "" ? NaN : num(cell, 0, 200);
  };
  const tls = Number.isNaN(fromTable(/teacher/i)) ? vision?.teacherLeaders ?? (num(a(answers, "staffTeacherLeaders"), 0, 20) || 1) : fromTable(/teacher/i);
  const assistants = Number.isNaN(fromTable(/assist/i)) ? vision?.assistants ?? num(a(answers, "staffAssistants"), 0, 50) : fromTable(/assist/i);
  const extra = Number.isNaN(fromTable(/before|after/i)) ? num(a(answers, "staffBeforeAfter"), 0, 50) : fromTable(/before|after/i);
  const tl1 = num(a(answers, "salaryTL1")), tl2 = vision?.salaryTL2 ?? (num(a(answers, "salaryTL2")) || tl1);
  // The school day ("8:30 to 3:00") sets the core of the schedule; before and after care sit around it.
  const hours = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(String(a(answers, "dayHours") ?? ""));
  let dayStart = "08:30", dayEnd = "15:00";
  if (hours) {
    const t = (h: string, m: string | undefined, ap: string | undefined, late: boolean) => {
      let n = +h; if (/pm/i.test(ap ?? "") && n < 12) n += 12; if (!ap && late && n < 8) n += 12;
      return `${String(Math.min(23, n)).padStart(2, "0")}:${m ?? "00"}`;
    };
    dayStart = t(hours[1], hours[2], hours[3], false); dayEnd = t(hours[4], hours[5], hours[6], true);
  }
  if (minutes(dayEnd) > minutes(dayStart)) {
    const mid = `${String(Math.floor((minutes(dayStart) + minutes(dayEnd)) / 120)).padStart(2, "0")}:00`;
    i.schedule.blocks = [
      ...(a(answers, "beforeCare") && !/^\s*no\b/i.test(String(a(answers, "beforeCare"))) ? [{ name: "Before care", start: "07:30", end: dayStart, attendance: 30 }] : []),
      { name: "Morning", start: dayStart, end: mid, attendance: 100 },
      { name: "Afternoon", start: mid, end: dayEnd, attendance: 100 },
      ...(a(answers, "afterCare") && !/^\s*no\b/i.test(String(a(answers, "afterCare"))) ? [{ name: "After care", start: dayEnd, end: "17:30", attendance: 40 }] : []),
    ].filter((b) => minutes(b.end) > minutes(b.start));
  }
  // "1:10" or "1 to 10" in the ratios answer is the children per adult.
  const ratio = /1\s*(?::|to)\s*(\d{1,2})/.exec(String(a(answers, "ratios") ?? ""));
  if (ratio) i.ratios[0].childrenPerAdult = +ratio[1];
  // With several programs the staff float between rooms until the annual plan places them.
  const room = { room: programs.length > 1 ? "" : program, start: dayStart, end: dayEnd };
  i.staffing.positions = [
    { role: "Teacher leader 1", count: Math.min(1, tls), fte: 1, salary: tl1, ...room },
    ...(tls > 1 ? [{ role: "Teacher leader 2", count: 1, fte: Math.min(1, tls - 1), salary: tl2, ...room }] : []),
    ...(vision && tls > 2 ? [{ role: "Additional teacher leaders", count: Math.ceil(tls - 2), fte: (tls - 2) / Math.ceil(tls - 2), salary: tl2, ...room }] : []),
    ...(assistants ? [{ role: "Assistant", count: Math.ceil(assistants), fte: Math.min(1, assistants / Math.ceil(assistants)), salary: num(a(answers, "salaryAssistant")), ...room }] : []),
    ...(extra ? [{ role: "Before and after school staff", count: Math.ceil(extra), fte: Math.min(1, extra / Math.ceil(extra)), salary: Math.round(num(a(answers, "hourlyRate")) * 2080), room: "", start: "07:30", end: "17:30" }] : []),
  ];

  i.staffing.payrollTaxPct = pct(a(answers, "payrollTaxPct"));
  const perStudent = num(a(answers, "otherCostPerStudent"));
  if (perStudent) i.otherExpenses.push({ name: "Other running costs", amount: (vision ? money : Math.round)(perStudent * students), group: "other" });

  if (facilityDraft) {
    // Use only the selected snapshot for these lines. Do not compound the
    // rates again or charge base rent for a month already waived.
    const year = facilityDraft.years[yearIndex];
    if (!year) throw new Error("This year is outside the facility cost projection. Review the lease terms in Facilities.");
    i.facilities = {
      squareFeet: facilityDraft.sqft,
      rentMonths: year.rentMonths,
      rentMonthly: year.rentMonths ? year.rent / year.rentMonths : year.baseMonthly,
      utilitiesMonthly: year.utilities / 12,
      otherAnnual: Math.max(0, year.extras - year.utilities),
    };
  } else {
    const sqft = vision?.sqftRent ?? (num(a(answers, "sqftRent"), 0, 1e6) || indoorSquareFeet(answers));
    const perSqft = num(a(answers, "rentPerSqft"));
    i.facilities.squareFeet = sqft;
    i.facilities.rentMonthly = Math.round((sqft * perSqft) / 12);
  }
  if (vision) {
    // Only earlier earned income is relevant, never loan proceeds or cash received.
    const earlierRevenue = () => revenueTwoYearsEarlier ?? compute(fromExercises(answers, yearIndex - 2, facilityDraft)).totalIncome;
    applyOutlook(i, vision, yearIndex, !!facilityDraft, earlierRevenue);
    if (yearIndex === 0) {
      const costs = openingCosts(answers, prePayrollCost(answers), i.facilities.rentMonthly, facilityDraft);
      if (costs.startup) i.otherExpenses.push({ name: "One-time costs before opening", amount: costs.startup, group: "other" });
    }
  }
  return i;
}

/** Turn a person's answers into stored answers: known question ids only, bounded sizes. */
export function cleanAnswers(raw: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const ids = new Map(EXERCISES.flatMap((s) => s.questions.map((q) => [q.id, q] as const)));
  for (const [id, v] of Object.entries(raw && typeof raw === "object" ? raw : {})) {
    const q = ids.get(id);
    if (!q || v === null || v === undefined || v === "") continue;
    if (q.type === "years") out[id] = list(v, (x) => (blankCell(x) ? null : num(x, 0, 10000)), 7);
    else if (q.type === "table") out[id] = list(v, (row) => list(row, (c) =>
      typeof c === "number" && Number.isFinite(c) ? String(c) : text(c, 500), Math.max(8, q.columns?.length ?? 0)), 20);
    else if (q.type === "number" || q.type === "money" || q.type === "percent") out[id] = q.type === "percent" ? pct(v) : num(v);
    // Several of the listed options (a single one, as older answers have it, becomes a list of one).
    else if (q.type === "multi") { const l = (Array.isArray(v) ? v : [v]).map((x) => text(x, 300)).filter((x) => x && (!q.options || q.options.includes(x))); if (l.length) out[id] = Array.from(new Set(l)).slice(0, 10); }
    // A date as YYYY-MM-DD and a link as a web address, or nothing: Field Guide takes no other shape.
    else if (q.type === "date") { const d = text(v, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))) out[id] = d; }
    else if (q.type === "link") { const l = text(v, 1000).trim(); if (/^https?:\/\/\S+$/i.test(l)) out[id] = l; }
    else out[id] = text(v, q.type === "longtext" ? 5000 : 300);
  }
  return out;
}

export const fiscalLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

/** The text of the board resolution that adopts a budget, or only its tuition schedule. */
export function resolutionText(p: { schoolName: string; fiscalYear: number; inputs: Inputs; computed: Computed; scope: "budget" | "tuition"; revises?: boolean }) {
  const fy = fiscalLabel(p.fiscalYear);
  const school = p.schoolName || "the school";
  const ratesText = p.inputs.tuition.rates.length
    ? p.inputs.tuition.rates.map((r) => `- ${r.program}${r.option ? `, ${r.option}` : ""}: ${usd(r.annual)} a year`).join("\n")
    : "- (no tuition rates listed)";
  const flex = p.inputs.tuition.mix.moderate || p.inputs.tuition.mix.reduced
    ? `\n\nFlexible tuition: about ${p.inputs.tuition.mix.moderate}% of students at a ${p.inputs.tuition.moderateDiscount}% reduction and ${p.inputs.tuition.mix.reduced}% at a ${p.inputs.tuition.reducedDiscount}% reduction.`
    : "";
  const fees = p.inputs.tuition.fees.length ? `\n\nOther program fees:\n${p.inputs.tuition.fees.map((f) => `- ${f.name}: ${usd(f.perStudent)} a year`).join("\n")}` : "";
  if (p.scope === "tuition") {
    return {
      title: `Tuition schedule for ${fy}`,
      body: `RESOLVED, that the Board of ${school} adopts the following tuition schedule for the ${fy} school year:\n\n${ratesText}${flex}${fees}\n\nAnd that the teacher leaders may publish it to families and use it in enrollment agreements.`,
    };
  }
  const c = p.computed;
  const lines = [...c.income.map((l) => `- ${l.name}: ${usd(l.amount)}`), `Total income: ${usd(c.totalIncome)}`, "", ...c.expenses.map((l) => `- ${l.name}: ${usd(l.amount)}`), `Total expenses: ${usd(c.totalExpenses)}`, "", `Net: ${usd(c.net)}`].join("\n");
  return {
    title: `${p.revises ? "Revised operating budget" : "Operating budget"} for ${fy}`,
    body: `RESOLVED, that the Board of ${school} ${p.revises ? "approves the following revision of its" : "approves the following"} operating budget for the ${fy} fiscal year, as presented, budgeting ${c.students} students:\n\n${lines}\n\nTuition schedule:\n${ratesText}${flex}${fees}\n\nAnd that the teacher leaders may spend within this budget under the school's fiscal policies.`,
  };
}
