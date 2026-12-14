// Filing hand-offs (Dec 14 2026; see ./catalog.ts for the filings). For each filing a school makes (incorporation,
// the EIN, the tax exemption, state registrations, the child care license, public funding) MyWildflower:
//   - gathers what the form will ask, starting from what it already knows: Field Guide's school record (legal name,
//     state, teacher leaders, board, bylaws), the school's facts (capacity, hours, ratios), earlier filings (the EIN,
//     the incorporation date) and School settings (payroll);
//   - links to the exact government page (filing_links, kept by the support team at Admin > Filing links); and
//   - records what came back (status, dates, number, certificate). Field Guide keeps that record as a school fact in
//     its group "filings" (Field Guide's contracts: schoolFacts.ts); school_filings (sql/030_filings.sql) is the
//     school's own copy and its answers to the form's questions.
// The school's own people do everything here as themselves (RLS). Field Guide takes facts only from the school's
// current teacher leaders, so for anyone else the record is saved here only, and the page says so.

import { asUser, type Q } from "../db";
import { fieldGuide, fieldGuideConfigured, FieldGuideError } from "../fieldguide";
import { fieldGuideSchool } from "../plan/staff";
import { STATES } from "../statecards/service";
import { payrollHome, type Payroll } from "../staff/service";
import { confirmedName, resendConfirmation } from "../worksheets/service";
import { GROUPS, HANDOFFS, HANDOFF_BY_KEY, STATUSES, STATUS_LABEL, type FilingStatus, type Handoff, type Question, type Source } from "./catalog";

export type Person = { userId: string; email: string };
export class FilingError extends Error { constructor(public status: number, message: string) { super(message); } }

const SOURCE = "MyWildflower filing hand-off";

/* ---------- small checks ---------- */

const text = (v: unknown, max: number, what: string): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (s.length > max) throw new FilingError(400, `${what}: please keep it under ${max} characters.`);
  return s;
};
const day = (v: unknown, what: string): string | null => {
  const s = text(v, 10, what);
  if (!s) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new FilingError(400, `${what}: use a real date like 2027-03-01.`);
  return s;
};
const https = (v: unknown, what: string): string | null => {
  const s = text(v, 1000, what);
  if (!s) return null;
  if (!/^https:\/\/\S{3,}$/.test(s)) throw new FilingError(400, `${what} needs a full web address starting with https://`);
  return s;
};
const stateCode = (v: unknown): string | null => {
  const s = text(v, 2, "State");
  if (!s) return null;
  const c = s.toUpperCase();
  if (!STATES[c]) throw new FilingError(400, "Choose a state.");
  return c;
};
function handoffOf(key: string): Handoff {
  const h = HANDOFF_BY_KEY.get(key);
  if (!h) throw new FilingError(404, "There is no such filing.");
  return h;
}

async function mustBeAtSchool(q: Q, schoolKey: string) {
  const [r] = await q<{ ok: boolean }>("SELECT $1 IN (SELECT wf_my_school_keys()) AS ok", [schoolKey]);
  if (!r?.ok) throw new FilingError(403, "Only people at this school can see its filings.");
}

/* ---------- rows ---------- */

interface Row {
  handoff: string; status: FilingStatus; route: string | null; state_code: string | null; agency: string | null;
  filed_on: string | null; number: string | null; approved_on: string | null; expires_on: string | null; link: string | null;
  note: string | null; answers: Record<string, string>; fg_saved_at: Date | null; updated_at: Date;
}
const ROW = `handoff, status, route, state_code, agency, filed_on::text, number, approved_on::text, expires_on::text, link, note, answers, fg_saved_at, updated_at`;

export interface FilingRecord {
  status: FilingStatus; route: string | null; state: string | null; agency: string | null; filedOn: string | null; number: string | null;
  approvedOn: string | null; expiresOn: string | null; link: string | null; note: string | null;
}
const record = (r: Row | undefined | null): FilingRecord | null => r ? {
  status: r.status, route: r.route, state: r.state_code, agency: r.agency, filedOn: r.filed_on, number: r.number,
  approvedOn: r.approved_on, expiresOn: r.expires_on, link: r.link, note: r.note,
} : null;

/** A record as Field Guide keeps it: empty fields left out. */
function factRecord(h: Handoff, r: FilingRecord): Record<string, string> {
  const out: Record<string, string> = { status: r.status };
  if (h.listName) out.name = h.listName;
  for (const [k, v] of Object.entries({ route: r.route, state: r.state, agency: r.agency, filedOn: r.filedOn, number: r.number, approvedOn: r.approvedOn, expiresOn: r.expiresOn, link: r.link, note: r.note })) {
    if (v) out[k] = v;
  }
  return out;
}
/** Field Guide's record back into the page's shape. */
function fromFact(v: any): FilingRecord | null {
  if (!v || typeof v !== "object" || !STATUSES.includes(v.status)) return null;
  return { status: v.status, route: v.route ?? null, state: v.state ?? null, agency: v.agency ?? null, filedOn: v.filedOn ?? null, number: v.number ?? null,
    approvedOn: v.approvedOn ?? null, expiresOn: v.expiresOn ?? null, link: v.link ?? null, note: v.note ?? null };
}

