// One set of editable rows for the area calculation, the visit and the offer. The
// extension adds identities and evidence without duplicating the school's wording.
import { CONTENT } from "./content";
import { ChangeError, type Change } from "./changes";
import type { FacilitiesState, Prework2 } from "./model";
import { propertyId } from "./property";
import { searchJurisdiction } from "./jurisdiction";
import { readPlanning } from "./planning";

type Requirement = Prework2["requirements"][number];
export const MUST = "Must have", WISH = "Nice to have";
export const answers = ["To check", "Yes", "Partly", "No"] as const;
export type Answer = typeof answers[number];
type Evidence = { id: string; revision: number; observations: Record<string, Answer> };
export type Priority = Requirement & Evidence;
export interface PriorityState {
  revision: number;
  items: Evidence[];
  history: Priority[];
}
const identity = (index: number, revision: number): Evidence => ({ id: `p${revision}-${index}`, revision, observations: {} });
// Two people can independently add different questions in the same position
// at the same revision. Reject a stale answer after the caller reloads a conflict.
function key(q: Priority) {
  let stamp = 0;
  for (const c of normalized(q.name)) stamp = (Math.imul(31, stamp) + c.codePointAt(0)!) >>> 0;
  return `${q.id}.${q.revision}-${stamp.toString(36)}`;
}
const validAnswer = (v: unknown): v is Answer => answers.some(a => a === v);
const text = (v: unknown) => typeof v === "string" ? v : "";
const checks = CONTENT.visit.checks;
const normalized = (name: string) => name.toLowerCase().trim().replace(/\s+/g, " ");

/** Only an exact walk-through label or the toolkit's existing short name is the same question.
 * Similar wording, especially around safety and accessibility, needs its own observation. */
export function walkIndex(name: string) {
  const label = normalized(name);
  return checks.findIndex(c => normalized(c.label) === (label === "natural light" ? "good natural light" : label));
}
const uniqueName = (name: string) => {
  const j = walkIndex(name);
  return j < 0 ? normalized(name) : normalized(checks[j].label);
};

/** Version-one projects have an array of rooms and a single overall judgment per site.
 * Give their rooms stable initial IDs. Never infer individual answers from the overall judgment. */
