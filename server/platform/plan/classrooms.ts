// A worksheet describes intended headcounts, never child records. A cell belongs to a
// room ID + band + school year + level, so changing rooms or years can't retag an edit.
import { z } from "zod";
import { EXERCISES, type AgeGroup } from "./model";

const grades = (from: number, n: number) => Array.from({ length: n }, (_, i) => "Grade " + (from + i));
const bands = [
  { name: "Infant · birth to 18 months", levels: ["0–11 months", "12–17 months"], group: "infant" },
  { name: "Toddler · 18 months to 3 years", levels: ["18–23 months", "24–35 months"], group: "toddler" },
  { name: "Primary · ages 3–6", levels: ["Age 3", "Age 4", "Age 5 / K"], group: "preschool" },
  { name: "Lower Elementary · ages 6–9", levels: grades(1, 3), group: "schoolage" },
  { name: "Upper Elementary · ages 9–12", levels: grades(4, 3), group: "schoolage" },
  { name: "Elementary · ages 6–12", levels: grades(1, 6), group: "schoolage" },
  { name: "Young Adolescent · ages 12–15", levels: grades(7, 3), group: "schoolage" },
  { name: "Older Adolescent · ages 15–18", levels: grades(10, 3), group: "schoolage" },
] as const;
const bandNames = bands.map(b => b.name);
const years = [0, 1, 2, 3, 4];
const day = z.union([z.literal(0), z.literal(0.5), z.literal(1)]);
const cellKey = z.string().regex(/^[0-7]:\d{4}:[0-5]$/).refine(key => {
  const [band, , level] = key.split(":").map(Number);
  return level < bands[band].levels.length;
});
const cutoff = z.string().regex(/^\d{2}-\d{2}$/).refine(v => {
  const date = new Date("2001-" + v + "T00:00:00Z");
  return !Number.isNaN(+date) && date.toISOString().slice(5, 10) === v;
});
const definition = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  name: z.string().trim().min(1).max(120),
  band: z.string().refine(s => bandNames.some(n => n === s)),
  seats: z.number().int().min(1).max(10000),
  fill: z.number().min(0).max(100).default(92),
  tuition: z.number().min(0).max(1_000_000).default(0),
  tuitionBase: z.number().min(0).max(1_000_000).optional(),
  tuitionOverride: z.boolean().default(false),
  days: z.array(day).length(5).default([1, 1, 1, 1, 1]),
  fullHours: z.number().positive().max(24).default(6.5),
  halfHours: z.number().positive().max(24).default(3.5),
  weeks: z.union([z.literal(36), z.literal(40), z.literal(44), z.literal(48)]).default(36),
  early: z.boolean().default(false), aftercare: z.boolean().default(false),
  summer: z.boolean().default(false), summerSaved: z.boolean().default(false),
  ratio: z.number().int().min(0).max(50).default(0),
  savedRatios: z.record(z.string().regex(/^[0-7]$/), z.number().int().min(0).max(50)).default({}),
  cutoff: cutoff.optional(), pattern: z.enum(["young", "all"]).default("all"),
  cells: z.record(cellKey, z.number().int().min(0).max(10000)).refine(v => Object.keys(v).length <= 500).default({}),
  imported: z.array(cellKey).max(50).default([]),
  review: z.boolean().default(false),
});
export type Room = z.infer<typeof definition> & {
  firstYear: number; group: AgeGroup; program: string; target: number;
};

const sum = (arr: number[]) => arr.reduce((s, n) => s + n, 0);
const spread = (n: number, len: number) => Array.from({ length: len }, (_, i) => Math.floor(n / len) + Number(i < n % len));

/** Round the school total once. Equal remainders go by stable ID, never display order. */
function apportion(quotas: number[], ids: string[]) {
  const result = quotas.map(Math.floor);
  const extra = Math.round(sum(quotas)) - sum(result);
  const order = quotas.map((n, i) => ({ i, fraction: n - result[i] }))
    .sort((a, b) => b.fraction - a.fraction || ids[a.i].localeCompare(ids[b.i]));
  for (const { i } of order.slice(0, extra)) result[i]++;
  return result;
}

