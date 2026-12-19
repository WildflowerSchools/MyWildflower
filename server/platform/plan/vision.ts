// One set of planning inputs. Both the trial endpoint and the saved main plan go
// through here. Only the service may persist these answers or publish school facts.
import type { FacilityDraft } from "@shared/facilities/workingPlan";
import { cleanAnswers } from "./model";
import { cleanRooms, roomPath } from "./classrooms";
import { cashPath, cleanCash } from "./cashPath";
import { linkedTuition } from "./outlook";
import { foundingPlan } from "./founding";
import { z } from "zod";

type Answers = Record<string, unknown>;
export class VisionError extends Error { readonly status = 400; }
const amount = z.number().finite().min(0).max(1e8);
const percent = amount.max(100);
const people = amount.int().max(10000);
const annual = z.number().finite().min(-100).max(100);
const rates = z.object({
  firstYear: z.number().int().min(2001).max(2099),
  tuitionGrowth: annual.default(3), wageGrowth: annual.default(3), rentGrowth: annual.default(3),
  salaryTL1: amount.default(45000), salaryTL2: amount.default(45000), salaryAssistant: amount.default(27000),
  teacherLeaders: people.default(1), assistants: people.default(1), payrollTaxPct: percent.default(20),
  hourlyRate: amount.default(20), beforeHours: amount.max(12).default(1), afterHours: amount.max(12).default(2),
  rentPerSqft: amount.default(28), sqftRent: amount.max(1e6), utilitiesPct: percent.default(10),
  otherCostPerStudent: amount.default(180), fixedOther: amount.default(8400),
  startupCosts: amount.default(0), rentMonthsBefore: amount.max(24).default(0),
  membershipFloor: amount.default(6000),
  membershipByYear: z.array(amount.nullable()).length(5).default([null, null, null, null, null]),
  priorRevenue: z.tuple([amount, amount]).default([0, 0]),
  loanAmount: amount.default(0), loanRate: percent.default(6.5), loanFeePct: percent.default(1),
  loanYears: amount.int().min(1).max(50).default(7), loanGraceMonths: amount.int().max(599).default(36),
  loanConfirmed: z.boolean().default(false),
  mixModerate: percent.default(0), mixReduced: percent.default(0), mixVoucher: percent.default(0),
  moderateDiscount: percent.default(25), reducedDiscount: percent.default(50), subsidyPerStudent: amount.default(0),
  feeBefore: amount.default(0), careBefore: people.default(0), feeAfter: amount.default(0), careAfter: people.default(0),
  feeSummer: amount.default(0), careSummer: people.default(0), summerCost: amount.default(0),
  neighborhood: z.string().max(300).default(""), comparables: z.array(amount).max(8).default([]),
  outdoor: z.enum(["onsite", "nearby", "shared", "unsure"]).default("unsure"),
  indoor: z.enum(["minimum", "extra", "floor", "custom"]).default("minimum"),
  overrides: z.array(z.string().max(60)).max(100).default([]),
});

const linked = [
  "firstYear","salaryTL1","salaryTL2","salaryAssistant","payrollTaxPct","hourlyRate","rentPerSqft",
  "sqftRent","otherCostPerStudent","startupCosts","rentMonthsBefore","mixModerate","mixReduced",
  "mixVoucher","subsidyPerStudent","careBefore","feeBefore","careAfter","feeAfter","feeSummer","careSummer",
] as const;

// Existing answers take precedence over illustrative starting estimates, including zero.
// Keep any old sixth and seventh year cells for schools that already provided them.
function fromProfile(a: Answers): Answers {
  const input: Answers = {};
  for (const key of linked) if (a[key] != null) input[key] = Number(a[key]);
  if (a.staffTeacherLeaders != null) input.teacherLeaders = Number(a.staffTeacherLeaders);
  else if (a.salaryTL2 != null) input.teacherLeaders = 2;
  if (a.staffAssistants != null) input.assistants = Number(a.staffAssistants);
  else if (Number(input.teacherLeaders) >= 2) input.assistants = 0;
  if (a.salaryTL1 != null && a.salaryTL2 == null) input.salaryTL2 = Number(a.salaryTL1);
  const price = Number(a.tuitionFull);
  for (const [tier, key] of [["tuitionModerate", "moderateDiscount"], ["tuitionReduced", "reducedDiscount"]]) {
    if (price > 0 && a[tier] != null) input[key] = Math.max(0, 100 - Number(a[tier]) * 100 / price);
  }
  if (Array.isArray(a.localTuition)) input.comparables = a.localTuition
    .map(row => Number(String(row?.[2] ?? "").replace(/[$,]/g, ""))).filter(n => n > 0 && n <= 1e8).slice(0, 8);
  if (a.sqftRent != null) input.indoor = "custom";
  const opening = /^(\d{4})-(\d{2})-/.exec(String(a.firstDayOfSchool || ""));
  if (opening && !input.firstYear) input.firstYear = Number(opening[1]) - Number(Number(opening[2]) < 7);
  if (opening) input.cash = { serviceStartMonth: Number(opening[2]) };
  input.overrides = Object.keys(input);
  return input;
}

const record = (value: unknown): value is Answers => !!value && typeof value === "object" && !Array.isArray(value);