export function normalizePriorities(raw: unknown, s: FacilitiesState): PriorityState {
  const data = (raw as { priorities?: PriorityState } | undefined)?.priorities;
  const number = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const revision = number(data?.revision) ? data!.revision : 0;
  function evidence(row: Evidence | undefined): Evidence | undefined {
    if (!row || !/^p\d+-\d+$/.test(text(row.id)) || !number(row.revision) || row.revision > revision) return;
    const observations = Object.fromEntries(Object.entries(row.observations ?? {}).filter(
      ([site, value]) => /^space-\d+-\d+$/.test(site) && validAnswer(value),
    ));
    return { id: row.id, revision: row.revision, observations };
  }
  const used = new Set<string>();
  const items = s.prework2.requirements.map((_, i) => {
    const row = evidence(data?.items?.[i]);
    if (!row || used.has(row.id)) return identity(i, 0);
    used.add(row.id);
    return row;
  });
  const history: Priority[] = [];
  for (const old of Array.isArray(data?.history) ? data.history : []) {
    const row = evidence(old);
    if (row) history.push({ ...row, name: text(old.name), kind: text(old.kind), notes: text(old.notes), sqft: Number.isFinite(old.sqft) ? old.sqft : null });
  }
  return { revision, items, history };
}
const stateOf = (s: FacilitiesState) => s.priorities ?? normalizePriorities(s, s);
export function priorityRows(s: FacilitiesState): Priority[] {
  const { items } = stateOf(s);
  return s.prework2.requirements.map((row, i) => ({ ...row, ...(items[i] ?? identity(i, 0)) }));
}
const active = (s: FacilitiesState) => priorityRows(s).filter(q => q.name.trim());
const musts = (s: FacilitiesState) => active(s).filter(q => q.kind === MUST);
export function prioritySummary(s: FacilitiesState) {
  const m = musts(s).length, w = active(s).filter(q => q.kind === WISH).length;
  return m || w ? `${m} must-have${m === 1 ? "" : "s"} · ${w} on the wish list` : "What matters for your school?";
}
export function walkResult(value: string): Answer {
  return value === "Good" ? "Yes" : value === "Problem" ? "No" : value === "Partly" ? "Partly" : "To check";
}
export function priorityResult(s: FacilitiesState, i: number, q: Priority): Answer {
  const j = walkIndex(q.name);
  if (j >= 0) return walkResult(s.spaces[i].checks[j]);
  return q.observations[propertyId(s, i)] ?? "To check";
}
export function priorityFit(s: FacilitiesState, i: number) {
  const results = musts(s).map(q => priorityResult(s, i, q));
  if (!results.length) return "No must-haves set";
  for (const value of ["No", "Partly", "To check"]) {
    const n = results.filter(a => a === value).length;
    if (n) return `${n} ${value === "No" ? "unmet " : ""}must-have${n === 1 ? "" : "s"}${value === "Partly" ? " partly met" : value === "To check" ? " to check" : ""}`;
  }
  return "All must-haves met";
}
export function priorityConcerns(s: FacilitiesState, i: number): string[] {
  return musts(s).flatMap(q => {
    const v = priorityResult(s, i, q);
    return v === "No" || v === "Partly" ? [`${q.name} · ${v}`] : [];
  });
}
export function priorityReview(s: FacilitiesState, i: number) {
  return [MUST, WISH].flatMap(kind => {
    const list = active(s).filter(q => q.kind === kind).map(q => `${q.name} (${priorityResult(s, i, q)})`);
    return list.length ? [`${kind === MUST ? "Must-haves" : "Wish list"} · ${list.join(" · ")}`] : [];
  }).join("\n");
}
/** Keep the legacy assessment until the first edit. An old “Yes” cannot satisfy a new question. */
export function mustHaveResult(s: FacilitiesState, i: number): string {
  const prior = s.spaces[i].mustHaves;
  const results = musts(s).map(q => priorityResult(s, i, q));
  if (!s.priorities?.revision && prior) return prior;
  if (results.includes("No")) return "No";
  if (results.includes("Partly")) return "Partly";
  return results.includes("To check") ? "" : "Yes";
}

export interface PriorityText { must: string; wish: string }
export function priorityText(s: FacilitiesState): PriorityText {
  const list = (kind: string) => active(s).filter(q => q.kind === kind).map(q => q.name).join("\n");
  return { must: list(MUST), wish: list(WISH) };
}
export function revisePriorities(s: FacilitiesState, value: PriorityText): Change {
  // Each edit gets its own versioned path so autosave cannot collapse an edit
  // and a later deletion, or replay a list over someone else's newer list.
  return { path: `priorities.list.${stateOf(s).revision}`, value };
}
export const detailPath = (q: Priority, field: "sqft" | "notes") => `priorities.item.${key(q)}.${field}`;
export const answerPath = (s: FacilitiesState, i: number, q: Priority) => `priorities.answer.${propertyId(s, i)}.${key(q)}`;
export const walkPath = (s: FacilitiesState, i: number, j: number) => `priorities.walk.${propertyId(s, i)}.${j}`;

