// Album prefill: a new copy of the Visioning or Planning Album starts with what the school has already worked out.
// The facts come from the School profile (kept in Field Guide as school facts, with their status) and Field Guide's
// school record (teacher leaders, governance, state). MyWildflower writes them into the school's own copy with the
// Google Docs API right after copying it: into the empty answer cell beside a label ("Teacher Leader Name(s)"), and as
// a short answer under a question ("What is your anticipated open date?"). It never overwrites anything already written,
// and a copy is still made when the facts or Google Docs can't be reached (the page says so).
//
// The albums are long writing, so they stay Google Docs (Matt, Dec 12 2026); only the facts move in.

import { fieldGuide, fieldGuideConfigured } from "../fieldguide";
import { profile } from "../plan/facts";
import { fieldGuideSchool } from "../plan/staff";
import * as g from "./google";

export type Prefill = "visioning-album" | "planning-album";
export const PREFILLS: Prefill[] = ["visioning-album", "planning-album"];
export interface Person { userId: string; email: string; name?: string | null }

/* ---------- what goes where ---------- */

/** Text for the empty cell beside a label cell (first match only). */
interface CellFill { label: RegExp; value: string }
/** Paragraphs to add right after a question or heading (first match only). */
interface AfterFill { after: RegExp; lines: string[]; boldFirst?: boolean }
export interface FillSpec { tab?: RegExp; cells: CellFill[]; after: AfterFill[] }

export interface SchoolFacts {
  schoolName: string | null;
  teacherLeaders: string[];
  governance: string | null;
  state: string | null;
  asOf: string;
  link: string | null;
  /** Profile answers as text, with their status ("decided", "still being worked out"), by profile question id. */
  facts: Record<string, { text: string; status: string | null }>;
}

const shown = (f: SchoolFacts, id: string) => {
  const x = f.facts[id];
  if (!x?.text) return null;
  return x.status ? `${x.text} (${x.status})` : x.text;
};

