// Preserve the original keys and order for saved questions and ?step= links.
// Each key now opens a named section in Getting started or the property workspace.
const DEFS = [
  { key: "start", name: "Getting started" },
  { key: "prework1", name: "Work back from opening" },
  { key: "prework2", name: "Before you visit" },
  { key: "school", name: "What kind of space will work?", ref: "Getting started" },
  { key: "search", name: "Our search" },
  { key: "visit", name: "Visit checklist" },
  { key: "reno", name: "Renovations" },
  { key: "afford", name: "Costs and terms" },
  { key: "loi", name: "Offer letter and negotiation", short: "Offer letter" },
  { key: "lease", name: "Lease review" },
  { key: "after", name: "After signing" },
] as const;

export type StepKey = typeof DEFS[number]["key"];
export interface Step { key: StepKey; name: string; short: string; ref: string; n: number | null; label: string }

export const STEPS: readonly Step[] = DEFS.map(d => ({
  key: d.key, name: d.name, short: "short" in d ? d.short : d.name,
  ref: "ref" in d ? d.ref : d.name, n: null, label: d.name,
}));

const byKey = new Map<string, Step>(STEPS.map(s => [s.key, s]));
function get(key: StepKey): Step {
  const section = byKey.get(key);
  if (!section) throw new Error(`Unknown Facilities section: ${key}`);
  return section;
}

// Existing consumers can continue to request a number, as for any unnumbered section.
export const stepNumber = (key: StepKey): number | null => get(key).n;
export const stepLabel = (key: StepKey): string => get(key).label;
export const tab = (key: StepKey): string => get(key).ref;
export const Tab = tab;
export function tabs(...keys: StepKey[]): string {
  const names = keys.map(tab);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
export const Tabs = tabs;
export const tabRange = (from: StepKey, to: StepKey): string => `${tab(from)} to ${tab(to)}`;
