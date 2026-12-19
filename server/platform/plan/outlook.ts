// Convert a reviewed vision to the ordinary annual budget lines. Costs here
// never change a contract, shift, bill, saved lease, or another plan version.
import type { FacilityDraft } from "@shared/facilities/workingPlan";
import type { Room } from "./classrooms";
import type { Inputs, Position } from "./model";
import type { Vision } from "./vision";

export const money = (amount: number) => Math.round((amount + Number.EPSILON * Math.abs(amount)) * 100) / 100;
const grow = (base: number, pct: number, index: number) => money(base * (1 + pct / 100) ** index);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const hour = (room: Room, day: number) => day === 1 ? room.fullHours : day === .5 ? room.halfHours : 0;
const weekly = (room: Room) => sum(room.days.map(d => hour(room, d)));

export function linkedTuition(room: Room) {
  return money(room.tuitionOverride ? room.tuition : room.tuition * weekly(room) / 32.5 * room.weeks / 36);
}

export function openingCosts(answers: Record<string, unknown>, prePayroll: number, rent: number, draft: FacilityDraft | null) {
  const numeric = (v: unknown) => {
    const amount = Number(String(v ?? "").replace(/[$,%\s]/g, ""));
    return Number.isFinite(amount) ? Math.max(0, amount) : 0;
  };
  const round = answers.vision ? money : Math.round;
  const other = round(numeric(answers.startupCosts));
  const preRent = round(draft?.beforeOpening ?? rent * Math.min(24, numeric(answers.rentMonthsBefore)));
  const requiredWorkNet = round(draft?.requiredWorkNet ?? 0);
  const startupOverlap = Math.min(other, round(draft?.startupOverlap ?? 0));
  const startup = round(other - startupOverlap + prePayroll + preRent + requiredWorkNet);
  return { prePayroll, preRent, requiredWorkNet, startupOverlap, startup };
}

/** Interest on beginning principal, then equal principal after grace. Work from
 * the original draw in cents so a single year agrees with the full schedule. */
export function loanYear(v: Vision, index: number) {
  const original = Math.round(v.loanAmount * 100);
  const term = Math.max(1, Math.round(v.loanYears * 12));
  const grace = Math.min(v.loanGraceMonths, term - 1);
  const installment = Math.floor(original / (term - grace));
  const owed = (month: number) => month >= term ? 0 : original - installment * Math.max(0, month - grace);
  const start = index * 12;
  const principalByMonth = Array.from({ length: 12 }, (_, m) => (owed(start + m) - owed(start + m + 1)) / 100);
  const interestByMonth = principalByMonth.map((_, m) => Math.round(owed(start + m) * v.loanRate / 1200) / 100);
  return {
    draw: !index ? original / 100 : 0, loanFee: !index ? Math.round(original * v.loanFeePct / 100) / 100 : 0,
    principal: money(sum(principalByMonth)), interest: money(sum(interestByMonth)),
    principalByMonth, interestByMonth, debtBalance: owed(start + 12) / 100,
  };
}

export const membershipLine = "Wildflower membership";
const careLine = "Before and after school staff";
const coverageLine = "Estimated additional coverage";

function assess(v: Vision, index: number, charter: boolean, earlierRevenue: () => number) {
  const agreed = v.membershipByYear[index];
  if (agreed != null) return money(agreed);
  if (charter) return 0;
  const reference = index < 2 ? v.priorRevenue[index] : earlierRevenue();
  return money(Math.max(v.membershipFloor, (reference ?? 0) * .03));
}

