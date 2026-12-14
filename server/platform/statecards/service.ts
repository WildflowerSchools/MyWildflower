// The Library's state cards, built from Field Guide's State policy research (Matt, Dec 12 2026: "make sure that data
// from these cards is all stored in the state policy data in a way that we can regenerate the cards").
//
// A card joins Field Guide entries for one state in one collection:
//   - the researched rules (no Kind; re-researched on a schedule and reviewed by staff),
//   - "Wildflower know-how" (Kind = "Wildflower know-how"): what teacher leaders learned, a plain summary, field notes
//     beside each rule ("Timeline: ..."), a state glossary, the paperwork checklist and Wildflower's templates. It is
//     kept apart so new research never overwrites it,
//   - "Plain words" (Kind = "Plain words"): each rule rewritten in plain language ("Ratios and group sizes: ..."), and
//   - under the code US, what holds in every state: Wildflower know-how (tips) and a glossary (Kind = "Glossary").
// Writing rules for the data live in Field Guide on the US know-how entry ("Card rules"): plain words, no
// forward-looking dates, and Wildflower experience counts as a source.
// Nothing about a card is stored here except the last copy read from Field Guide (state_facts_cache).

import { asSystem } from "../db";
import { fieldGuide, fieldGuideConfigured } from "../fieldguide";

// Each topic also says where its cards sit in Wisdom (sub-jobs of the map) and which words lead a search or a
// question to them. A thread adding a topic (QRIS, nonprofit formation, ...) adds it here.
// How a topic's card reads its rules entry: which facts it shows and in what groups, which fields name the agency,
// its website and the steps, and a few words that differ between topics.
export type CardFact = { label: string; field: string; group: string };
export type CardShape = {
  facts: CardFact[];
  agencyField: string;
  websiteField: string;
  stepsField: string;
  changesFields: string[];
  words: { agency: string; steps: string; submit: string; asOf: string; crumb: { label: string; href: string }; openGroup?: string };
};
export type Topic = { collection: string; title: string; description: string; subjobKeys: string[]; keywords: string[]; shape: CardShape };

