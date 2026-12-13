// The Library's state cards, built from Field Guide's State policy research (Matt, Dec 12 2026: "make sure that data
// from these cards is all stored in the state policy data in a way that we can regenerate the cards").
//
// A card joins two Field Guide entries for one state in one collection:
//   - the researched rules (re-researched on a schedule and reviewed by staff), and
//   - "Wildflower know-how" (Kind = "Wildflower know-how"): what teacher leaders learned, the paperwork checklist and
//     Wildflower's templates. It is kept apart so new research never overwrites it.
// Nothing about a card is stored here except the last copy read from Field Guide (state_facts_cache).

import { asSystem } from "../db";
import { fieldGuide, fieldGuideConfigured } from "../fieldguide";

export const TOPICS: Record<string, { collection: string; title: string }> = {
  licensing: { collection: "child_care_licensing", title: "Child care licensing" },
};

export const STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  PR: "Puerto Rico", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const FRESH_MS = 6 * 60 * 60 * 1000;

type Entry = { id: string; title: string; subtitle?: string | null; data: Record<string, unknown>; version?: number; updatedAt?: string; researchStatus?: string | null; confidence?: string | null };

/** One state's entries in a collection: from the copy kept here when it is fresh, else from Field Guide. */
export async function loadEntries(collection: string, state: string, opts: { refresh?: boolean } = {}): Promise<{ entries: Entry[]; fetchedAt: string | null; stale: boolean }> {
  const cached = (await asSystem((q) => q<{ entries: Entry[]; fetched_at: Date }>(
    "SELECT entries, fetched_at FROM state_facts_cache WHERE collection = $1 AND state_code = $2", [collection, state])))[0];
  const age = cached ? Date.now() - new Date(cached.fetched_at).getTime() : Infinity;
  if (cached && age < FRESH_MS && !opts.refresh) return { entries: cached.entries, fetchedAt: new Date(cached.fetched_at).toISOString(), stale: false };
  if (!fieldGuideConfigured()) {
    if (cached) return { entries: cached.entries, fetchedAt: new Date(cached.fetched_at).toISOString(), stale: true };
    throw Object.assign(new Error("MyWildflower isn't connected to Field Guide yet."), { status: 503 });
  }
  try {
    const got = await fieldGuide<{ entries: Entry[] }>("GET", `/state-policy/${collection}/${state}`);
    const entries = got.entries ?? [];
    const row = (await asSystem((q) => q<{ fetched_at: Date }>(
      `INSERT INTO state_facts_cache(collection, state_code, entries, fetched_at) VALUES ($1, $2, $3::jsonb, now())
       ON CONFLICT (collection, state_code) DO UPDATE SET entries = EXCLUDED.entries, fetched_at = now() RETURNING fetched_at`,
      [collection, state, JSON.stringify(entries)])))[0];
    return { entries, fetchedAt: new Date(row.fetched_at).toISOString(), stale: false };
  } catch (e) {
    if (cached) return { entries: cached.entries, fetchedAt: new Date(cached.fetched_at).toISOString(), stale: true };
    throw e;
  }
}

export type ChecklistLink = { kind: string; title: string; url: string };
export type ChecklistTask = { task: string; submit: string | null; time: string | null; when: string | null; notes: string; changed: string | null; links: ChecklistLink[] };
export type ChecklistPhase = { phase: string; tasks: ChecklistTask[] };

/**
 * The paperwork checklist is plain text in Field Guide, so staff can edit it there:
 *   ## Phase
 *   ### Task
 *   Submit: Yes · Time: 1 hour · When: With the application
 *   Notes, one or more lines.
 *   Changed: what is different from the old guide
 *   - template: Title | https://...
 */
export function parseChecklist(text: string): ChecklistPhase[] {
  const phases: ChecklistPhase[] = [];
  let task: ChecklistTask | null = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("## ")) { phases.push({ phase: line.slice(3).trim(), tasks: [] }); task = null; continue; }
    if (line.startsWith("### ")) {
      if (!phases.length) phases.push({ phase: "Steps", tasks: [] });
      task = { task: line.slice(4).trim(), submit: null, time: null, when: null, notes: "", changed: null, links: [] };
      phases[phases.length - 1].tasks.push(task);
      continue;
    }
    if (!task) continue;
    const link = line.match(/^-\s*([a-z ]+):\s*(.+?)\s*\|\s*(https?:\/\/\S+)\s*$/i);
    if (link) { task.links.push({ kind: link[1].trim().toLowerCase(), title: link[2], url: link[3] }); continue; }
    if (/^Submit:/i.test(line)) {
      for (const part of line.split("·")) {
        const m = part.trim().match(/^(Submit|Time|When):\s*(.*)$/i);
        if (m) (task as any)[m[1].toLowerCase()] = m[2].trim() || null;
      }
      continue;
    }
    if (/^Changed:/i.test(line)) { task.changed = line.replace(/^Changed:\s*/i, ""); continue; }
    task.notes = task.notes ? `${task.notes}\n${line}` : line;
  }
  return phases.filter((p) => p.tasks.length);
}