function pricing(i: Inputs, v: Vision, index: number) {
  const programs = i.enrollment.programs;
  if (i.kind === "independent") {
    i.tuition.rates = v.rooms.map((r, k) => {
      const hours = weekly(r);
      const option = `${money(hours)} hours/week, ${r.weeks} weeks`;
      programs[k].tuitionOption = option;
      return { program: r.name, annual: grow(linkedTuition(r), v.tuitionGrowth, index), option };
    });
    const students = sum(programs.map(r => r.students));
    const voucher = Math.min(students, Math.round(students * v.mixVoucher / 100));
    // Use the same whole voucher count on both sides. Discount the remaining
    // places proportionally to the family's projected share of the cohort.
    const voucherPct = students ? voucher / students * 100 : v.mixVoucher;
    const remainder = Math.max(0, 100 - voucherPct);
    const scale = remainder / Math.max(100 - v.mixVoucher, v.mixModerate + v.mixReduced, 1);
    const moderate = v.mixModerate * scale, reduced = v.mixReduced * scale;
    i.tuition.mix = { full: Math.max(0, remainder - moderate - reduced), moderate, reduced, voucher: voucherPct };
    i.tuition.moderateDiscount = v.moderateDiscount;
    i.tuition.reducedDiscount = v.reducedDiscount;
    i.publicFunding = voucher ? [{ name: "Subsidies and vouchers", perStudent: v.subsidyPerStudent, students: voucher }] : [];
  }
  // The annual fee and participation answers describe the shared program at
  // full enrollment. Limit it to occupied places in participating rooms.
  i.tuition.fees = [];
  function add(name: string, price: number, count: number, on: (r: Room) => boolean) {
    const active = v.rooms.map((r, k) => on(r) && weekly(r) ? programs[k] : null);
    const seats = sum(active.map(r => r?.seats ?? 0));
    const n = sum(active.map(r => r?.students ?? 0));
    if (!seats) return;
    const students = Math.min(n, Math.round(count * Math.min(1, n / seats)));
    if (price || students) i.tuition.fees.push({ name, perStudent: price, students });
  }
  add("Before care", v.feeBefore, v.careBefore, r => r.early);
  add("After care", v.feeAfter, v.careAfter, r => r.aftercare);
  add("Summer program", v.feeSummer, v.careSummer, r => r.summer && r.weeks < 48);
}

export const hasSummer = (v: Vision) => v.rooms.some(r => r.summer && r.weeks < 48);

/** Keep the original start time and show simultaneous rooms together, so a
 * floater counts only once. These estimates do not assign actual shifts. */
function coreBlocks(i: Inputs, v: Vision) {
  const [h, m] = (i.schedule.blocks.find(b => !/care/i.test(b.name))?.start ?? "08:30").split(":").map(Number);
  const start = h * 60 + m;
  const clock = (duration: number) => {
    const time = Math.min(1439, start + Math.round(duration * 60));
    return [Math.floor(time / 60), time % 60].map(n => String(n).padStart(2, "0")).join(":");
  };
  const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  return weekdays.flatMap((day, index) => {
    const lengths = v.rooms.map(r => hour(r, r.days[index]));
    const ends = [...new Set(lengths.filter(Boolean))].sort((a, b) => a - b);
    return ends.map((end, k) => ({
      name: day, start: clock(ends[k - 1] ?? 0), end: clock(end), attendance: 100,
      programs: v.rooms.filter((_, j) => lengths[j] >= end).map(r => r.name),
    })).filter(b => b.start < b.end);
  }).sort((a, b) => a.start.localeCompare(b.start));
}

/** All rooms share the estimated start. For each interval staff can cover only
 * one classroom. A missing ratio is a question, not a verified legal rule. */