/** The fills for one album, from the school's facts. Facts the school doesn't have yet are left out. */
export function specFor(prefill: Prefill, f: SchoolFacts): FillSpec {
  const governance = f.facts.kind?.text || f.governance;
  const source = `Filled in by MyWildflower from your School profile on ${f.asOf}. Change these facts there${f.link ? ` (${f.link})` : ""}, so every plan and document stays in step.`;
  if (prefill === "visioning-album") {
    return {
      cells: [
        { label: /^teacher leader name\(s\)/i, value: f.teacherLeaders.join(", ") },
        { label: /^ages you plan to serve/i, value: shown(f, "program") ?? "" },
        { label: /^school governance model/i, value: governance ?? "" },
        { label: /^proposed location/i, value: f.state ? `${f.state} (city or town to come)` : "" },
      ].filter((c) => c.value),
      after: [{ after: /^school snapshot$/i, lines: [source] }],
    };
  }
  const lines = [
    ["School", f.schoolName],
    ["Teacher leaders", f.teacherLeaders.join(", ") || null],
    ["Independent or charter", governance],
    ["Program", shown(f, "program")],
    ["Students when full", shown(f, "capacity")],
    ["Opening (fall of)", shown(f, "firstYear")],
    ["Students by year", shown(f, "enrollmentByYear")],
    ["School day", shown(f, "dayHours")],
    ["Adult to student ratios", shown(f, "ratios")],
    ["Teacher leaders and assistants when full", [shown(f, "staffTeacherLeaders"), shown(f, "staffAssistants")].every(Boolean) ? `${shown(f, "staffTeacherLeaders")} teacher leaders, ${shown(f, "staffAssistants")} assistants` : null],
    ["Yearly tuition (full, moderate, reduced)", [f.facts.tuitionFull?.text, f.facts.tuitionModerate?.text, f.facts.tuitionReduced?.text].some(Boolean) ? [f.facts.tuitionFull?.text, f.facts.tuitionModerate?.text, f.facts.tuitionReduced?.text].map((t) => t || "?").join(", ") : null],
    ["Indoor space per student", shown(f, "sqftIndoor") ? `${shown(f, "sqftIndoor")} square feet` : null],
  ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
  return {
    tab: /^english$/i,
    cells: [],
    after: [
      ...(lines.length ? [{ after: /^school startup planning album$/i, lines: ["Your school's facts so far", ...lines, source], boldFirst: true }] : []),
      ...(shown(f, "firstYear") ? [{ after: /^what is your anticipated open date\?/i, lines: [`Fall ${shown(f, "firstYear")}`] }] : []),
      ...(f.facts.startupCosts?.text ? [{ after: /^what is the total amount of startup funding/i, lines: [`One-time costs before opening in your School profile: ${shown(f, "startupCosts")}`] }] : []),
      ...(f.link ? [{ after: /^when your preliminary budget is ready, please paste the link/i, lines: [f.link.replace(/\/profile$/, "/plan")] }] : []),
    ],
  };
}

/* ---------- finding places in the document ---------- */

interface Para { tabId: string | null; start: number; end: number; text: string }
interface Row { tabId: string | null; cells: Array<{ text: string; start: number }> }

function paraText(p: any): string {
  return (p.elements ?? []).map((e: any) => e.textRun?.content ?? "").join("").replace(/[\n\u000b]+/g, " ").trim();
}

function walk(content: any[], tabId: string | null, paras: Para[], rows: Row[]) {
  for (const el of content ?? []) {
    if (el.paragraph) paras.push({ tabId, start: el.startIndex, end: el.endIndex, text: paraText(el.paragraph) });
    else if (el.table) {
      for (const r of el.table.tableRows ?? []) {
        const cells = (r.tableCells ?? []).map((c: any) => {
          const inner: Para[] = [];
          walk(c.content, tabId, inner, rows);
          paras.push(...inner);
          return { text: inner.map((p) => p.text).join(" ").trim(), start: inner[0]?.start ?? c.startIndex + 1 };
        });
        rows.push({ tabId, cells });
      }
    }
  }
}

function tabsOf(doc: any): Array<{ id: string | null; title: string; content: any[] }> {
  if (!Array.isArray(doc.tabs) || !doc.tabs.length) return [{ id: null, title: "", content: doc.body?.content ?? [] }];
  const out: Array<{ id: string | null; title: string; content: any[] }> = [];
  const visit = (t: any) => {
    out.push({ id: t.tabProperties?.tabId ?? null, title: t.tabProperties?.title ?? "", content: t.documentTab?.body?.content ?? [] });
    for (const c of t.childTabs ?? []) visit(c);
  };
  doc.tabs.forEach(visit);
  return out;
}

const loc = (tabId: string | null, index: number) => (tabId ? { index, tabId } : { index });
const range = (tabId: string | null, startIndex: number, endIndex: number) => (tabId ? { startIndex, endIndex, tabId } : { startIndex, endIndex });

/**
 * The Docs API requests that fill a document by the spec: empty answer cells beside matching labels, and new plain
 * paragraphs after matching questions. Inserts go from the end of each tab backwards, so no index moves under another.
 */
export function fillRequests(doc: any, spec: FillSpec): { requests: unknown[]; filled: number } {
  let tabs = tabsOf(doc);
  if (spec.tab && tabs.some((t) => spec.tab!.test(t.title))) tabs = tabs.filter((t) => spec.tab!.test(t.title));
  const paras: Para[] = [];
  const rows: Row[] = [];
  for (const t of tabs) walk(t.content, t.id, paras, rows);

  type Insert = { tabId: string | null; index: number; text: string; plain: boolean; boldChars: number };
  const inserts: Insert[] = [];
  for (const c of spec.cells) {
    const row = rows.find((r) => r.cells.length >= 2 && c.label.test(r.cells[0].text));
    if (!row || row.cells[1].text) continue;
    inserts.push({ tabId: row.tabId, index: row.cells[1].start, text: c.value, plain: false, boldChars: 0 });
  }
  for (const a of spec.after) {
    const p = paras.find((x) => a.after.test(x.text));
    if (!p || !a.lines.length) continue;
    const text = `\n${a.lines.join("\n")}`;
    inserts.push({ tabId: p.tabId, index: p.end - 1, text, plain: true, boldChars: a.boldFirst ? a.lines[0].length : 0 });
  }
  inserts.sort((x, y) => (x.tabId ?? "").localeCompare(y.tabId ?? "") || y.index - x.index);

  const requests: unknown[] = [];
  for (const i of inserts) {
    requests.push({ insertText: { location: loc(i.tabId, i.index), text: i.text } });
    if (!i.plain) continue;
    // The new paragraphs start after the question's own end, as plain body text (not the question's heading or bold).
    const first = i.index + 1;
    const last = i.index + i.text.length;
    requests.push({ updateParagraphStyle: { range: range(i.tabId, first, last + 1), paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, fields: "namedStyleType" } });
    requests.push({ deleteParagraphBullets: { range: range(i.tabId, first, last + 1) } });
    requests.push({ updateTextStyle: { range: range(i.tabId, first, last), textStyle: {}, fields: "bold,italic,underline,fontSize,foregroundColor,weightedFontFamily,backgroundColor" } });
    if (i.boldChars) requests.push({ updateTextStyle: { range: range(i.tabId, first, first + i.boldChars), textStyle: { bold: true }, fields: "bold" } });
  }
  return { requests, filled: inserts.length };
}

/* ---------- the school's facts ---------- */

const MONEY = new Set(["tuitionFull", "tuitionModerate", "tuitionReduced", "startupCosts"]);
function asText(id: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "number" || typeof x === "string")) {
      const parts = v.map((x, i) => (x === "" || x === null ? null : `year ${i + 1}: ${x}`)).filter(Boolean);
      return parts.join(", ");
    }
    return "";
  }
  if (typeof v === "object") return "";
  if (MONEY.has(id) && Number.isFinite(Number(v))) return `$${Math.round(Number(v)).toLocaleString("en-US")}`;
  return String(v).trim();
}