/* ---------- what Field Guide knows ---------- */

type Fact = { key: string; inForce: { value: unknown } | null; working: { value: unknown } | null };
export interface FgSchool {
  school: {
    name: string; state: string | null; status?: string | null; stage?: string | null;
    legalEntity: { name: string; ein?: string | null; fiscalYearEndMonth: number | null } | null;
    addresses?: { physical: string | null; mailing: string | null };
  };
  teacherLeaders: Array<{ name: string; email?: string | null }>;
  board: Array<{ name: string; role: string | null; current: boolean }>;
  documents: Array<{ type: string | null; link: string | null; date: string | null }>;
}
export interface Context { connected: boolean; linked: boolean; fgId: string | null; school: FgSchool | null; facts: Fact[]; message: string | null }

/** What Field Guide holds for the school: its record and its facts. Other tools (in-app forms) read it too. */
export async function fgContext(who: Person, schoolKey: string): Promise<Context> {
  if (!fieldGuideConfigured()) return { connected: false, linked: false, fgId: null, school: null, facts: [], message: null };
  const fgId = await fieldGuideSchool(who.userId, schoolKey);
  if (!fgId) return { connected: true, linked: false, fgId: null, school: null, facts: [], message: null };
  try {
    const [school, facts] = await Promise.all([
      fieldGuide<FgSchool>("GET", `/schools/${fgId}`),
      fieldGuide<{ facts: Fact[] }>("GET", `/schools/${fgId}/facts`),
    ]);
    return { connected: true, linked: true, fgId, school, facts: facts.facts ?? [], message: null };
  } catch {
    return { connected: true, linked: true, fgId, school: null, facts: [], message: "Field Guide couldn't be reached, so this shows what's saved in MyWildflower." };
  }
}
const factValue = (ctx: Context, key: string): unknown => {
  const f = ctx.facts.find((x) => x.key === key);
  return f ? (f.working ? f.working.value : f.inForce?.value ?? null) : null;
};
/** The filing Field Guide has for a hand-off (its own fact, or its entry in a list fact). */
function fgFiling(ctx: Context, h: Handoff): FilingRecord | null {
  const v = ctx.facts.find((x) => x.key === h.fact)?.inForce?.value;
  if (!h.listName) return fromFact(v);
  return Array.isArray(v) ? fromFact(v.find((e: any) => e?.name === h.listName)) : null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** What MyWildflower already knows for a question, and where it came from. */
function known(src: Source, ctx: Context, rows: Map<string, Row>, payroll: Payroll | null, name: NameStatus): { value: string; from: string } | null {
  const fg = ctx.school;
  const filing = (k: string) => rows.get(k) ?? null;
  const v = (value: unknown, from: string) => {
    if (value === null || value === undefined) return null;
    const s = Array.isArray(value) ? value.filter(Boolean).join(", ") : String(value).trim();
    return s ? { value: s, from } : null;
  };
  switch (src) {
    case "fg.legalName": return v(fg?.school.legalEntity?.name ?? null, "Field Guide (legal entity)") ?? (name.confirmed && name.name ? { value: name.name, from: name.from } : null);
    case "fg.mailingAddress": return v(fg?.school.addresses?.mailing ?? null, "Field Guide (school locations)");
    case "fg.physicalAddress": return v(fg?.school.addresses?.physical ?? null, "Field Guide (school locations)");
    case "fg.state": return v(fg?.school.state ? STATES[fg.school.state] ?? fg.school.state : null, "Field Guide");
    case "fg.teacherLeaders": return v(fg?.teacherLeaders.map((t) => t.name), "Field Guide (teacher leaders)");
    case "fg.board": return v(fg?.board.filter((b) => b.current).map((b) => (b.role ? `${b.name} (${b.role})` : b.name)), "Field Guide (board)");
    case "fg.fiscalYearEnd": { const m = fg?.school.legalEntity?.fiscalYearEndMonth; return v(m && m >= 1 && m <= 12 ? MONTHS[m - 1] : null, "Field Guide (legal entity)"); }
    case "fg.bylaws": return v(fg?.documents.find((d) => /bylaws/i.test(d.type ?? "") && d.link)?.link ?? null, "Field Guide (governance documents)");
    case "fg.ein": return v(fg?.school.legalEntity?.ein ?? null, "Field Guide (legal entity)");
    case "fact.capacity": return v(factValue(ctx, "capacity"), "School profile");
    case "fact.program": return v(factValue(ctx, "program"), "School profile");
    case "fact.dayHours": return v(factValue(ctx, "dayHours"), "School profile");
    case "fact.ratios": return v(factValue(ctx, "ratios"), "School profile");
    case "fact.firstYear": return v(factValue(ctx, "firstYear"), "School profile");
    case "fact.tuitionFull": { const t = Number(factValue(ctx, "tuitionFull")); return Number.isFinite(t) && t > 0 ? { value: `$${t.toLocaleString("en-US")} a year (full tuition)`, from: "School profile" } : null; }
    case "fact.staffTotal": {
      const n = ["staffTeacherLeaders", "staffAssistants", "staffBeforeAfter"].map((k) => Number(factValue(ctx, k)) || 0).reduce((a, b) => a + b, 0);
      return n > 0 ? { value: String(n), from: "School profile (staff at full enrollment)" } : null;
    }
    case "filing.incorporation.approvedOn": { const r = filing("incorporation"); return v(r?.approved_on ?? r?.filed_on ?? null, "Your incorporation filing"); }
    case "filing.incorporation.number": return v(filing("incorporation")?.number ?? null, "Your incorporation filing");
    case "filing.incorporation.link": return v(filing("incorporation")?.link ?? null, "Your incorporation filing");
    case "filing.ein.number": return v(filing("ein")?.number ?? null, "Your EIN filing") ?? v(fg?.school.legalEntity?.ein ?? null, "Field Guide (legal entity)");
    case "filing.exemption.link": return v(filing("exemption")?.link ?? null, "Your tax exemption filing");
    case "filing.exemption.approvedOn": return v(filing("exemption")?.approved_on ?? null, "Your tax exemption filing");
    case "filing.license.number": return v(filing("license")?.number ?? null, "Your license filing");
    case "staff.payroll": return v(payrollHome(payroll)?.label ?? null, "School settings");
  }
}

/* ---------- reading ---------- */

async function load(who: Person, schoolKey: string) {
  return asUser(who.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const rows = await q<Row>(`SELECT ${ROW} FROM school_filings WHERE school_key = $1`, [schoolKey]);
    const [settings] = await q<{ state_code: string | null }>("SELECT state_code FROM school_filing_settings WHERE school_key = $1", [schoolKey]);
    const [staff] = await q<{ payroll: Payroll | null }>("SELECT payroll FROM staff_settings WHERE school_key = $1", [schoolKey]);
    return { rows: new Map(rows.map((r) => [r.handoff, r])), savedState: settings?.state_code ?? null, payroll: staff?.payroll ?? null };
  });
}

