// Helpers that work from the project's own data, in the browser and on the server:
//   - which licensing answers on Prework 2 the city guide can fill (and checking what the AI read from it);
//   - the contractor quote amounts on Visit and check;
//   - the two emails a team sends early on (the zoning letter request and the licensing office);
//   - a calendar file (.ics) with the key lease dates from After we sign, the renewal notice deadline first.
// Nothing here calls the AI. Every value the AI produces goes into the toolkit through aiFill (aiMarks.ts):
// empty fields only, marked "AI · please confirm" with where it came from.

import { usDate } from "./dates";
import { searchJurisdiction } from "./jurisdiction";
import type { Computed } from "./calc";
import { CONTENT as RAW } from "./content";
import type { AiFill } from "./aiMarks";
import type { FacilitiesState } from "./model";
const CONTENT: any = RAW;

const blank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

// ---------- licensing answers from the city guide (Prework 2) ----------

/** The kind of answer each Prework 2 licensing row takes: rows 0, 3 and 5 feed the toolkit's math, row 4 is a choice. */
export type LicensingKind = "number" | "choice" | "text";
export const licensingKind = (i: number): LicensingKind => (i === 0 || i === 3 || i === 5 ? "number" : i === 4 ? "choice" : "text");
export const LICENSING_UNITS: Record<number, string> = { 0: "square feet of classroom space per child", 3: "children per toilet", 5: "square feet of outdoor play space per child" };

/** One licensing answer the AI read from the guide. `answer` is "" when the guide doesn't say. */
export interface LicensingRead { row: number; answer: string; quote: string; source: string }

/** Tidy and check one answer: a positive number for the number rows, one of the options for the choice row. "" if it doesn't fit. */
export function cleanLicensingAnswer(row: number, answer: string): string {
  const a = String(answer ?? "").trim();
  if (!a) return "";
  const kind = licensingKind(row);
  if (kind === "number") {
    const n = parseFloat(a.replace(/,/g, "").replace(/^[^\d.]+/, ""));
    return Number.isFinite(n) && n > 0 && n < 10_000 ? String(+n.toFixed(2)) : "";
  }
  if (kind === "choice") {
    const opts: string[] = CONTENT.prework2.outdoorOptions;
    return opts.find((o) => o.toLowerCase() === a.toLowerCase()) ?? "";
  }
  return a.slice(0, 500);
}

/**
 * The fills for Prework 2's licensing answers from what the AI read in the city guide. Only empty answers are
 * filled (aiFill skips the rest too); an answer the guide doesn't give, or one that doesn't fit the row, is left out.
 */
export function licensingFills(state: FacilitiesState, reads: LicensingRead[], guideName: string): AiFill[] {
  const out: AiFill[] = [];
  for (const r of reads) {
    if (!Number.isInteger(r.row) || r.row < 0 || r.row >= state.prework2.licensing.length) continue;
    if (!blank(state.prework2.licensing[r.row].answer)) continue;
    const answer = cleanLicensingAnswer(r.row, r.answer);
    if (!answer) continue;
    const where = r.source ? `${guideName} (${r.source})` : guideName;
    out.push({ path: `prework2.licensing.${r.row}.answer`, value: answer, source: `${where}, read by AI${r.quote ? `: "${r.quote.slice(0, 160)}"` : ""}` });
  }
  return out;
}

// ---------- contractor quotes (Visit and check) ----------

export interface QuoteSplit { contractor: string; total: number | null; required: number | null; nice: number | null; lines: { text: string; amount: number | null; kind: "Required to open" | "Nice to have" | "Not sure"; why: string }[]; note: string }

/** Which contractor box a new quote goes in: the first with both amounts empty, else null (all three are used). */
export function nextQuoteSlot(state: FacilitiesState, space: number): number | null {
  const k = state.spaces[space]?.quotes.findIndex((q) => q.required === null && q.nice === null) ?? -1;
  return k >= 0 ? k : null;
}

/** The fills for one contractor's two amounts. Only empty ones; a missing or negative amount is left out. */
export function quoteFills(state: FacilitiesState, space: number, slot: number, q: Pick<QuoteSplit, "required" | "nice">, filename: string): AiFill[] {
  const box = state.spaces[space]?.quotes[slot];
  if (!box) return [];
  const ok = (n: number | null) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 100_000_000;
  const source = `the contractor quote ${filename}, split by AI into required to open and nice to have`;
  return ([["required", q.required], ["nice", q.nice]] as const)
    .filter(([f, v]) => box[f] === null && ok(v))
    .map(([f, v]) => ({ path: `spaces.${space}.quotes.${slot}.${f}`, value: Math.round(v as number), source }));
}

// ---------- the two early emails ----------