function inferBand(name: string) {
  if (/infant|nido/i.test(name)) return 0;
  if (/toddler|twos/i.test(name)) return 1;
  if (/primary|preschool|children.?s house|3\D+6/i.test(name)) return 2;
  if (/upper|9\D+12/i.test(name)) return 4;
  if (/lower|6\D+9/i.test(name)) return 3;
  if (/elementary|6\D+12/i.test(name)) return 5;
  if (/young adolescent|middle school/i.test(name)) return 6;
  if (/older adolescent|high school/i.test(name)) return 7;
  return -1;
}

type Answers = Record<string, unknown>;
function legacyRooms(a: Answers, firstYear: number) {
  const amount = (n: unknown) => Number(String(n ?? "").replace(/[$,\s]/g, "")) || 0;
  const reported = (n: unknown) => n != null && String(n).trim() !== "";
  const programs = (Array.isArray(a.program) ? a.program : String(a.program || "").split(";")).map(s => String(s).trim()).filter(Boolean);
  const details = Array.isArray(a.programDetails) ? a.programDetails.filter(row => Array.isArray(row) && row.some(reported)) : [];
  const rows: unknown[][] = details.length ? details : programs.length ? programs.map(p => [p]) : [["Primary"]];
  const capacity = amount(a.capacity);
  const missing = rows.filter(row => !amount(row[1])).length;
  const remainder = capacity - sum(rows.map(row => amount(row[1])));
  const shared = missing ? spread(Math.max(missing, remainder || 12 * missing), missing) : [];
  const rooms = rows.map((row, i) => {
    const id = "room-" + (i + 1);
    const name = String(row[0] || "Classroom " + (i + 1)).slice(0, 110);
    const match = inferBand(name);
    const best = match < 0 && programs.length === 1 ? inferBand(programs[0]) : match;
    const band: number = best < 0 ? 2 : best;
    const price = reported(row[2]) ? amount(row[2]) : amount(a.tuitionFull);
    const seats = amount(row[1]) || shared.shift()!;
    return { id, name: details.length ? name : "Classroom " + (i + 1), band: bands[band].name,
      seats, tuition: price, tuitionOverride: reported(row[2]) || reported(a.tuitionFull),
      weeks: a.calendarType === "Year-round" ? 48 : 36,
      early: amount(a.careBefore) > 0 || amount(a.feeBefore) > 0, aftercare: amount(a.careAfter) > 0 || amount(a.feeAfter) > 0,
      summer: amount(a.careSummer) > 0 || amount(a.feeSummer) > 0,
      cells: {} as Record<string, number>, imported: [] as string[],
      review: best < 0 || !!(capacity && (missing ? remainder < missing : remainder !== 0)) };
  });
  const totals = Array.isArray(a.enrollmentByYear) ? a.enrollmentByYear : [];
  // Keep a reported zero. Share only the remainder after explicit room totals.
  for (let y = 0; y < 7; y++) {
    const index = 3 + y;
    const unallocated = rooms.filter((_, i) => !reported(rows[i][index]));
    const total = amount(totals[y]) - sum(rows.map(row => amount(row[index])));
    const places = sum(unallocated.map(r => r.seats));
    const shares = reported(totals[y]) ? apportion(unallocated.map(r => Math.max(0, total) * r.seats / places), unallocated.map(r => r.id)) : [];
    rooms.forEach((r, i) => {
      if (reported(totals[y]) && (total < 0 || (!places && total !== 0))) r.review = true;
      const count = reported(rows[i][index]) ? amount(rows[i][index]) : shares.shift();
      if (count === undefined) return;
      const b = bandNames.indexOf(r.band);
      spread(count, bands[b].levels.length).forEach((value, k) => {
        const key = [b, firstYear + y, k].join(":");
        r.cells[key] = value;
        r.imported.push(key);
      });
    });
  }
  return rooms;
}