function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ChangeError(message);
}
function editableText(v: unknown) {
  assert(typeof v === "string" && v.length <= 5000 && !v.includes("\0"), "Enter up to 5,000 characters per item.");
  return v;
}
function area(v: unknown) {
  if (v === "" || v === null) return null;
  const n = typeof v === "string" && v.trim() ? Number(v.replaceAll(",", "")) : v;
  assert(typeof n === "number" && Number.isFinite(n) && n >= 0, "Enter an area of zero or more square feet.");
  return n;
}
const maxRows = 40;
function replacement(s: FacilitiesState, value: unknown): Priority[] {
  const lists = value as PriorityText;
  assert(lists && typeof lists.must === "string" && typeof lists.wish === "string" &&
    Object.keys(lists).length === 2, "Provide the two lists of school priorities.");
  const existing = priorityRows(s);
  const next: Priority[] = [];
  const taken = new Set<string>();
  for (const kind of [MUST, WISH]) {
    const lines = (kind === MUST ? lists.must : lists.wish).split(/\r\n?|\n/);
    for (const line of lines) {
      const name = editableText(line.trim());
      if (!name) continue;
      const k = uniqueName(name);
      if (next.some(q => q.kind === kind && q.name === name)) continue;
      assert(!taken.has(k), `List “${name}” once, either as a must-have or on your wish list.`);
      taken.add(k);
      assert(next.length < maxRows, `Use up to ${maxRows} priorities in total.`);
      const match = existing.find(q => normalized(q.name) === normalized(name));
      next.push(match ? { ...match, name, kind } : { ...identity(next.length, stateOf(s).revision + 1), name, kind, sqft: null, notes: "" });
    }
  }
  return next;
}
/** Keep a teacher's unsaved text when validation fails. */
export function priorityError(s: FacilitiesState, value: PriorityText) {
  try { replacement(s, value); return ""; }
  catch (e) {
    if (e instanceof ChangeError) return e.message;
    throw e;
  }
}
function replaceRows(s: FacilitiesState, next: Priority[]) {
  const prior = stateOf(s);
  const old = priorityRows(s);
  const history = [...prior.history];
  // Keep marks attached to the same item through reordering. Removed values
  // must not leave an AI tag or prior confirmation on their replacement.
  for (const marks of [s.ai.filled, s.ai.confirmed]) {
    const prefix = "prework2/requirements/";
    const entries = Object.entries(marks).filter(([path]) => path.startsWith(prefix));
    for (const [path] of entries) delete marks[path];
    for (const [path, source] of entries) {
      const [, , position, field] = path.split("/");
      const prev = old[Number(position)];
      const index = prev ? next.findIndex(q => key(q) === key(prev)) : -1;
      if (index >= 0 && next[index][field as keyof Requirement] === prev[field as keyof Requirement]) marks[prefix + index + "/" + field] = source;
    }
  }
  for (const q of old) {
    if (next.some(row => key(row) === key(q))) continue;
    const observations = { ...q.observations };
    for (const [i, space] of s.spaces.entries()) {
      const result = priorityResult(s, i, q);
      if (space.address && result !== "To check") observations[propertyId(s, i)] = result;
    }
    const j = walkIndex(q.name);
    if (j >= 0) {
      for (const [site, space] of Object.entries(s.properties?.retired ?? {})) {
        const result = walkResult(space.checks[j]);
        if (result !== "To check") observations[site] = result;
      }
    }
    history.push({ ...q, observations });
  }
  assert(JSON.stringify(history).length < 250000, "The priority history is full. Contact support to preserve earlier answers before editing.");
  s.prework2.requirements = next.map(({ name, kind, sqft, notes }) => ({ name, kind, sqft, notes }));
  s.priorities = { revision: prior.revision + 1, items: next.map(({ id, revision, observations }) => ({ id, revision, observations })), history };
}
export function removePriority(s: FacilitiesState, index: number) {
  replaceRows(s, priorityRows(s).filter((_, i) => i !== index));
}

// Old web bookmarks and the connector can still edit a single requirement by
// its original path. Route those edits through the same archiving rules.
function editLegacy(s: FacilitiesState, path: string[], value: unknown) {
  const [, , index, field] = path;
  const i = Number(index);
  const rows = priorityRows(s);
  assert(/^\d+$/.test(index) && i < maxRows && (i < rows.length || (i === rows.length && !field)), "Choose an existing requirement or add the next row.");
  const changes = field ? { [field]: value } : value;
  assert(path.length <= 4 && changes && typeof changes === "object" && !Array.isArray(changes), "Supply the requirement fields.");
  const old = rows[i];
  const row: Priority = old ? { ...old } : { name: "", kind: MUST, notes: "", sqft: null, ...identity(i, stateOf(s).revision + 1) };
  for (const [k, v] of Object.entries(changes)) {
    if (k === "sqft") row.sqft = area(v);
    else if (k === "notes") row.notes = editableText(v ?? "");
    else if (k === "name") row.name = editableText(v ?? "");
    else if (k === "kind" && (v === MUST || v === WISH)) row.kind = v;
    else throw new ChangeError("Choose a requirement name, tier, area or notes.");
  }
  if (old && normalized(old.name) !== normalized(row.name)) {
    row.revision = stateOf(s).revision + 1;
    row.observations = {};
  }
  rows[i] = row;
  replaceRows(s, rows);
}