const page = (schoolKey: string, h?: string) => `/school/${encodeURIComponent(schoolKey)}/filings${h ? `/${h}` : ""}`;

function stateOf(ctx: Context, savedState: string | null): string | null {
  const fg = ctx.school?.school.state?.toUpperCase() ?? null;
  return fg && STATES[fg] ? fg : savedState;
}

/** The record to show: this school's own, else what Field Guide has (staff may have recorded it there). */
const current = (h: Handoff, rows: Map<string, Row>, ctx: Context) => record(rows.get(h.key)) ?? fgFiling(ctx, h);

/* ---------- what must come first (Matt, Dec 14 2026: enforce, don't just say) ---------- */

/**
 * The school's name as Wildflower confirmed it. Field Guide's fact comes first, then a confirmation recorded on the
 * name proposal here. A school Field Guide already shows with a legal entity, or past Planning, named itself before
 * this was tracked, so it counts as confirmed.
 */
export interface NameStatus { confirmed: boolean; name: string | null; on: string | null; from: string }
function nameStatus(ctx: Context, local: Awaited<ReturnType<typeof confirmedName>>): NameStatus {
  const f = ctx.facts.find((x) => x.key === "confirmedSchoolName")?.inForce?.value;
  const on = ctx.facts.find((x) => x.key === "schoolNameConfirmedOn")?.inForce?.value;
  if (typeof f === "string" && f.trim()) return { confirmed: true, name: f.trim(), on: typeof on === "string" ? on : null, from: "Confirmed by Wildflower (Field Guide)" };
  if (local) return { confirmed: true, name: local.name, on: local.on, from: "Confirmed by Wildflower" };
  const s = ctx.school?.school;
  if (s?.legalEntity?.name) return { confirmed: true, name: s.legalEntity.name, on: null, from: "Field Guide (legal entity)" };
  if (s && (s.status === "open" || s.stage === "startup" || /^year/i.test(s.stage ?? ""))) return { confirmed: true, name: s.name, on: null, from: "Field Guide (school record)" };
  return { confirmed: false, name: null, on: null, from: "" };
}

