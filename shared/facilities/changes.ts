// Changes to a FacilitiesState, as a list of { path, value }.
//
// Claude and the web app change a school's toolkit the same way: by naming the fields to set.
// A path is dot-separated, with numbers for list positions: "school.tuition", "spaces.0.sqft",
// "prework1.team.2.name", "after.fields.Lease start date". The shape of blankState() is the schema:
// a field that holds a number (or is blank, null) takes a number or null, a text field takes text,
// and lists keep the length the toolkit gives them, except the few lists a team can add rows to.
// The server applies the same function, so the browser and the database never disagree about shape.

import { blankSpace, blankState, MAX_SPACES, type FacilitiesState } from "./model";
import { applyPriorityChange, normalizePriorities, removePriority } from "./priorities";
import { belongsToProperty, normalizeProperties, propertyIndex, retireProperty, switchProperty } from "./property";
import { dropMarksOfEditedFields } from "./aiMarks";

export interface Change { path: string; value: unknown }

export class ChangeError extends Error {}

const MAX_TEXT = 5000;
// Lists a team may add rows to (everything else keeps the toolkit's rows). Value: the most rows allowed.
const GROWABLE: Record<string, number> = {
  "prework1.roles": 30,
  "prework1.team": 40,
  "prework1.charterMilestones": 20,
  "prework2.requirements": 40,
  "loi.history": 420, // 30 rounds of the 14 tracker terms
};
// A blank row for each growable list (the toolkit's own rows carry sample text and numbers).
const ROW: Record<string, Record<string, string | null>> = {
  "prework1.roles": { role: "", who: "", bigPicture: "", year0: "", onceOpen: "", adviceFrom: "" },
  "prework1.team": { role: "", name: "", contact: "", status: "", notes: "" },
  "prework1.charterMilestones": { weeks: null, status: "", who: "", notes: "" },
  "prework2.requirements": { name: "", kind: "", sqft: null, notes: "" },
  "loi.history": { round: null, term: "", asked: "", response: "", agreed: "", at: "" },
};
// Maps whose keys the team chooses (text values only).
// ai.filled and ai.confirmed are keyed by field path (see aiMarks.ts).
const FREE_MAPS = new Set(["loi.overrides", "after.fields", "ai.filled", "ai.confirmed"]);
const TEMPLATE = blankState();

function templateAt(parts: string[]): unknown {
  // Walk blankState(), treating every list position as its first row (or a blank space for spaces).
  let t: any = TEMPLATE;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (Array.isArray(t)) {
      if (!/^\d+$/.test(p)) return undefined;
      const prefix = parts.slice(0, i).join(".");
      t = prefix === "spaces" ? blankSpace() : ROW[prefix] ?? t[0];
    } else if (t && typeof t === "object") {
      const prefix = parts.slice(0, i).join(".");
      if (FREE_MAPS.has(prefix)) return "";
      if (!Object.prototype.hasOwnProperty.call(t, p)) return undefined;
      t = t[p];
    } else return undefined;
  }
  return t;
}

function checkValue(path: string, template: unknown, value: unknown): unknown {
  if (template === null) {
    // A number field that can be blank.
    if (value === null || value === "") return null;
    const n = typeof value === "string" ? Number(value.replace(/[$,%\s]/g, "")) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) throw new ChangeError(`${path} takes a number or null`);
    return n;
  }
  if (typeof template === "number") {
    const n = typeof value === "string" ? Number(value.replace(/[$,%\s]/g, "")) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) throw new ChangeError(`${path} takes a number`);
    if (path === "afford.selected" && !(Number.isInteger(n) && n >= 1 && n <= MAX_SPACES)) throw new ChangeError(`afford.selected is a space number from 1 to ${MAX_SPACES}`);
    return n;
  }
  if (typeof template === "string") {
    if (value === null) return "";
    if (typeof value === "number") value = String(value);
    if (typeof value !== "string") throw new ChangeError(`${path} takes text`);
    if (value.length > MAX_TEXT) throw new ChangeError(`${path} is longer than ${MAX_TEXT} characters`);
    return value;
  }
  if (template && typeof template === "object" && !Array.isArray(template)) {
    // A whole row, for adding to a growable list: check each field against the row template.
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new ChangeError(`${path} takes an object`);
    const out: Record<string, unknown> = {};
    for (const [k, tv] of Object.entries(template)) {
      if (Array.isArray(tv) || (tv && typeof tv === "object")) throw new ChangeError(`${path} cannot be set as a whole; set its fields one at a time`);
      out[k] = k in (value as any) ? checkValue(`${path}.${k}`, tv, (value as any)[k]) : tv;
    }
    const extra = Object.keys(value as object).filter((k) => !(k in template));
    if (extra.length) throw new ChangeError(`${path} has no field ${extra.join(", ")}`);
    return out;
  }
  throw new ChangeError(`${path} cannot be set as a whole; set its fields one at a time`);
}