const STATUS_WORDS: Record<string, string> = { working: "still being worked out", decided: "decided", ratified: "ratified by the board" };
const site = () => process.env.APP_BASE_URL?.replace(/\/+$/, "") || null;

/** What the school has worked out so far: School profile answers (Field Guide's when linked) and Field Guide's record. */
export async function schoolFacts(who: Person, schoolKey: string, schoolName: string | null): Promise<SchoolFacts> {
  const p = await profile({ userId: who.userId, email: who.email, name: who.name ?? null }, schoolKey);
  const facts: SchoolFacts["facts"] = {};
  for (const [id, v] of Object.entries(p.answers ?? {})) {
    const text = asText(id, v);
    if (!text) continue;
    const st = (p.fieldGuide?.facts as Record<string, { status: string | null }> | undefined)?.[id]?.status;
    facts[id] = { text, status: st ? STATUS_WORDS[st] ?? st : null };
  }
  let teacherLeaders: string[] = [];
  let governance: string | null = null;
  let state: string | null = null;
  let name = schoolName;
  if (fieldGuideConfigured()) {
    const fg = await fieldGuideSchool(who.userId, schoolKey).catch(() => null);
    if (fg) {
      try {
        const d = await fieldGuide<any>("GET", `/schools/${fg}`);
        teacherLeaders = (d.teacherLeaders ?? []).map((t: any) => t.name).filter(Boolean);
        governance = d.school?.governanceModel ?? null;
        state = d.school?.state ?? null;
        name = name || d.school?.name || null;
      } catch { /* the profile's answers are enough */ }
    }
  }
  const asOf = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  const base = site();
  return { schoolName: name, teacherLeaders, governance, state, asOf, facts, link: base ? `${base}/school/${encodeURIComponent(schoolKey)}/profile` : null };
}

/** Fill a new copy of an album from the school's facts. Never throws: a copy that can't be filled is still the school's. */
export async function prefillCopy(who: Person, schoolKey: string, schoolName: string | null, prefill: Prefill, fileId: string): Promise<{ filled: number; message: string | null }> {
  try {
    const f = await schoolFacts(who, schoolKey, schoolName);
    const spec = specFor(prefill, f);
    if (!spec.cells.length && !spec.after.length) return { filled: 0, message: null };
    const { requests, filled } = fillRequests(await g.getDocument(fileId), spec);
    if (requests.length) await g.updateDocument(fileId, requests);
    return { filled, message: null };
  } catch (e: any) {
    console.warn(`[school-docs] could not fill a new album from the school's facts: ${e?.message ?? e}`);
    return { filled: 0, message: "Your copy is ready, but MyWildflower couldn't fill in your school's facts this time." };
  }
}