export interface Blocker { short: string; text: string; link: string }
const done = (r: FilingRecord | null) => r?.status === "approved" || r?.status === "not_needed";

/** What has to happen before this hand-off can be recorded as filed or approved. Preparing is always allowed. */
function blockersFor(h: Handoff, schoolKey: string, rows: Map<string, Row>, ctx: Context, name: NameStatus): Blocker[] {
  const out: Blocker[] = [];
  for (const k of h.after ?? []) {
    const a = HANDOFF_BY_KEY.get(k)!;
    if (!done(current(a, rows, ctx))) out.push({ short: a.title, text: `${a.title}: record it as approved (or not needed) first.`, link: page(schoolKey, k) });
  }
  if (h.key === "incorporation") {
    const legacy = !!ctx.school?.school.legalEntity?.name;
    if (!name.confirmed) {
      out.push({ short: "your school name, confirmed by Wildflower", text: "Wildflower hasn't confirmed your school's name yet. Finish your name proposal and send it to Wildflower; incorporation opens once they confirm it.",
        link: `/school/${encodeURIComponent(schoolKey)}/documents/worksheets/new?kind=name-proposal` });
    }
    // The articles name the initial directors (SSJ: Incorporate the business waits on Form the board).
    if (ctx.school && !legacy && !ctx.school.board.some((b) => b.current)) {
      out.push({ short: "your board", text: "Form your board first: the articles name your initial directors, and Field Guide doesn't show anyone on your board yet.", link: "/board" });
    }
  }
  return out;
}

/** Where to change an answer MyWildflower takes from somewhere else. */
function changeAt(src: Source, schoolKey: string, name: NameStatus): { label: string; link: string } {
  const school = `/school/${encodeURIComponent(schoolKey)}`;
  if (src === "fg.legalName" && !name.confirmed) return { label: "your name proposal", link: `${school}/documents/worksheets/new?kind=name-proposal` };
  if (src === "fg.board" || src === "fg.bylaws") return { label: "your Board", link: "/board" };
  if (src === "fg.state") return { label: "Filings", link: `${school}/filings` };
  if (src.startsWith("fg.")) return { label: "Wildflower (Support@), who keep it in Field Guide", link: `${school}/support` };
  if (src.startsWith("fact.")) return { label: "your School profile", link: `${school}/profile` };
  if (src === "staff.payroll") return { label: "School settings", link: `${school}/settings?tab=staff` };
  const h = src.split(".")[1];
  return { label: `your ${HANDOFF_BY_KEY.get(h)?.title ?? "earlier"} filing`, link: page(schoolKey, h) };
}
/** Answers that always come from their source, even before it has one: nobody types the board or the legal name. */
const ALWAYS_FROM_SOURCE = new Set<Source>(["fg.legalName", "fg.teacherLeaders", "fg.board"]);

async function nameFor(who: Person, schoolKey: string, ctx: Context) {
  await resendConfirmation(who.userId, schoolKey).catch(() => {});
  return nameStatus(ctx, await confirmedName(who.userId, schoolKey).catch(() => null));
}

/** Every hand-off for the school, grouped, with where each stands. */
export async function listFilings(who: Person, schoolKey: string) {
  const { rows, savedState } = await load(who, schoolKey);
  const ctx = await fgContext(who, schoolKey);
  const state = stateOf(ctx, savedState);
  const name = await nameFor(who, schoolKey, ctx);
  const items = HANDOFFS.map((h) => {
    const r = current(h, rows, ctx);
    const waitingOn = (h.after ?? []).filter((k) => !done(current(HANDOFF_BY_KEY.get(k)!, rows, ctx))).map((k) => HANDOFF_BY_KEY.get(k)!.title);
    const blockedBy = done(r) || r?.status === "filed" ? [] : blockersFor(h, schoolKey, rows, ctx, name);
    return {
      key: h.key, group: h.group, title: h.title, about: h.about, when: h.when, link: page(schoolKey, h.key),
      status: r?.status ?? null, statusLabel: r ? STATUS_LABEL[r.status] : "Not started",
      filedOn: r?.filedOn ?? null, approvedOn: r?.approvedOn ?? null, number: r?.number ?? null, expiresOn: r?.expiresOn ?? null,
      waitingOn, blockedBy, inFieldGuide: !!fgFiling(ctx, h),
    };
  });
  return {
    schoolKey, state, name, stateName: state ? STATES[state] : null, stateFromFieldGuide: !!ctx.school?.school.state,
    fieldGuide: { connected: ctx.connected, linked: ctx.linked, message: ctx.message },
    groups: (Object.keys(GROUPS) as Array<keyof typeof GROUPS>).map((g) => ({ key: g, label: GROUPS[g], items: items.filter((i) => i.group === g) })),
    states: Object.entries(STATES).map(([code, name]) => ({ code, name })),
  };
}

