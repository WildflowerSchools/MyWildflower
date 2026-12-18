// A calculator selection is not a decision to lease a space. Keep the active
// deal in its v1 fields for existing readers. Store only inactive deals here.
// A generation prevents a delayed edit or document reaching a reused slot.
import { blankState, blankSpace, MAX_SPACES, type FacilitiesState, type Space } from "./model";
import type { Change } from "./changes";

type Deal = Pick<FacilitiesState, "afford" | "reno" | "loi" | "lease" | "after" | "ai">;
export interface PropertyState {
  generations: number[];
  deals: Record<string, Deal>;
  retired: Record<string, Space>;
}

const empty = (): PropertyState => ({ generations: Array(MAX_SPACES).fill(0), deals: {}, retired: {} });
const isDeal = (path: string) => /^(afford|reno|loi|lease|after)[./]/.test(path);
const fieldKey = (path: string) => path.replace(/^ai\.(filled|confirmed)\./, "");
const slotFor = (path: string) => /^spaces[./](\d+)[./]/.exec(fieldKey(path));
const scoped = (path: string) => isDeal(fieldKey(path)) && path !== "afford.selected";

export function propertyId(s: FacilitiesState, index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_SPACES) throw new RangeError("Choose a space in this project.");
  return `space-${index}-${s.properties?.generations[index] ?? 0}`;
}

export function propertyIndex(s: FacilitiesState, id: string): number {
  return s.spaces.findIndex((_, i) => propertyId(s, i) === id);
}

// Bind before enqueueing an edit. Two tabs can edit the same field on different
// properties without the autosave queue merging them into a single change.
export function scopeChanges(s: FacilitiesState, index: number, input: Change | Change[]): Change[] {
  return (Array.isArray(input) ? input : [input]).map(c => {
    const slot = slotFor(c.path);
    if (!slot && !scoped(c.path)) return c;
    const id = propertyId(s, slot ? Number(slot[1]) : index);
    return { path: `property.${id}.${c.path}`, value: c.value };
  });
}

export function belongsToProperty(path: string, index: number) {
  const slot = slotFor(path);
  return slot ? Number(slot[1]) === index : scoped(path);
}

function marks(ai: FacilitiesState["ai"], keep: (key: string) => boolean): Deal["ai"] {
  const filter = (m: Record<string,string>) => Object.fromEntries(Object.entries(m).filter(([k]) => keep(k)));
  return { filled: filter(ai.filled), confirmed: filter(ai.confirmed) };
}
function dealOf(s: FacilitiesState): Deal {
  const { afford, reno, loi, lease, after } = s;
  return { afford, reno, loi, lease, after, ai: marks(s.ai, isDeal) };
}
function useDeal(s: FacilitiesState, index: number, deal: Deal) {
  const ai = marks(s.ai, k => !isDeal(k));
  Object.assign(s, deal, {
    afford: { ...deal.afford, selected: index + 1 },
    ai: { filled: { ...ai.filled, ...deal.ai.filled }, confirmed: { ...ai.confirmed, ...deal.ai.confirmed } },
  });
}

// Operates only on a working copy. Legacy negotiations stay with their one
// saved calculator selection. An untouched second property starts blank.
export function switchProperty(s: FacilitiesState, index: number) {
  const previous = s.afford.selected - 1;
  if (index === previous) return;
  const p = s.properties ??= empty();
  p.deals[propertyId(s, previous)] = dealOf(s);
  const id = propertyId(s, index);
  useDeal(s, index, p.deals[id] ?? dealOf(blankState()));
  delete p.deals[id];
}

/** A read-only projection. Keeps transient Planning inputs and never writes the project. */
export function propertyView(s: FacilitiesState, index: number): FacilitiesState {
  if (s.afford.selected === index + 1) return s;
  const properties = s.properties && { ...s.properties, deals: { ...s.properties.deals } };
  const view = { ...s, properties };
  switchProperty(view, index);
  return view;
}

/** Clearing an existing address frees a slot. A spelling correction does not. */
export function retireProperty(s: FacilitiesState, index: number) {
  const p = s.properties ??= empty();
  const id = propertyId(s, index), active = s.afford.selected === index + 1;
  p.retired[id] = s.spaces[index];
  if (active) p.deals[id] = dealOf(s);
  s.spaces[index] = blankSpace();
  p.generations[index]++;
  s.ai = marks(s.ai, k => !k.startsWith(`spaces/${index}/`));
  if (active) useDeal(s, index, dealOf(blankState()));
}

// Normalize the parked rows with the exact same templates and path limits as
// their active equivalents (including negotiation history and free-text maps).
export function normalizeProperties(raw: unknown, out: FacilitiesState, fill: (t: any, v: any, path: string) => any) {
  const value = (raw as Partial<FacilitiesState> | null)?.properties;
  if (!value) return;
  const p = empty(), template = dealOf(blankState());
  p.generations = p.generations.map((_,i) => {
    const n = value.generations?.[i];
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  });
  const valid = (key: string, retired: boolean) => {
    const m = /^space-(\d+)-(\d+)$/.exec(key);
    return !!m && +m[2] <= p.generations[+m[1]] - Number(retired);
  };
  for (const [id, space] of Object.entries(value.retired ?? {})) {
    if (valid(id, true)) p.retired[id] = fill(blankSpace(), space, "spaces.#");
  }
  for (const [id, d] of Object.entries(value.deals ?? {})) {
    if (!valid(id, false) || id === `space-${out.afford.selected - 1}-${p.generations[out.afford.selected - 1]}`) continue;
    const deal: Deal = fill(template, d, "");
    deal.ai = marks(deal.ai, isDeal);
    p.deals[id] = deal;
  }
  out.properties = p;
}