/** "Title - https://..." lines, or bare URLs, as links. */
export function parseLinks(text: unknown): { title: string; url: string }[] {
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    const m = l.match(/^(.*?)\s*[-–:]\s*(https?:\/\/\S+)$/) ?? l.match(/^()(https?:\/\/\S+)$/);
    return m ? [{ title: m[1] || m[2], url: m[2] }] : [];
  });
}

const bullets = (text: unknown) => String(text ?? "").split(/\r?\n/).map((l) => l.replace(/^\s*[-•]\s*/, "").trim()).filter(Boolean);
const str = (v: unknown) => (v == null || v === "" ? null : String(v));

/** The facts shown on a licensing card, in order, by the Field Guide field they come from. */
const LICENSING_FACTS: { label: string; field: string; group: string }[] = [
  { group: "Who licenses you", label: "Licensing agency", field: "Licensing agency" },
  { group: "Who licenses you", label: "License types", field: "License types" },
  { group: "Who licenses you", label: "Who needs a license", field: "Which programs need a license" },
  { group: "Who licenses you", label: "Exemptions", field: "Exemptions" },
  { group: "Children and staff", label: "Age groups", field: "Age groups" },
  { group: "Children and staff", label: "Ratios and group sizes", field: "Ratios and group sizes" },
  { group: "Children and staff", label: "Mixed-age groups", field: "Mixed-age groups" },
  { group: "Children and staff", label: "Nap time", field: "Nap-time ratios" },
  { group: "Children and staff", label: "Montessori credentials", field: "Montessori credentials" },
  { group: "Children and staff", label: "Lead teachers", field: "Lead teacher qualifications" },
  { group: "Children and staff", label: "Assistants and aides", field: "Assistant qualifications" },
  { group: "Children and staff", label: "Director", field: "Director qualifications" },
  { group: "Children and staff", label: "Training", field: "Training hours" },
  { group: "Children and staff", label: "Background checks", field: "Background checks" },
  { group: "Your space", label: "Indoor space", field: "Indoor space" },
  { group: "Your space", label: "Outdoor space", field: "Outdoor space" },
  { group: "Your space", label: "Bathrooms and sinks", field: "Bathrooms and sinks" },
  { group: "Your space", label: "Inspections", field: "Inspections" },
  { group: "Time and money", label: "Timeline", field: "Timeline" },
  { group: "Time and money", label: "Fees", field: "Fees" },
  { group: "Time and money", label: "License term and renewal", field: "License term and renewal" },
];

export function buildCard(topic: string, state: string, entries: Entry[]) {
  const know = entries.find((e) => String(e.data?.Kind ?? "").toLowerCase() === "wildflower know-how") ?? null;
  const rules = entries.find((e) => e !== know) ?? null;
  const r = rules?.data ?? {}, k = know?.data ?? {};
  const steps = String(r["Application steps"] ?? "").split(/\s(?=\d{1,2}\)\s)/).map((s) => s.replace(/^\d+\)\s*/, "").trim()).filter(Boolean);
  const oldGuides = [...parseLinks(k["Wisdom guide"]), ...parseLinks(r["Wisdom guide"])]
    .filter((g, i, all) => all.findIndex((x) => x.url === g.url) === i)
    .map((g) => ({ ...g, itemId: g.url.match(/\/item\/([0-9a-f-]{36})/)?.[1] ?? null }));
  return {
    topic, title: TOPICS[topic]?.title ?? topic, state, stateName: STATES[state] ?? state,
    found: Boolean(rules || know),
    summary: str(r.Summary),
    agency: { name: str(r["Licensing agency"]), website: str(r["Agency website"]) },
    facts: LICENSING_FACTS.map((f) => ({ ...f, value: str(r[f.field]) })).filter((f) => f.value),
    steps,
    changes: bullets(r["Changes since Wisdom guide"]),
    tips: bullets(k.Tips),
    checklist: parseChecklist(String(k["Paperwork checklist"] ?? "")),
    contacts: bullets(k.Contacts),
    credit: str(k.Credit),
    regulations: { text: str(r.Regulations), link: str(r["Regulations link"]) },
    sources: parseLinks(r.Sources),
    oldGuides,
    asOf: str(r["Rules as of"]),
    retrieved: str(r.Retrieved),
    research: rules ? { status: rules.researchStatus ?? null, confidence: rules.confidence ?? null, verification: str(r.Verification) } : null,
    fieldGuide: { rulesEntryId: rules?.id ?? null, knowhowEntryId: know?.id ?? null, link: process.env.FIELD_GUIDE_API_URL ? `${process.env.FIELD_GUIDE_API_URL.replace(/\/+$/, "")}/state-policy` : null },
  };
}

export async function getCard(topic: string, state: string, opts: { refresh?: boolean } = {}) {
  const t = TOPICS[topic];
  if (!t) throw Object.assign(new Error("No such card."), { status: 404 });
  if (!STATES[state]) throw Object.assign(new Error("No such state."), { status: 404 });
  const { entries, fetchedAt, stale } = await loadEntries(t.collection, state, opts);
  return { ...buildCard(topic, state, entries), fetchedAt, stale };
}