/** The facts shown on a licensing card, in order, by the Field Guide field they come from. */
const LICENSING_FACTS: CardFact[] = [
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

/** The facts shown on a quality rating (QRIS) card. */
const QRIS_FACTS: CardFact[] = [
  { group: "What it is", label: "System", field: "System name" },
  { group: "What it is", label: "Do you have to join?", field: "Participation" },
  { group: "What it is", label: "Who can join", field: "Who can join" },
  { group: "Ratings", label: "Rating levels", field: "Rating levels" },
  { group: "Ratings", label: "How ratings are earned", field: "How ratings are earned" },
  { group: "Ratings", label: "Accreditation and Montessori", field: "Accreditation and Montessori" },
  { group: "Ratings", label: "Staff requirements", field: "Staff requirements" },
  { group: "What it gets you", label: "Benefits", field: "Benefits" },
  { group: "What it gets you", label: "Public funding", field: "Public funding tie" },
  { group: "Time and money", label: "Timeline", field: "Timeline" },
  { group: "Time and money", label: "Cost", field: "Cost" },
  { group: "Time and money", label: "Rating term and renewal", field: "Rating term and renewal" },
];

/** The facts shown on a nonprofit formation card (Field Guide's nonprofit_formation collection). */
const NONPROFIT_FACTS: CardFact[] = [
  { group: "Form the corporation", label: "What you file", field: "Formation document" },
  { group: "Form the corporation", label: "How to file", field: "How to file" },
  { group: "Form the corporation", label: "Fee", field: "Filing fee" },
  { group: "Form the corporation", label: "Name", field: "Name rules" },
  { group: "Form the corporation", label: "Registered agent", field: "Registered agent" },
  { group: "Form the corporation", label: "Board", field: "Board" },
  { group: "Form the corporation", label: "Right after you file", field: "Other filings at formation" },
  { group: "Every year", label: "Annual report", field: "Annual report" },
  { group: "Every year", label: "Charitable registration", field: "Charitable registration" },
  { group: "Taxes and payroll", label: "State tax exemption", field: "State tax exemption" },
  { group: "Taxes and payroll", label: "Sales tax", field: "Sales tax exemption" },
  { group: "Taxes and payroll", label: "Employer accounts", field: "Employer accounts" },
];

// Each topic also says where its cards sit in Wisdom (sub-jobs of the map) and which words lead a search or a
// question to them. A thread adding a topic (QRIS, nonprofit formation, ...) adds it here.
export const TOPICS: Record<string, Topic> = {
  licensing: {
    collection: "child_care_licensing",
    title: "Child care licensing",
    description: "The state's licensing rules in plain words (ratios, group sizes, space, staff qualifications, inspections, fees), with what Wildflower teacher leaders learned and a paperwork checklist. Kept current in Field Guide.",
    subjobKeys: ["license.state"],
    keywords: ["licens", "ratio", "group size", "child care center", "childcare center", "child care rules", "inspection", "square feet", "square footage", "staff qualification", "lead teacher qualification", "background check"],
    shape: {
      facts: LICENSING_FACTS,
      agencyField: "Licensing agency",
      websiteField: "Agency website",
      stepsField: "Application steps",
      changesFields: ["Changes since Wisdom guide"],
      words: { agency: "Licensed by", steps: "How to get licensed", submit: "Send to licensor", asOf: "Rules as of", crumb: { label: "Licensing by state", href: "/library/subjob/license.state" } },
    },
  },
  qris: {
    collection: "quality_rating_systems",
    title: "Quality rating (QRIS)",
    description: "The state's quality rating and improvement system in plain words: who runs it, the rating levels, how Montessori accreditation counts, what a rating brings (higher subsidy rates, pre-K and scholarship funding), and how to join. Kept current in Field Guide.",
    subjobKeys: ["license.quality"],
    keywords: ["qris", "quality rating", "quality improvement", "star rating", "stars rating", "parent aware", "keystone stars", "gold seal", "step up to quality", "great start to quality", "texas rising star", "quality counts", "capital quality", "brightstars", "quality first", "rating and improvement"],
    shape: {
      facts: QRIS_FACTS,
      agencyField: "Administering agency",
      websiteField: "Website",
      stepsField: "Steps to join",
      changesFields: ["Recent changes", "Changes since Wisdom guide"],
      words: { agency: "Run by", steps: "How to join", submit: "Send to the rating office", asOf: "Rules as of", crumb: { label: "Quality ratings by state", href: "/library/subjob/license.quality" } },
    },
  },
  nonprofit: {
    collection: "nonprofit_formation",
    title: "Nonprofit formation",
    description: "How to form the school's nonprofit corporation in the state: what to file, where, the fee, board size, annual reports, charitable registration and state taxes, with Wildflower's templates and a paperwork checklist through the group exemption. Kept current in Field Guide.",
    subjobKeys: ["nonprofit.formation", "nonprofit.bylaws", "nonprofit.501c3"],
    keywords: ["incorporat", "articles of incorporation", "certificate of incorporation", "nonprofit formation", "form a nonprofit", "form the nonprofit", "register a nonprofit", "charitable registration", "registered agent", "secretary of state"],
    shape: {
      facts: NONPROFIT_FACTS,
      agencyField: "Filing office",
      websiteField: "Filing office website",
      stepsField: "Steps",
      changesFields: ["Changes since Wisdom guide"],
      words: { agency: "File with", steps: "How to form your nonprofit", submit: "File it", asOf: "Checked", crumb: { label: "State-by-state nonprofit formation", href: "/library/subjob/nonprofit.formation" }, openGroup: "Form the corporation" },
    },
  },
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


/** "Label: text" lines (field notes, plain words, glossary) as a map. A line without a label joins the one before. */
export function parseLabeled(text: unknown): Map<string, string> {
  const out = new Map<string, string>();
  let last: string | null = null;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([^:]{1,60}):\s+(.+)$/);
    if (m && !/^https?$/i.test(m[1])) { last = m[1].trim(); out.set(last, m[2].trim()); }
    else if (last) out.set(last, `${out.get(last)} ${line}`);
  }
  return out;
}

// Legal citations in parentheses, such as "(Minn. R. 9503.0155)" or "(142B.65 subds. 4-5)": shown as sources, not read aloud.
const CITE = /\s*\((?=[^()]*(?:\b(?:Minn|Stat|R|Rule|Rules|subd|subds|subp|ch|Code|CFR|U\.S\.C|L)\.|§|\b\d{3}[A-Z]?\.\d{2,}))[^()]*\)/g;
export function splitCitations(text: string | null): { text: string | null; cites: string[] } {
  if (!text) return { text, cites: [] };
  const cites: string[] = [];
  const clean = text.replace(CITE, (m) => { cites.push(m.trim().replace(/^\(|\)$/g, "")); return ""; }).replace(/\s+([.,;])/g, "$1").trim();
  return { text: clean, cites };
}
// The research says it found nothing ("Not found", "No processing time stated"): a teacher leader's note can stand in.
const NOT_FOUND = /\bnot found\b|\bno [a-z ]{0,40}\bstated\b|\bnot (?:re-)?verified\b/i;