export interface LinkRow { id: string; state_code: string; handoff: string; label: string; url: string; note: string | null; position: number; checked_on: string | null }

async function linksFor(userId: string, handoff: string, state: string | null) {
  const rows = await asUser(userId, (q) => q<LinkRow>(
    `SELECT id, state_code, handoff, label, url, note, position, checked_on::text FROM filing_links
      WHERE handoff = $1 AND state_code IN ('US', $2) ORDER BY state_code = 'US', position, label`, [handoff, state ?? "US"]));
  const shape = (r: LinkRow) => ({ label: r.label, url: r.url, note: r.note, checkedOn: r.checked_on });
  return { state: rows.filter((r) => r.state_code !== "US").map(shape), federal: rows.filter((r) => r.state_code === "US").map(shape) };
}

/** One hand-off: what it is, the questions with what's known, what's missing, where to file, and the record. */
export async function getFiling(who: Person, schoolKey: string, handoff: string) {
  const h = handoffOf(handoff);
  const { rows, savedState, payroll } = await load(who, schoolKey);
  const ctx = await fgContext(who, schoolKey);
  const state = stateOf(ctx, savedState);
  const name = await nameFor(who, schoolKey, ctx);
  const saved = rows.get(h.key)?.answers ?? {};
  const questions = h.questions.map((qn: Question) => {
    const k = qn.from ? known(qn.from, ctx, rows, payroll, name) : null;
    // What another part of MyWildflower or Field Guide already holds is shown, not typed again: change it where it lives.
    const locked = !!qn.from && (!!k || ALWAYS_FROM_SOURCE.has(qn.from));
    const own = !locked && typeof saved[qn.id] === "string" && saved[qn.id].trim() ? saved[qn.id] : null;
    return { ...qn, value: own ?? k?.value ?? null, from: own ? "You" : k?.from ?? null, locked, changeAt: qn.from && locked ? changeAt(qn.from, schoolKey, name) : null };
  });
  const r = current(h, rows, ctx);
  const links = await linksFor(who.userId, h.key, state);
  return {
    schoolKey, key: h.key, group: h.group, groupLabel: GROUPS[h.group], title: h.title, about: h.about, who: h.who, when: h.when,
    routes: h.routes ?? [], steps: h.steps, numberLabel: h.numberLabel, linkLabel: h.linkLabel,
    name, blockedBy: done(r) || r?.status === "filed" ? [] : blockersFor(h, schoolKey, rows, ctx, name),
    after: (h.after ?? []).map((k) => { const a = HANDOFF_BY_KEY.get(k)!; const ar = current(a, rows, ctx); return { key: k, title: a.title, status: ar?.status ?? null, link: page(schoolKey, k) }; }),
    state, stateName: state ? STATES[state] : null, stateFromFieldGuide: !!ctx.school?.school.state,
    questions, missing: questions.filter((x) => !x.optional && !x.value).map((x) => x.label),
    links, stateCard: h.stateCard && state ? `/library/state/${state}/${h.stateCard}` : null,
    stateCardTopic: h.stateCard && state ? h.stateCard : null,
    search: state ? `https://www.google.com/search?q=${encodeURIComponent(`${STATES[state]} ${h.title.replace(/^(Get|Apply for|Apply to|Enroll as|Join|Open|Register|Become|Incorporate)\s+/i, "")} site:.gov`)}` : null,
    support: h.support ? { topic: h.support.topic, title: h.support.title } : null,
    record: r, recordFrom: rows.get(h.key) ? "school" : r ? "fieldGuide" : null,
    fieldGuide: { connected: ctx.connected, linked: ctx.linked, saved: !!rows.get(h.key)?.fg_saved_at, message: ctx.message },
    statuses: STATUSES.map((s) => ({ key: s, label: STATUS_LABEL[s] })),
    link: page(schoolKey, h.key),
  };
}

/* ---------- writing ---------- */