/** The caller passes its private working copy. No direct writes to IDs, history or evidence maps. */
export function applyPriorityChange(s: FacilitiesState, change: Change): boolean {
  const { path, value } = change;
  const parts = path.split(".");
  if (parts[0] === "prework2" && parts[1] === "requirements") {
    editLegacy(s, parts, value);
    return true;
  }
  if (parts[0] !== "priorities") return false;
  const [, op, ref, index, rev] = parts;
  const stale = "This priority or space has changed. Review the latest details and try again.";
  const data = s.priorities ??= normalizePriorities(s, s);
  if (op === "list") {
    assert(parts.length === 3 && ref === String(data.revision), stale);
    replaceRows(s, replacement(s, value));
    return true;
  }
  if (op === "item") {
    const i = priorityRows(s).findIndex(q => key(q) === ref + "." + index);
    assert(parts.length === 5 && i >= 0 && (rev === "sqft" || rev === "notes"), stale);
    const row = s.prework2.requirements[i];
    if (rev === "sqft") row.sqft = area(value);
    else row.notes = editableText(value);
    const oldPath = `prework2/requirements/${i}/${rev}`;
    delete s.ai.filled[oldPath];
    delete s.ai.confirmed[oldPath];
    return true;
  }
  assert((op === "answer" || op === "walk") && validAnswer(value), "Choose Yes, Partly, No or To check.");
  const i = s.spaces.findIndex((space, i) => space.address.trim() && propertyId(s, i) === ref);
  assert(i >= 0, stale);
  let j = Number(index);
  if (op === "answer") {
    const pos = priorityRows(s).findIndex(q => key(q) === index + "." + rev);
    assert(parts.length === 5 && pos >= 0, stale);
    j = walkIndex(s.prework2.requirements[pos].name);
    if (j < 0) data.items[pos].observations[ref] = value;
  } else assert(parts.length === 4 && Number.isInteger(j) && j >= 0 && j < checks.length, stale);
  if (j >= 0) {
    s.spaces[i].checks[j] = value === "Yes" ? "Good" : value === "No" ? "Problem" : value === "Partly" ? "Partly" : "Don't know";
    const oldPath = `spaces/${i}/checks/${j}`;
    delete s.ai.filled[oldPath];
    delete s.ai.confirmed[oldPath];
  }
  // A first item-level assessment supersedes legacy aggregate judgments.
  if (op === "answer" && data.revision === 0) data.revision = 1;
  return true;
}

export interface BriefOptions { must: boolean; wish: boolean; rent: boolean }
export function brokerSuggestion(s: FacilitiesState, opts: BriefOptions, targetRent?: number | null, description?: string) {
  // This allowlist intentionally excludes private notes, staffing, deal trials and financials.
  const { schoolName, openingDate } = s.prework1;
  const cityState = searchJurisdiction(s);
  const rooms = readPlanning(s)?.rooms ?? [];
  const section = (kind: string, title: string) => {
    const list = active(s).filter(q => q.kind === kind).map(q => "• " + q.name.trim());
    return list.length ? [title, ...list].join("\n") : "";
  };
  return [
    schoolName ? "Space for " + schoolName : "Space for a Montessori school",
    description || `We’re looking for a home for our Montessori school${cityState ? " in " + cityState : ""}${openingDate ? ", with a planned opening on " + openingDate : ""}.`,
    rooms.map(r => `• ${r.name} — ${r.places} planned places`).join("\n"),
    opts.must ? section(MUST, "Our must-haves") : "",
    opts.wish ? section(WISH, "On our wish list") : "",
    opts.rent && targetRent != null && Number.isFinite(targetRent) && targetRent >= 0 ? `Our starting base rent target is about $${Math.round(targetRent).toLocaleString("en-US")} per month, before other charges.` : "",
    "Could you send the floor plan, written confirmation that school use is permitted and a breakdown of rent, fees and utilities? When could we start work, and what would the landlord cover?",
  ].filter(Boolean).join("\n\n");
}