/** Apply changes to a copy of state. Throws ChangeError with a message a person can act on. */
export function applyChanges(state: FacilitiesState, changes: Change[]): FacilitiesState {
  if (!Array.isArray(changes) || changes.length === 0) throw new ChangeError("no changes given");
  if (changes.length > 500) throw new ChangeError("at most 500 changes at a time");
  const next: any = structuredClone(state);
  // Temporarily project the requested deal for a scoped edit. Its property
  // identity travels with the edit across saves and conflict retries.
  let selected = next.afford.selected - 1;
  let edits: Change[] = [];
  const finish = () => { dropMarksOfEditedFields(next, edits); edits = []; };
  for (let c of changes) {
    if (!c || typeof c.path !== "string" || !c.path) throw new ChangeError("each change needs a path");
    const parts = c.path.split(".");
    if (parts.some((p) => p === "" || p === "__proto__" || p === "constructor" || p === "prototype")) throw new ChangeError(`${c.path} is not a field`);
    if (parts[0] === "version") throw new ChangeError("version cannot be changed");
    if (applyPriorityChange(next, c)) continue;
    let requested = selected;
    if (parts[0] === "property") {
      requested = propertyIndex(next, parts[1]);
      parts.splice(0, 2);
      c = { ...c, path: parts.join(".") };
      if (requested < 0 || !belongsToProperty(c.path, requested)) throw new ChangeError("That space or field changed. Check the property and try again.");
    }
    if (requested !== next.afford.selected - 1) { finish(); switchProperty(next, requested); }
    const template = templateAt(parts);
    if (template === undefined) throw new ChangeError(`${c.path} is not a field in the toolkit`);
    const value = checkValue(c.path, template, c.value);
    if (c.path === "afford.selected") {
      finish();
      selected = Number(value) - 1;
      switchProperty(next, selected);
      continue;
    }
    if (parts[0] === "spaces" && parts.length === 3 && parts[2] === "address" && !String(value).trim() && next.spaces[+parts[1]]?.address) {
      finish();
      retireProperty(next, +parts[1]);
      continue;
    }
    edits.push(c);
    // Walk the live state to the parent, checking list bounds.
    let obj: any = next;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      const child = Array.isArray(obj) ? obj[Number(p)] : obj[p];
      if (child === undefined) {
        const list = parts.slice(0, i).join(".");
        throw new ChangeError(Array.isArray(obj) ? `${list} has ${obj.length} rows; row ${p} does not exist` : `${c.path} is not a field`);
      }
      obj = child;
    }
    const last = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join(".");
    if (Array.isArray(obj)) {
      const idx = Number(last);
      if (idx < obj.length) obj[idx] = value;
      else if (idx === obj.length && GROWABLE[parentPath] && obj.length < GROWABLE[parentPath]) obj.push(value);
      else throw new ChangeError(GROWABLE[parentPath] ? `${parentPath} has ${obj.length} rows; add the next one at position ${obj.length} (most ${GROWABLE[parentPath]})` : `${parentPath} has ${obj.length} rows; row ${idx} does not exist`);
    } else if (FREE_MAPS.has(parentPath)) {
      if (last.length > 200) throw new ChangeError("that label is too long");
      if (value === "") delete obj[last]; else obj[last] = value;
      if (Object.keys(obj).length > 200) throw new ChangeError(`${parentPath} holds at most 200 entries`);
    } else obj[last] = value;
  }
  finish();
  switchProperty(next, selected);
  return next as FacilitiesState;
}

/** Remove a row the team added to a growable list. */
export function removeRow(state: FacilitiesState, listPath: string, index: number): FacilitiesState {
  if (listPath.startsWith("property.")) {
    const [,id,...path] = listPath.split(".");
    const slot = propertyIndex(state, id);
    if (slot < 0 || path.join(".") !== "loi.history") throw new ChangeError("Check the space and history row.");
    const copy = structuredClone(state);
    switchProperty(copy, slot);
    const next = removeRow(copy, "loi.history", index);
    switchProperty(next, state.afford.selected - 1);
    return next;
  }
  if (!GROWABLE[listPath]) throw new ChangeError(`rows can only be removed from ${Object.keys(GROWABLE).join(", ")}`);
  const next: any = structuredClone(state);
  const list = listPath.split(".").reduce((o: any, p) => o?.[p], next);
  if (!Array.isArray(list) || !Number.isInteger(index) || index < 0 || index >= list.length) throw new ChangeError(`${listPath} has no row ${index}`);
  if (listPath === "prework2.requirements") removePriority(next, index);
  else list.splice(index, 1);
  return next;
}

/**
 * Bring a stored state up to the current shape: fields added to the toolkit later get their defaults,
 * so an old project never breaks a new release. Unknown fields are dropped.
 */
export function normalizeState(raw: unknown): FacilitiesState {
  const fill = (t: any, v: any, path: string): any => {
    if (Array.isArray(t)) {
      const arr = Array.isArray(v) ? v : t;
      if (GROWABLE[path]) return arr.slice(0, GROWABLE[path]).map((row: any, i: number) => fill(ROW[path], Array.isArray(v) ? row : t[i], `${path}.#`));
      // Pad old seven-space projects from blankSpace. Never silently discard
      // evidence or deals saved by a newer version with a larger limit.
      if (path === "spaces" && arr.length > MAX_SPACES) throw new ChangeError("Open this search in a newer version to keep all its spaces.");
      const rowT = path === "spaces" ? blankSpace() : t[0];
      return Array.from({ length: t.length }, (_, i) => fill(path !== "spaces" ? t[i] : rowT, arr[i], `${path}.#`));
    }
    if (t && typeof t === "object") {
      if (FREE_MAPS.has(path)) return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string")) : {};
      const o: any = {};
      for (const k of Object.keys(t)) o[k] = fill(t[k], v?.[k], path ? `${path}.${k}` : k);
      return o;
    }
    if (t === null) return typeof v === "number" && Number.isFinite(v) ? v : null;
    if (typeof t === "number") return typeof v === "number" && Number.isFinite(v) ? v : t;
    if (typeof t === "string") return typeof v === "string" ? v : t;
    return t;
  };
  const out = fill(TEMPLATE, raw ?? {}, "");
  out.version = 1;
  if (!Number.isInteger(out.afford.selected) || out.afford.selected < 1 || out.afford.selected > MAX_SPACES) out.afford.selected = 1;
  normalizeProperties(raw, out, fill);
  out.priorities = normalizePriorities(raw, out);
  return out as FacilitiesState;
}