export function cleanRooms(raw: unknown, answers: Answers, firstYear = Number(answers.firstYear) || new Date().getFullYear()): Room[] {
  const parsed = z.array(definition).min(1).max(20).safeParse(raw ?? legacyRooms(answers, firstYear));
  if (!parsed.success) throw new Error("Check classroom names, schedules and places. Enter whole, nonnegative numbers of children.");
  const entries = parsed.data;
  const ids = entries.map(r => r.id);
  if (new Set(ids).size !== ids.length) throw new Error("Two classrooms share an ID. Refresh and try again.");
  const options = EXERCISES.flatMap(s => s.questions).find(q => q.id === "program")!.options!;
  const targets = apportion(entries.map(r => r.seats * r.fill / 100), ids);
  const names = new Set<string>();
  return entries.map((r, i) => {
    let name = r.name;
    for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = r.name.slice(0, 115) + " " + suffix;
    names.add(name.toLowerCase());
    const b = bands.findIndex(b => b.name === r.band);
    // Keep the choice while excluding separate summer from every year-round calculation.
    const saved = r.summer || r.summerSaved;
    return { ...r, name, firstYear, group: bands[b].group, program: options[Math.min(b, 6)],
      target: targets[i], summerSaved: r.weeks === 48 && saved, summer: r.weeks !== 48 && saved };
  });
}

export function roomPath(r: Room) {
  const b = bands.findIndex(b => b.name === r.band);
  const levels = [...bands[b].levels];
  const n = levels.length;
  const keys = levels.map((_, k) => years.map(y => [b, r.firstYear + y, k].join(":")));
  const mix = spread(r.target, n);
  const goal = mix.map((v, k) => r.cells[keys[k][4]] ?? v);
  // Work backwards from the chosen mix. A younger opening delays older
  // groups. An all-ages opening leaves about 10% more room in the first year.
  const baseline = levels.map((_, k) => years.map(y => y === 4 ? mix[k] : goal[(k + 4 - y) % n]));
  const young = baseline.map((row, k) => row.map((v, y) => y < 4 && k > y ? 0 : v));
  let left = Math.round(sum(goal) * 0.1);
  for (let k = n - 1; k >= 0; k--) {
    const reduce = Math.min(left, baseline[k][0]);
    baseline[k][0] -= reduce;
    left -= reduce;
  }
  const opening = (rows: number[][]) => years.slice(0, 4).map(y => sum(rows.map(row => row[y])));
  const presets = { all: opening(baseline), young: opening(young) };
  const estimates = r.pattern === "young" ? young : baseline;
  const counts = estimates.map((row, k) => row.map((v, y) => r.cells[keys[k][y]] ?? v));
  const students = years.map(y => sum(counts.map(row => row[y])));
  const hours = sum(r.days.map(d => d === 1 ? r.fullHours : d === 0.5 ? r.halfHours : 0));
  const checks: string[] = [];
  if (!hours) checks.push("No teaching days yet. Check the classroom schedule.");
  if (r.review) checks.push("Check this classroom’s ages and places against the previous school totals.");
  if (Object.keys(r.cells).some(key => !key.startsWith(b + ":"))) checks.push("Earlier entries are saved with another age group. Switch back to review them.");
  if (b < 2) checks.push("Check moves between rooms using actual birthdays and start dates.");
  for (const y of years) {
    const over = students[y] - r.seats;
    if (over > 0) checks.push("Year " + (y + 1) + " is " + over + " over the " + r.seats + " planned places. Check space and staffing before relying on this tuition.");
    if (!y || b < 2) continue;
    const changes = counts.slice(1).map((row, i) => row[y] - counts[i][y - 1]);
    const extra = sum(changes.map(x => Math.max(0, x)));
    const fewer = sum(changes.map(x => Math.max(0, -x)));
    if (extra || fewer) checks.push("Year " + (y + 1) + " · If everyone moves up, " + [
      fewer ? fewer + " returning " + (fewer === 1 ? "child needs" : "children need") + " another place" : "",
      extra ? extra + " older " + (extra === 1 ? "starter is" : "starters are") + " needed" : "",
    ].filter(Boolean).join(" and ") + ".");
  }
  return { id: r.id, band: r.band, bands: bandNames, firstYear: r.firstYear, levels, keys, estimates, presets, counts, students, hours, checks,
    cutoff: r.cutoff ?? (r.weeks === 48 ? "07-01" : r.weeks === 44 ? "08-01" : "09-01") };
}