function normalize(a: Answers, raw: unknown) {
  if (raw !== undefined && !record(raw)) throw new VisionError("Check the plan inputs.");
  const input = raw ?? fromProfile(a);
  const firstYear = Number(input.firstYear ?? a.firstYear ?? new Date().getFullYear());
  const rooms = cleanRooms(input.rooms, a, firstYear);
  const shelved = Array.isArray(input.shelved) && input.shelved.length ? cleanRooms(input.shelved, a, firstYear) : [];
  if (shelved.some(r => rooms.some(t => t.id === r.id))) throw new VisionError("Restore the classroom only once.");
  const seats = rooms.reduce((n, r) => n + r.seats, 0);
  const size = Math.max(75, Number(a.sqftIndoor || 0) * 1.25);
  const sqftRent = input.indoor === "custom" && input.sqftRent != null ? input.sqftRent :
    Math.ceil(seats * (input.indoor === "extra" ? size * 1.25 : input.indoor === "floor" ? Math.max(85, size) : size));
  const parsed = rates.safeParse({ ...input, firstYear, sqftRent });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new VisionError(`Check ${issue.path.join(" ")}. ${issue.message}`);
  }
  const v = parsed.data;
  if (v.mixModerate + v.mixReduced + v.mixVoucher > 100.000001) throw new VisionError("The tuition shares together exceed 100%.");
  if (v.loanAmount && v.loanGraceMonths >= v.loanYears * 12) throw new VisionError("Allow time to repay principal after interest-only payments.");
  if (v.teacherLeaders + v.assistants > 200) throw new VisionError("Check staffing. A plan can hold up to 200 positions.");
  return { ...v, rooms, shelved, cash: cleanCash(input.cash) };
}
export type Vision = ReturnType<typeof normalize>;

export function prepareVision(answers: Answers, raw: unknown = answers.vision): Answers & {vision: Vision} {
  let v: Vision;
  try { v = normalize(answers, raw); }
  catch (error) { throw new VisionError(error instanceof Error ? error.message : "Check the plan inputs."); }
  const paths = v.rooms.map(roomPath);
  const old = Array.isArray(answers.programDetails) ? answers.programDetails : [];
  const previous = record(answers.vision) && Array.isArray(answers.vision.rooms) ? answers.vision.rooms : [];
  const projected = v.rooms.map((room, i) => {
    const prior = previous.length ? previous.findIndex(r => r.id === room.id) : Number(room.id.match(/^room-(\d+)$/)?.[1]) - 1;
    const tail = Array.isArray(old[prior]) ? old[prior].slice(8, 10) : [];
    return [room.name, room.seats, linkedTuition(room), ...paths[i].students, ...tail];
  });
  const enrollment = Array.from({length: 5}, (_, i) => paths.reduce((sum, p) => sum + p.students[i], 0));
  const tail = Array.isArray(answers.enrollmentByYear) ? answers.enrollmentByYear.slice(5, 7) : [];
  const mapped: Answers = {
    ...answers, calendarType: v.rooms.every(r => r.weeks === 48) ? "Year-round" : "School year",
    kind: answers.kind || "Independent", program: [...new Set(v.rooms.map(r => r.program))],
    capacity: v.rooms.reduce((sum, r) => sum + r.seats, 0), programDetails: projected,
    enrollmentByYear: [...enrollment, ...tail], staffTeacherLeaders: v.teacherLeaders, staffAssistants: v.assistants,
  };
  for (const key of linked) {
    // A suggested salary for a position that does not exist is not a shared school fact.
    if (key === "salaryTL2" && v.teacherLeaders < 2 && answers[key] == null) continue;
    if (key === "salaryAssistant" && !v.assistants && answers[key] == null) continue;
    mapped[key] = v[key];
  }
  if (String(mapped.kind).toLowerCase() !== "charter") {
    mapped.mixFull = Math.max(0, 100 - v.mixModerate - v.mixReduced - v.mixVoucher);
    // Keep the legacy school-wide fallback where rates vary by classroom.
    const full = v.rooms.every(r => linkedTuition(r) === linkedTuition(v.rooms[0])) ? linkedTuition(v.rooms[0]) : Number(answers.tuitionFull || 0);
    if (full || v.rooms.length === 1) {
      mapped.tuitionFull = full;
      mapped.tuitionModerate = Math.round(full * (100 - v.moderateDiscount)) / 100;
      mapped.tuitionReduced = Math.round(full * (100 - v.reducedDiscount)) / 100;
    }
  }
  return { ...cleanAnswers(mapped), vision: v };
}

export function visionResult(base: Answers, facilityDraft: FacilityDraft | null, raw?: unknown) {
  const answers = prepareVision(base, raw);
  const vision = answers.vision;
  const paths = vision.rooms.map(roomPath);
  const plan = foundingPlan(answers, 5, facilityDraft);
  // Keep the old projection available for review until the first actual save.
  if (!base.vision && base.mixVoucher == null && Number(base.mixReduced) && Number(base.subsidyPerStudent) && !vision.mixVoucher) {
    plan.checks.unshift("Your earlier plan combined discounts and subsidies. Enter the share of voucher places in Tuition to include public payments.");
  }
  const cash = cashPath(plan, vision);
  return { answers, vision, paths, plan, cash };
}