export function staffingEstimate(i: Inputs, v: Vision) {
  const people = (p: Position) => p.count * p.fte;
  const staff = sum(i.staffing.positions.filter(p => p.role !== careLine && p.role !== coverageLine).map(people));
  const paidCare = sum(i.staffing.positions.filter(p => p.role === careLine).map(people)) * 2080;
  const rooms = v.rooms.map(r => {
    const students = i.enrollment.programs.find(p => p.name === r.name)?.students ?? 0;
    const adults = students ? (r.ratio ? Math.ceil(students / r.ratio) : 1) : 0;
    return { r, adults, students };
  });
  let adultsNeeded = 0, gap = 0;
  // Distribute a shared headcount once among the rooms offering care.
  // The resulting shifts are estimates, even if the program charges no fee.
  function careHours(name: string, on: (r: Room) => boolean, hours: number) {
    const children = i.tuition.fees.find(f => f.name === name)?.students ?? 0;
    const active = rooms.filter(({ r, students }) => students && weekly(r) && on(r))
      .sort((a, b) => a.r.id.localeCompare(b.r.id));
    const total = sum(active.map(room => room.students));
    let served = 0, assigned = 0, result = 0;
    for (const { r, students } of active) {
      served += students;
      const group = Math.round(children * served / total) - assigned;
      assigned += group;
      const adults = group && r.ratio ? Math.ceil(group / r.ratio) : Number(group > 0);
      result += adults * hours * r.days.filter(Boolean).length * r.weeks;
    }
    return result;
  }
  const care = careHours("Before care", r => r.early, v.beforeHours) + careHours("After care", r => r.aftercare, v.afterHours);
  // Reuse each distinct length of week and day, instead of assuming a
  // salaried adult can be present in two overlapping rooms.
  let lastWeek = 0;
  for (const week of [...new Set(rooms.map(({ r }) => r.weeks))].sort((a, b) => a - b)) {
    for (let day = 0; day < 5; day++) {
      const spans = rooms.filter(({ r }) => r.weeks >= week && r.days[day])
        .map(({ r, adults }) => ({ hours: hour(r, r.days[day]), adults })).sort((a, b) => a.hours - b.hours);
      let need = sum(spans.map(s => s.adults)), lastHour = 0;
      adultsNeeded = Math.max(adultsNeeded, need);
      for (const span of spans) {
        gap += Math.max(0, need - staff) * (span.hours - lastHour) * (week - lastWeek);
        need -= span.adults;
        lastHour = span.hours;
      }
    }
    lastWeek = week;
  }
  return { adultsNeeded, hours: money(sum(v.rooms.map(weekly))), coverageHours: money(gap + Math.max(0, care - paidCare)) };
}

export function applyOutlook(i: Inputs, v: Vision, index: number, lease: boolean, earlierRevenue: () => number) {
  i.precision = "cents";
  const programs = i.enrollment.programs;
  for (const [k, r] of v.rooms.entries()) programs[k].ageGroup = r.group;
  const groups = [...new Set(v.rooms.map(r => r.group))];
  i.ratios = groups.map(ageGroup => {
    const rules = v.rooms.filter(r => r.group === ageGroup).map(r => r.ratio);
    return { ageGroup, childrenPerAdult: Math.min(...rules), maxGroup: 0 };
  });
  pricing(i, v, index);
  i.schedule.blocks = coreBlocks(i, v);
  const wage = (base: number) => grow(base, v.wageGrowth, index);
  for (const p of i.staffing.positions) {
    p.salary = p.role === careLine ? money(wage(v.hourlyRate) * 2080) : wage(p.salary);
    if (p.role !== careLine) p.end = i.schedule.blocks.reduce((latest, b) => b.end > latest ? b.end : latest, p.start);
  }
  const { coverageHours } = staffingEstimate(i, v);
  if (coverageHours) {
    const count = Math.ceil(coverageHours / 2080);
    // A cost provision cannot certify an actual shift or its qualifications.
    i.staffing.positions.push({ role: coverageLine, count, fte: coverageHours / (count * 2080),
      salary: money(wage(v.hourlyRate) * 2080), room: "", start: "00:00", end: "00:00" });
  }
  if (!lease) {
    const f = i.facilities;
    f.rentMonthly = grow(f.squareFeet * v.rentPerSqft / 12, v.rentGrowth, index);
    f.utilitiesMonthly = money(f.rentMonthly * v.utilitiesPct / 100);
  }
  const additional = (name: string, amount: number) => {
    if (amount) i.otherExpenses.push({ name, amount: money(amount), group: "other" });
  };
  additional("Fixed annual costs", v.fixedOther);
  if (hasSummer(v)) additional("Summer program costs", v.summerCost);
  additional(membershipLine, assess(v, index, i.kind === "charter", earlierRevenue));
  additional("Wildflower loan interest", loanYear(v, index).interest);
}