const kindOf = (e: Entry) => String(e.data?.Kind ?? "").trim().toLowerCase();

export function buildCard(topic: string, state: string, entries: Entry[], national: Entry[] = []) {
  const shape = (TOPICS[topic] ?? TOPICS.licensing).shape;
  const know = entries.find((e) => kindOf(e) === "wildflower know-how") ?? null;
  const plainEntry = entries.find((e) => kindOf(e) === "plain words") ?? null;
  const rules = entries.find((e) => !kindOf(e)) ?? null;
  const r = rules?.data ?? {}, k = know?.data ?? {};
  const everywhere = national.find((e) => kindOf(e) === "wildflower know-how")?.data ?? {};
  const plain = parseLabeled(plainEntry?.data?.["Plain words"]);
  const notes = parseLabeled(k["Field notes"]);
  const glossary = new Map<string, string>();
  for (const e of [...national, ...entries].filter((x) => kindOf(x) === "glossary" || kindOf(x) === "wildflower know-how")) {
    parseLabeled(e.data?.Glossary).forEach((def, term) => glossary.set(term, def));
  }
  const steps = String(r[shape.stepsField] ?? "").split(/\s(?=\d{1,2}\)\s)/).map((s) => splitCitations(s.replace(/^\d+\)\s*/, "").trim()).text ?? "").filter(Boolean);
  const oldGuides = [...parseLinks(k["Wisdom guide"]), ...parseLinks(r["Wisdom guide"])]
    .filter((g, i, all) => all.findIndex((x) => x.url === g.url) === i)
    .map((g) => ({ ...g, itemId: g.url.match(/\/item\/([0-9a-f-]{36})/)?.[1] ?? null }));
  const facts = shape.facts.map((f) => {
    const { text: rule, cites } = splitCitations(str(r[f.field]));
    const note = notes.get(f.field) ?? notes.get(f.label) ?? null;
    const p = plain.get(f.field) ?? plain.get(f.label) ?? null;
    const ruleMissing = Boolean(rule && NOT_FOUND.test(rule) && note && !p);
    return { ...f, plain: p, rule, cites, note, ruleMissing, value: p ?? (ruleMissing ? note : rule) };
  }).filter((f) => f.value || f.note);
  return {
    topic, title: TOPICS[topic]?.title ?? topic, state, stateName: STATES[state] ?? state,
    found: Boolean(rules || know),
    summary: str(k["Plain summary"]) ?? splitCitations(str(r.Summary)).text,
    agency: { name: splitCitations(str(r[shape.agencyField])).text, website: str(r[shape.websiteField]) },
    words: shape.words,
    facts,
    steps,
    changes: shape.changesFields.flatMap((f) => bullets(r[f])),
    everyStateTips: bullets(everywhere.Tips),
    tips: bullets(k.Tips),
    checklist: parseChecklist(String(k["Paperwork checklist"] ?? "")),
    contacts: bullets(k.Contacts),
    credit: str(k.Credit),
    glossary: Array.from(glossary.entries()).map(([term, definition]) => ({ term, definition })).sort((a, b) => a.term.localeCompare(b.term)),
    regulations: { text: str(r.Regulations), link: str(r["Regulations link"]) },
    sources: parseLinks(r.Sources),
    oldGuides,
    asOf: str(r["Rules as of"]),
    retrieved: str(r.Retrieved),
    research: rules ? { status: rules.researchStatus ?? null, confidence: rules.confidence ?? null, verification: str(r.Verification) } : null,
    fieldGuide: {
      rulesEntryId: rules?.id ?? null, knowhowEntryId: know?.id ?? null, plainEntryId: plainEntry?.id ?? null,
      link: process.env.FIELD_GUIDE_API_URL ? `${process.env.FIELD_GUIDE_API_URL.replace(/\/+$/, "")}/state-policy` : null,
    },
  };
}

export async function getCard(topic: string, state: string, opts: { refresh?: boolean } = {}) {
  const t = TOPICS[topic];
  if (!t) throw Object.assign(new Error("No such card."), { status: 404 });
  if (!STATES[state]) throw Object.assign(new Error("No such state."), { status: 404 });
  const { entries, fetchedAt, stale } = await loadEntries(t.collection, state, opts);
  // What holds in every state (Wildflower know-how and the glossary) is kept under the code US. A card still shows without it.
  const national = await loadEntries(t.collection, "US", opts).then((x) => x.entries, () => []);
  return { ...buildCard(topic, state, entries, national), fetchedAt, stale };
}