const or = (v: string | null | undefined, placeholder: string) => (v && String(v).trim() ? String(v).trim() : `[${placeholder}]`);
const children = (s: FacilitiesState, c: Computed) => (c.school.maxKids > 0 ? String(c.school.maxKids) : "[number]");
const ages = (s: FacilitiesState) => {
  const p = s.prework1.program;
  return p ? p.replace(/^[^(]*\(([^)]*)\).*$/, "ages $1").replace(/^(?!ages)/, "") : "[ages]";
};
const opening = (s: FacilitiesState) => {
  if (!s.prework1.openingDate) return "";
  const d = new Date(`${s.prework1.openingDate}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};
const school = (s: FacilitiesState) => s.prework1.schoolName.trim() || "our school";
const signOff = (s: FacilitiesState) => `Thank you,\n[Your name]\n${s.prework1.schoolName.trim() || "[School name]"}\n[Phone or email]`;
const spaceLine = (s: FacilitiesState, i: number) => {
  const sp = s.spaces[i];
  const bits = [sp.sqft ? `about ${sp.sqft.toLocaleString("en-US")} square feet` : "", sp.priorUse ? `used before as ${sp.priorUse.charAt(0).toLowerCase()}${sp.priorUse.slice(1)}` : ""].filter(Boolean);
  return bits.length ? ` The space is ${bits.join(", ")}.` : "";
};

export interface Email { subject: string; body: string }

/** Asking the city's zoning office to confirm, in writing, that a school is allowed at the address. */
export function zoningLetterEmail(s: FacilitiesState, c: Computed, i: number): Email {
  const sp = s.spaces[i];
  const where = or(sp?.address, "address");
  const city = searchJurisdiction(s);
  const when = opening(s);
  return {
    subject: `Zoning confirmation for a small school at ${where}`,
    body: [
      "Hello,",
      `We are planning ${school(s) === "our school" ? "a small Montessori school" : `${school(s)}, a small Montessori school,`} for about ${children(s, c)} children (${ages(s)}) at ${where}${city ? `, ${city}` : ""}.${spaceLine(s, i)}${when ? ` We hope to open in ${when}.` : ""}`,
      "Could you confirm in writing whether a school is allowed at this address under its current zoning, without a hearing, variance, special permit or rezoning?",
      "If something more is needed, could you tell us what it is, what it costs and how long it usually takes? It would also help to know the zoning district, and anything about parking, drop-off or signs we should plan for.",
      "Our lender and our licensing office both ask for this in writing, so a short letter or email from your office would help us a great deal.",
      signOff(s),
    ].join("\n\n"),
  };
}

/** Asking the state licensing office the questions to settle before signing a lease, with what the team knows so far. */
export function licensingOfficeEmail(s: FacilitiesState, c: Computed, i: number | null): Email {
  const sp = i === null ? null : s.spaces[i];
  const rows: any[] = CONTENT.prework2.licensing;
  const known = s.prework2.licensing.map((l, k) => ({ topic: rows[k]?.topic, answer: l.answer.trim() })).filter((x) => x.topic && x.answer);
  const open = s.prework2.licensing.map((l, k) => ({ q: rows[k]?.question as string, answer: l.answer.trim() })).filter((x) => x.q && (!x.answer || x.answer === "Don't know"))
    .map((x) => x.q.replace(/ Wildflower recommends.*$/, "").replace(/ Check both licensing and zoning requirements\.$/, ""));
  const where = sp?.address ? ` at ${sp.address}` : "";
  const city = searchJurisdiction(s);
  const when = opening(s);
  const space = sp ? [
    sp.classroomSqft ? `${sp.classroomSqft.toLocaleString("en-US")} square feet of classroom space` : "",
    sp.outdoorSqft ? `${sp.outdoorSqft.toLocaleString("en-US")} square feet of outdoor play space` : "",
  ].filter(Boolean) : [];
  return {
    subject: `Questions before we sign a lease: ${school(s) === "our school" ? "a new Montessori school" : school(s)}${city ? ` in ${city}` : ""}`,
    body: [
      "Hello,",
      `We are planning ${school(s) === "our school" ? "a small Montessori school" : `${school(s)}, a small Montessori school,`} for about ${children(s, c)} children (${ages(s)})${where}${city ? `, ${city}` : ""}.${sp ? spaceLine(s, i!) : ""}${space.length ? ` It has ${space.join(" and ")}.` : ""}${when ? ` We hope to open in ${when}.` : ""} Before we sign a lease, we want to be sure the space can be licensed.`,
      known.length ? `What we understand so far (please correct anything that is wrong):\n${known.map((x) => `- ${x.topic}: ${x.answer}`).join("\n")}` : "",
      `Our questions:\n${[...open, "Could you look at our floor plan before we sign? How many children could we be licensed for in this space?", "Does our outdoor space, or a nearby park, meet your rules?"].map((q, k) => `${k + 1}. ${q}`).join("\n")}`,
      "Is there a pre-licensing visit or consultation we can schedule?",
      signOff(s),
    ].filter(Boolean).join("\n\n"),
  };
}

// ---------- calendar reminders for the lease (After we sign) ----------

export interface LeaseEvent { title: string; date: string; note: string; yearly?: boolean }

const isoDate = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(v.trim())) ? v.trim() : "");
const shift = (iso: string, days: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

/** The key lease dates as calendar events, the renewal notice deadline (and reminders before it) first. Past one-time dates are left out. */
export function leaseEvents(s: FacilitiesState, c: Computed, todayIso = new Date().toISOString().slice(0, 10)): LeaseEvent[] {
  const f = s.after.fields, r = c.after;
  const name = s.prework1.schoolName.trim() || "School";
  const out: LeaseEvent[] = [];
  const deadline = isoDate(r.renewalDeadline);
  if (deadline) {
    const months = f["Months before lease end to give renewal notice"] || "";
    const how = `Give the landlord written notice by ${usDate(deadline)} if you want to renew${months ? ` (${months} months before the lease ends on ${usDate(r.leaseEnd)})` : ""}. Renewal options: ${f["Renewal options"] || "see the lease"}. Notices go to: ${f["Landlord's address for notices"] || "the address in the lease"}. Check this date against the lease.`;
    out.push({ title: `${name}: renewal notice deadline`, date: deadline, note: `Missing this date can cost you the right to renew. ${how}` });
    out.push({ title: `${name}: decide whether to renew (deadline in 6 months)`, date: shift(deadline, -182), note: `The renewal notice deadline is ${usDate(deadline)}. Start deciding now, and check in with Wildflower facilities support. ${how}` });
    out.push({ title: `${name}: renewal notice due in 30 days`, date: shift(deadline, -30), note: `The renewal notice deadline is ${usDate(deadline)}. ${how}` });
  }
  const end = isoDate(r.leaseEnd);
  if (end) out.push({ title: `${name}: lease ends`, date: end, note: "The last day of the lease, from the lease start date and its length. Check it against the lease." });
  const one = (label: string, title: string, note: string, yearly = false) => { const d = isoDate(f[label]); if (d) out.push({ title: `${name}: ${title}`, date: d, note, yearly }); };
  one("Rent start date", "rent starts", "The first rent payment is due.");
  one("Next rent increase date", "rent goes up", `Rent goes up from this date${f["Current rent per year ($)"] ? ` (now $${f["Current rent per year ($)"]} a year)` : ""}. Check the new amount against the lease.`, true);
  one("Yearly extra-charges statement due", "yearly extra-charges statement due", "The landlord's yearly statement of NNN and CAM charges is due. Check it against last year's and against the lease.", true);
  one("Insurance certificate renewal date", "insurance certificate renewal", "Send the landlord the new insurance certificate.", true);
  const kept = out.filter((e) => e.yearly || e.date >= todayIso);
  const first = deadline ? kept.filter((e) => e === out[0]) : [];
  return [...first, ...kept.filter((e) => !first.includes(e)).sort((a, b) => a.date.localeCompare(b.date))];
}

const icsText = (t: string) => t.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
/** RFC 5545 folds lines longer than 75 octets. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = []; let cur = "", n = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    if (n + len > (parts.length ? 74 : 75)) { parts.push(cur); cur = ""; n = 0; }
    cur += ch; n += len;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

/** A calendar file with the lease's key dates, each an all-day event with a reminder two weeks before (one day for reminders). */
export function leaseCalendar(events: LeaseEvent[], opts: { stamp?: string; until?: string; uidBase?: string } = {}): string {
  const stamp = (opts.stamp ?? new Date().toISOString()).replace(/[-:]/g, "").replace(/\.\d+/, "").slice(0, 15) + "Z";
  const day = (iso: string) => iso.replace(/-/g, "");
  const until = isoDate(opts.until);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Wildflower Schools//MyWildflower facilities toolkit//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const e of events) {
    const slug = e.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
    const early = /deadline in 6 months|due in 30 days/.test(e.title);
    lines.push("BEGIN:VEVENT", `UID:${slug}-${day(e.date)}${opts.uidBase ? `-${opts.uidBase}` : ""}@mywildflower`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(e.date)}`, `DTEND;VALUE=DATE:${day(shift(e.date, 1))}`, `SUMMARY:${icsText(e.title)}`, `DESCRIPTION:${icsText(`${e.note}\n\nFrom the MyWildflower facilities toolkit (After we sign).`)}`, "TRANSP:TRANSPARENT");
    if (e.yearly) lines.push(`RRULE:FREQ=YEARLY${until ? `;UNTIL=${day(until)}` : ""}`);
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(e.title)}`, `TRIGGER:-P${early ? 1 : 14}D`, "END:VALARM", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