async function upsert(q: Q, schoolKey: string, h: Handoff, set: Record<string, unknown>, who: Person) {
  const cols = Object.keys(set);
  const vals = Object.values(set);
  await q(
    `INSERT INTO school_filings (school_key, handoff, ${cols.join(", ")}, updated_by) VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(", ")}, $${cols.length + 3})
     ON CONFLICT (school_key, handoff) DO UPDATE SET ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [schoolKey, h.key, ...vals, who.email]);
}

/** Saves the school's answers to the form's questions. An empty answer goes back to what MyWildflower knows. */
export async function saveAnswers(who: Person, schoolKey: string, handoff: string, body: any) {
  const h = handoffOf(handoff);
  const input = body?.answers;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new FilingError(400, "Send the answers.");
  const ids = new Set(h.questions.map((x) => x.id));
  const view = await getFiling(who, schoolKey, handoff);
  const locked = new Map(view.questions.filter((x) => x.locked).map((x) => [x.id, x]));
  for (const k of Object.keys(input)) {
    const l = locked.get(k);
    if (l && typeof input[k] === "string" && input[k].trim()) throw new FilingError(400, `${l.label} comes from ${l.from ?? "elsewhere in MyWildflower"}. Change it in ${l.changeAt?.label ?? "the place it comes from"}.`);
  }
  await asUser(who.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const [row] = await q<{ answers: Record<string, string> }>("SELECT answers FROM school_filings WHERE school_key = $1 AND handoff = $2", [schoolKey, h.key]);
    const answers = { ...(row?.answers ?? {}) };
    for (const [k, v] of Object.entries(input)) {
      if (!ids.has(k)) throw new FilingError(400, `"${k}" isn't one of this filing's questions.`);
      const t = text(v, 5000, h.questions.find((x) => x.id === k)!.label);
      if (t) answers[k] = t; else delete answers[k];
    }
    if (row) await q("UPDATE school_filings SET answers = $3::jsonb, updated_by = $4, updated_at = now() WHERE school_key = $1 AND handoff = $2", [schoolKey, h.key, JSON.stringify(answers), who.email]);
    else await upsert(q, schoolKey, h, { answers: JSON.stringify(answers) }, who);
  });
  return getFiling(who, schoolKey, handoff);
}

/** Sends a hand-off's record to Field Guide: saved as a working value and settled as decided at once. */
/**
 * Field Guide also keeps a few Startup Journey facts that a filing settles (the license path, agency and dates, the
 * state tax exemption and the charity registration dates). A filing record fills them in so milestones and filings
 * agree; it only adds what it knows and never clears a value the school entered another way.
 */
export function milestoneFacts(h: Handoff, r: FilingRecord | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!r) return out;
  if (h.key === "license") {
    if (r.status === "not_needed") out.licensingPath = "License-exempt";
    else if (r.status === "filed" || r.status === "approved") out.licensingPath = "Licensed";
    if (r.agency) out.licensingAgency = r.agency;
    if (r.filedOn) out.licenseAppliedOn = r.filedOn;
    if (r.status === "approved" && r.approvedOn) out.licenseGrantedOn = r.approvedOn;
  } else if (h.key === "state_tax") {
    if (r.status === "approved" && r.approvedOn) out.stateTaxExemptionOn = r.approvedOn;
  } else if (h.key === "charity") {
    if (r.filedOn) out.charitableRegistrationOn = r.filedOn;
  }
  return out;
}

async function sendToFieldGuide(who: Person, schoolKey: string, h: Handoff): Promise<{ saved: boolean; message: string | null }> {
  if (!fieldGuideConfigured()) return { saved: false, message: null };
  const fgId = await fieldGuideSchool(who.userId, schoolKey);
  if (!fgId) return { saved: false, message: "Saved in MyWildflower. This school isn't linked to Field Guide yet, so Field Guide doesn't have it." };
  const rows = await asUser(who.userId, (q) => q<Row>(`SELECT ${ROW} FROM school_filings WHERE school_key = $1`, [schoolKey]));
  let value: unknown;
  if (h.listName) {
    // A list fact holds every hand-off that shares it; entries Field Guide has under other names (staff added) stay.
    const got = await fieldGuide<{ facts: Fact[] }>("GET", `/schools/${fgId}/facts`);
    const was = got.facts.find((f) => f.key === h.fact)?.inForce?.value;
    const ours = HANDOFFS.filter((x) => x.fact === h.fact && x.listName);
    const kept = (Array.isArray(was) ? was : []).filter((e: any) => !ours.some((x) => x.listName === e?.name));
    const mine = ours.map((x) => { const r = record(rows.find((row) => row.handoff === x.key)); return r ? factRecord(x, r) : null; }).filter(Boolean);
    value = [...kept, ...mine];
  } else {
    const r = record(rows.find((row) => row.handoff === h.key));
    value = r ? factRecord(h, r) : null;
  }
  const facts: Record<string, unknown> = { [h.fact]: value, ...milestoneFacts(h, record(rows.find((row) => row.handoff === h.key))) };
  await fieldGuide("PUT", `/schools/${fgId}/facts`, { body: { facts, source: SOURCE }, actingFor: who.email });
  await fieldGuide("POST", `/schools/${fgId}/facts/settle`, { body: { status: "decided", keys: Object.keys(facts), source: SOURCE }, actingFor: who.email });
  await asUser(who.userId, (q) => q("UPDATE school_filings SET fg_saved_at = now() WHERE school_key = $1 AND handoff = $2", [schoolKey, h.key]));
  return { saved: true, message: null };
}

function why(e: unknown): string {
  if (e instanceof FieldGuideError && e.status === 403) return "Saved in MyWildflower. Field Guide takes a school's filings only from its teacher leaders, so it wasn't changed there.";
  if (e instanceof FieldGuideError && e.status === 400) return `Saved in MyWildflower, but Field Guide didn't take it: ${e.message}`;
  return "Saved in MyWildflower. Field Guide couldn't be reached; save again later to send it there.";
}

/** Records where a filing stands and what came back, here and in Field Guide. */
export async function recordFiling(who: Person, schoolKey: string, handoff: string, body: any) {
  const h = handoffOf(handoff);
  const status = String(body?.status ?? "");
  if (!(STATUSES as readonly string[]).includes(status)) throw new FilingError(400, "Say where the filing stands.");
  const route = text(body?.route, 100, "Route");
  if (route && h.routes && !h.routes.some((r) => r.key === route)) throw new FilingError(400, "Choose one of the ways to file.");
  const set = {
    status, route, state_code: stateCode(body?.state), agency: text(body?.agency, 200, "Agency"),
    filed_on: day(body?.filedOn, "Date filed"), number: text(body?.number, 100, h.numberLabel),
    approved_on: day(body?.approvedOn, "Date approved"), expires_on: day(body?.expiresOn, "Expires"),
    link: https(body?.link, h.linkLabel), note: text(body?.note, 2000, "Note"),
  };
  if ((status === "filed" || status === "approved") && !set.filed_on && !set.approved_on) throw new FilingError(400, "Add the date you filed it.");
  if (set.filed_on && set.approved_on && set.approved_on < set.filed_on) throw new FilingError(400, "The approval date is before the filing date.");
  if (h.key === "ein" && set.number) {
    const digits = set.number.replace(/\D/g, "");
    if (digits.length !== 9) throw new FilingError(400, "An EIN has nine digits, like 12-3456789.");
    set.number = `${digits.slice(0, 2)}-${digits.slice(2)}`;
  }
  if (status === "filed" || status === "approved") {
    // A filing already recorded as filed or approved can be corrected; a new one waits on what comes first.
    const { rows } = await load(who, schoolKey);
    const ctx = await fgContext(who, schoolKey);
    const was = current(h, rows, ctx);
    if (!(was?.status === "filed" || was?.status === "approved")) {
      const blocked = blockersFor(h, schoolKey, rows, ctx, await nameFor(who, schoolKey, ctx));
      if (blocked.length) throw new FilingError(409, `Not yet: ${blocked.map((b) => b.text).join(" ")}`);
    }
  }
  await asUser(who.userId, async (q) => { await mustBeAtSchool(q, schoolKey); await upsert(q, schoolKey, h, { ...set, fg_saved_at: null }, who); });
  let fg: { saved: boolean; message: string | null };
  try { fg = await sendToFieldGuide(who, schoolKey, h); } catch (e) { fg = { saved: false, message: why(e) }; }
  const out = await getFiling(who, schoolKey, handoff);
  return { ...out, fieldGuide: { ...out.fieldGuide, saved: fg.saved, message: fg.message ?? out.fieldGuide.message } };
}

/** The school's state, for schools Field Guide doesn't place yet. */
export async function setState(who: Person, schoolKey: string, body: any) {
  const s = stateCode(body?.state);
  await asUser(who.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    await q(`INSERT INTO school_filing_settings (school_key, state_code) VALUES ($1, $2)
             ON CONFLICT (school_key) DO UPDATE SET state_code = EXCLUDED.state_code, updated_at = now()`, [schoolKey, s]);
  });
  return listFilings(who, schoolKey);
}

