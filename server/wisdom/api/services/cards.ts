// Knowledge cards: Wisdom knowledge that lives as data rather than as a document (a state's licensing rules, QRIS,
// nonprofit formation, providers, board resolutions). The host app owns the data and the card pages; Wisdom only
// needs to know which cards a search, a question or a map sub-job leads to, so that readers find them beside
// the documents.
//
// Two ways to plug in, both passed to mountLibrary({ cards }):
//   topics   one card per state for each topic (served at /library/state/:state/:topic). Matched by keywords.
//   sources  anything else: a source answers a search and lists what belongs in a sub-job (many cards each,
//            such as one per provider or per resolution).

export interface CardTopic {
  key: string;
  title: string;
  /** One line on what the card holds, shown on the result. */
  description: string;
  /** Sub-jobs of the map the card belongs in (shown at the top of each). */
  subjobKeys: string[];
  /** Words or phrases that lead to the card (matched at word starts, case ignored). */
  keywords: string[];
}

/** What a search result, an answer or a sub-job shows for one card. */
export interface CardHit {
  /** The topic (state cards) or the source's key. */
  topic: string;
  title: string;
  description: string;
  /** Shown on the result: "State card", "Provider", "Board resolution"... */
  label: string;
  /** Set when the card is for one state. */
  state: string | null;
  stateName: string | null;
  /** The card's page in the site, e.g. /library/state/MN/licensing or /library/provider/123. */
  href: string;
  /** A state card for which no state was known: the page asks for one (the site opens the reader's last state). */
  perState: boolean;
}

export interface CardContext {
  /** The reader's region keys (shared/region.ts), e.g. ["mn"]. */
  regions: string[];
  /** The state the words name, if any (two letters). */
  state: string | null;
}

export interface CardSource {
  key: string;
  /** Cards a search or a question leads to, best first. Keep it quick: it runs on every search. */
  search(words: string, ctx: CardContext): Promise<CardHit[]>;
  /** Cards that belong at the top of a sub-job. */
  forSubjob(subjobKey: string, ctx: CardContext): Promise<CardHit[]>;
}

let topics: CardTopic[] = [];
let sources: CardSource[] = [];
let states: Record<string, string> = {};
export function setCards(opts: { topics?: CardTopic[]; sources?: CardSource[]; states?: Record<string, string> } | null): void {
  topics = opts?.topics ?? []; sources = opts?.sources ?? []; states = opts?.states ?? {};
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const has = (text: string, phrase: string) => new RegExp(`(^|[^a-z0-9])${esc(phrase.toLowerCase())}`).test(text);

// Region keys a reader can set (see shared/region.ts) that name a state.
const REGION_STATE: Record<string, string> = { co: "CO", dc: "DC", ma: "MA", mn: "MN", nj: "NJ", nca: "CA", ny: "NY", pa: "PA", pr: "PR" };

/** The state words name: a full name ("Minnesota"), or a two-letter code written in capitals ("MN"). */
export function stateIn(words: string): string | null {
  const lower = ` ${words.toLowerCase()} `;
  // Longest names first, so "West Virginia" wins over "Virginia".
  for (const [code, name] of Object.entries(states).sort((a, b) => b[1].length - a[1].length)) if (has(lower, name)) return code;
  // Codes that are also everyday words are left out.
  for (const m of words.matchAll(/\b([A-Z]{2})\b/g)) if (states[m[1]!] && !["IN", "OR", "ME", "OK", "HI", "AL", "ID"].includes(m[1]!)) return m[1]!;
  return null;
}

function contextFor(words: string, regions: string[]): CardContext {
  const mine = regions.map((r) => REGION_STATE[r]).filter((x): x is string => !!x);
  return { regions, state: stateIn(words) ?? (mine.length === 1 ? mine[0]! : null) };
}

function topicHit(t: CardTopic, state: string | null): CardHit {
  const name = state ? states[state] ?? null : null;
  return {
    topic: t.key, title: name ? `${t.title} in ${name}` : t.title, description: t.description, label: "State card",
    state: name ? state : null, stateName: name,
    href: name ? `/library/state/${state}/${t.key}` : `/library/cards/${t.key}`, perState: true,
  };
}

async function fromSources(run: (s: CardSource) => Promise<CardHit[]>): Promise<CardHit[]> {
  const lists = await Promise.all(sources.map((s) => run(s).catch((e) => { console.error(`[wisdom] card source ${s.key} failed:`, (e as Error).message); return [] as CardHit[]; })));
  return lists.flat();
}

/** Cards a search or a question leads to (at most `limit`). */
export async function cardsFor(words: string, regions: string[] = [], limit = 6): Promise<CardHit[]> {
  const text = ` ${words.toLowerCase()} `;
  const ctx = contextFor(words, regions);
  const own = topics.filter((t) => t.keywords.some((k) => has(text, k)) || has(text, t.title)).map((t) => topicHit(t, ctx.state));
  return [...own, ...(await fromSources((s) => s.search(words, ctx)))].slice(0, limit);
}

/** Cards that belong at the top of a sub-job. */
export async function cardsForSubjob(subjobKey: string, regions: string[] = []): Promise<CardHit[]> {
  const ctx = contextFor("", regions);
  return [...topics.filter((t) => t.subjobKeys.includes(subjobKey)).map((t) => topicHit(t, ctx.state)), ...(await fromSources((s) => s.forSubjob(subjobKey, ctx)))];
}
