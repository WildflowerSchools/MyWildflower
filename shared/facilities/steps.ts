// The toolkit's tabs, in the order a school sees them. This list is the only place a tab's number comes from:
// the numbered tabs are counted in this order, so moving a tab here renumbers the menu and every mention of it
// in the toolkit's text. Never type a tab number into copy; write tab("afford") (or Tab, tabs) instead.
// Keys are stable: they are in links (?step=afford) and saved questions, so never rename one.

const DEFS = [
  { key: "start", name: "Start here", short: "Start", numbered: false, ref: "Start here" },
  { key: "prework1", name: "Prework 1: Team and roles", short: "Team and roles", numbered: false, ref: "Prework 1" },
  { key: "timeline", name: "Timeline", short: "Timeline", numbered: false, ref: "Timeline" },
  { key: "prework2", name: "Prework 2: What we need", short: "What we need", numbered: false, ref: "Prework 2" },
  { key: "school", name: "Our school", short: "Our school", numbered: true, ref: "Our school" },
  { key: "search", name: "Search and screen", short: "Search and screen", numbered: true, ref: "Search and screen" },
  { key: "visit", name: "Visit and check", short: "Visit and check", numbered: true, ref: "Visit and check" },
  { key: "reno", name: "Estimate renovation costs", short: "Renovation costs", numbered: true, ref: "Estimate renovation costs" },
  { key: "afford", name: "Can we afford this space?", short: "Afford it?", numbered: true, ref: "Can we afford this space?" },
  { key: "loi", name: "Making an offer (LOI)", short: "Making an offer", numbered: true, ref: "Making an offer" },
  { key: "lease", name: "Lease checklist", short: "Lease checklist", numbered: true, ref: "Lease checklist" },
  { key: "after", name: "After we sign", short: "After we sign", numbered: true, ref: "After we sign" },
] as const;

export type StepKey = typeof DEFS[number]["key"];
export interface Step { key: StepKey; name: string; short: string; ref: string; n: number | null; label: string }

let counted = 0;
/** Every tab in order. `n` is its number (null for Start here and the two Prework tabs); `label` is what the menu shows. */
export const STEPS: readonly Step[] = DEFS.map((d) => {
  const n = d.numbered ? ++counted : null;
  return { key: d.key, name: d.name, short: d.short, ref: d.ref, n, label: n === null ? d.name : `${n}. ${d.name}` };
});

const byKey = new Map<string, Step>(STEPS.map((s) => [s.key, s]));
const get = (key: StepKey): Step => {
  const s = byKey.get(key);
  if (!s) throw new Error(`Unknown toolkit tab: ${key}`);
  return s;
};

/** The tab's number, or null for an unnumbered tab. */
export const stepNumber = (key: StepKey): number | null => get(key).n;
/** What the menu shows: "5. Can we afford this space?" or "Prework 2: What we need". */
export const stepLabel = (key: StepKey): string => get(key).label;

/** A mention of a tab inside a sentence: "tab 5 (Can we afford this space?)", or "Prework 2". */
export function tab(key: StepKey): string {
  const s = get(key);
  return s.n === null ? s.ref : `tab ${s.n} (${s.ref})`;
}
/** The same at the start of a sentence: "Tab 5 (Can we afford this space?)". */
export const Tab = (key: StepKey): string => { const t = tab(key); return t[0].toUpperCase() + t.slice(1); };
/** Two or more tabs: "tabs 3 (Visit and check) and 4 (Estimate renovation costs)". Unnumbered tabs are named. */
export function tabs(...keys: StepKey[]): string {
  const join = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  if (keys.length > 1 && keys.every((k) => get(k).n !== null)) return `tabs ${join(keys.map((k) => `${get(k).n} (${get(k).ref})`))}`;
  return join(keys.map(tab));
}
/** The same at the start of a sentence: "Tabs 3 (Visit and check) and 4 (Estimate renovation costs)". */
export const Tabs = (...keys: StepKey[]): string => { const t = tabs(...keys); return t[0].toUpperCase() + t.slice(1); };
/** A run of tabs: "tabs 2 to 5 (Search and screen to Can we afford this space?)". */
export const tabRange = (from: StepKey, to: StepKey): string => `tabs ${get(from).n} to ${get(to).n} (${get(from).ref} to ${get(to).ref})`;