/* ---------- the support team's list of government pages ---------- */

async function team(q: Q): Promise<boolean> {
  const [r] = await q<{ ok: boolean }>("SELECT wf_is_support_team() AS ok");
  return !!r?.ok;
}

export async function listLinks(who: Person) {
  return asUser(who.userId, async (q) => {
    const canEdit = await team(q);
    const rows = await q<LinkRow>("SELECT id, state_code, handoff, label, url, note, position, checked_on::text FROM filing_links ORDER BY state_code = 'US' DESC, state_code, handoff, position, label");
    return {
      canEdit,
      handoffs: HANDOFFS.map((h) => ({ key: h.key, title: h.title })),
      states: [{ code: "US", name: "Federal (every state)" }, ...Object.entries(STATES).map(([code, name]) => ({ code, name }))],
      links: rows.map((r) => ({ id: r.id, state: r.state_code, handoff: r.handoff, label: r.label, url: r.url, note: r.note, position: r.position, checkedOn: r.checked_on })),
    };
  });
}

export async function saveLink(who: Person, body: any) {
  const state = String(body?.state ?? "").toUpperCase();
  if (state !== "US" && !STATES[state]) throw new FilingError(400, "Choose a state, or Federal.");
  const h = handoffOf(String(body?.handoff ?? ""));
  const label = text(body?.label, 200, "Label");
  if (!label) throw new FilingError(400, "Give the link a label.");
  const url = https(body?.url, "The link");
  if (!url) throw new FilingError(400, "Paste the page's address.");
  const position = Number.isFinite(Number(body?.position)) ? Math.max(0, Math.min(1000, Math.round(Number(body.position)))) : 100;
  const vals = [state, h.key, label, url, text(body?.note, 1000, "Note"), position, day(body?.checkedOn, "Checked on"), who.email];
  await asUser(who.userId, async (q) => {
    if (!(await team(q))) throw new FilingError(403, "Wildflower's support team keeps the filing links.");
    const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
    try {
      if (id) {
        const r = await q(`UPDATE filing_links SET state_code = $2, handoff = $3, label = $4, url = $5, note = $6, position = $7, checked_on = $8, updated_by = $9, updated_at = now()
                            WHERE id = $1 RETURNING id`, [id, ...vals]);
        if (!r.length) throw new FilingError(404, "That link is gone.");
      } else {
        await q(`INSERT INTO filing_links (state_code, handoff, label, url, note, position, checked_on, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, vals);
      }
    } catch (e: any) {
      if (e?.code === "23505") throw new FilingError(409, "That page is already listed for this state and filing.");
      throw e;
    }
  });
  return listLinks(who);
}

export async function deleteLink(who: Person, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new FilingError(404, "That link is gone.");
  await asUser(who.userId, async (q) => {
    if (!(await team(q))) throw new FilingError(403, "Wildflower's support team keeps the filing links.");
    await q("DELETE FROM filing_links WHERE id = $1", [id]);
  });
  return listLinks(who);
}

/* ---------- what other parts of the app wait on (Dec 14 2026) ---------- */
// Matt, Dec 14 2026: legal and money steps are hard stops, the rest get a notice. A startup school can't accept or
// enroll families before its child care license is approved (or marked not needed); fundraising, hiring and the money
// connections show which filing to finish first. A school that is already open, or that Field Guide doesn't have,
// is never held up here.

export type WaitArea = "enrollment" | "fundraising" | "hiring" | "finance";
const WAITS: Record<WaitArea, { handoff: string; text: string }> = {
  enrollment: { handoff: "license", text: "Your child care license isn't approved yet. Families can inquire, visit and apply, but accepting or enrolling them waits until it is (or until you mark it not needed in Filings)." },
  fundraising: { handoff: "exemption", text: "Your 501(c)(3) status isn't approved yet. Gifts made before then may not be tax-deductible for donors, so finish your tax exemption filing before you ask." },
  hiring: { handoff: "employer", text: "Your state employer accounts (withholding and unemployment) aren't set up yet. Finish them before anyone starts paid work." },
  finance: { handoff: "ein", text: "Your school doesn't have its EIN recorded yet. Banks and payroll ask for it, so get it before you connect accounts." },
};
const WAIT_SHORT: Record<WaitArea, string> = { enrollment: "child care license", fundraising: "501(c)(3) status", hiring: "state employer accounts", finance: "EIN" };

const startupSchool = (ctx: Context) => {
  const s = ctx.school?.school;
  if (!s) return false;
  return String(s.status ?? "").toLowerCase() !== "open" && !/^year/i.test(String(s.stage ?? ""));
};

/** What an area of the app waits on for this school, or null. */
export async function waitingOn(who: Person, schoolKey: string, area: string): Promise<{ wait: Blocker | null }> {
  const w = WAITS[area as WaitArea];
  if (!w) throw new FilingError(404, "No such area.");
  const [ctx, local] = await Promise.all([fgContext(who, schoolKey), load(who, schoolKey)]);
  if (!startupSchool(ctx)) return { wait: null };
  const h = HANDOFF_BY_KEY.get(w.handoff)!;
  if (done(current(h, local.rows, ctx))) return { wait: null };
  return { wait: { short: WAIT_SHORT[area as WaitArea], text: w.text, link: page(schoolKey, w.handoff) } };
}
