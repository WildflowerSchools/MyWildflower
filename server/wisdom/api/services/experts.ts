// Experts: who in the Wildflower network knows what, by the jobs and sub-jobs of the map.
//
// Everything shown is earned from what is already in the Library, plus what people say about themselves:
//   docs      resources they wrote (credited by name, as Connected recorded it, or added here by them)
//   answers   questions they answered (answers on Connected questions, and staff notes on Ask questions)
//   stewarded resources they look after now
//   claim     topics they put their own name to ("I've done this" or "I can teach this")
// A topic's score weighs those; the score gives a level, from Seedling to Wildflower. People come from the
// host's network directory (teacher leaders and Foundation staff), matched by email, then by name.
import { and, chatTurnNotes, chatTurns, eq, expertiseClaims, getDb, inArray, items, itemMeta, jobs, placements, sql, subjobs, users } from "../../db/index.js";

export interface DirectoryPerson {
  /** The network profile id (people.id), for /network/people/:id. */
  id: number;
  name: string;
  email: string | null;
  /** tl: a teacher leader (or emerging one). staff: Foundation staff and partners. other: anyone else. */
  kind: "tl" | "staff" | "other";
  roles: string[];
  school: string | null;
  place: string | null;
  image: string | null;
}
type Directory = () => Promise<DirectoryPerson[]>;
let directory: Directory | null = null;
export function setPeopleDirectory(fn: Directory | null): void { directory = fn; invalidateExperts(); }

export type ClaimLevel = "done" | "teach";
export interface TopicSignal { key: string; docs: number; answers: number; stewarded: number; claim: ClaimLevel | null; note: string | null; score: number; level: number }
export interface ExpertPerson {
  key: string;
  personId: number | null;
  name: string;
  kind: DirectoryPerson["kind"];
  roles: string[];
  school: string | null;
  place: string | null;
  image: string | null;
  totals: { docs: number; answers: number; stewarded: number; claims: number; teach: number; topics: number };
  badges: { key: string; label: string; detail: string }[];
  topics: TopicSignal[];
}
export interface ExpertMap {
  jobs: { key: string; name: string; description: string | null; subjobs: { key: string; name: string }[] }[];
  people: ExpertPerson[];
  levels: { level: number; name: string; min: number }[];
}

export const LEVELS = [
  { level: 1, name: "Seedling", min: 1 },
  { level: 2, name: "Sprout", min: 4 },
  { level: 3, name: "Bloom", min: 9 },
  { level: 4, name: "Wildflower", min: 18 },
];
const WEIGHT = { doc: 3, answer: 2, steward: 2, done: 2, teach: 4 };
export function scoreOf(s: { docs: number; answers: number; stewarded: number; claim: ClaimLevel | null }): number {
  return s.docs * WEIGHT.doc + s.answers * WEIGHT.answer + s.stewarded * WEIGHT.steward + (s.claim ? WEIGHT[s.claim] : 0);
}
export function levelOf(score: number): number {
  let l = 0;
  for (const x of LEVELS) if (score >= x.min) l = x.level;
  return l;
}

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const decode = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Who answered a Connected question: the names in its "Answer from …" headings (see lib/html.ts). */
export function answerersIn(bodyHtml: string | null): string[] {
  const out = new Set<string>();
  for (const m of (bodyHtml ?? "").matchAll(/<h3>Answer from ([^<]+)<\/h3>/g)) out.add(decode(m[1]!).trim());
  return [...out];
}

/** Each person's items per topic, kept so a person's page can list what earned each badge. */
export interface Evidence { docs: Map<string, Set<string>>; answers: Map<string, Set<string>>; stewarded: Map<string, Set<string>> }

type Built = { map: ExpertMap; evidence: Map<string, Evidence>; userKeys: Map<string, string> };
let cached: ({ at: number } & Built) | null = null;
const TTL = 5 * 60_000;
export function invalidateExperts(): void { cached = null; }

/** userKeys: Library user id -> the person key they are on the map (for "you"). */
export async function expertMap(): Promise<Built> {
  if (cached && Date.now() - cached.at < TTL) return cached;
  const built = await build();
  cached = { at: Date.now(), ...built };
  return built;
}

async function build(): Promise<Built> {
  const db = getDb();
  const jobRows = await db.select({ id: jobs.id, key: jobs.key, name: jobs.name, description: jobs.description, sort: jobs.sort }).from(jobs)
    .where(and(eq(jobs.hidden, false), eq(jobs.staffOnly, false), sql`${jobs.key} <> 'archive'`)).orderBy(jobs.sort, jobs.name);
  const subRows = await db.select({ id: subjobs.id, key: subjobs.key, name: subjobs.name, jobId: subjobs.jobId, sort: subjobs.sort }).from(subjobs).orderBy(subjobs.sort, subjobs.name);
  const jobById = new Map(jobRows.map((j) => [j.id, j]));
  const jobOfSub = new Map<string, string>(); // subjob key -> job key
  for (const s of subRows) { const j = jobById.get(s.jobId); if (j) jobOfSub.set(s.key, j.key); }
  const topicKeys = new Set<string>([...jobRows.map((j) => j.key), ...jobOfSub.keys()]);

  // Where each item sits: its sub-jobs (and so their jobs).
  const pl = await db.select({ itemId: placements.itemId, key: subjobs.key }).from(placements).innerJoin(subjobs, eq(subjobs.id, placements.subjobId));
  const topicsOf = new Map<string, Set<string>>();
  for (const p of pl) {
    const job = jobOfSub.get(p.key);
    if (!job) continue;
    const set = topicsOf.get(p.itemId) ?? new Set<string>();
    set.add(p.key); set.add(job);
    topicsOf.set(p.itemId, set);
  }

  // People: the network directory, then Library users who are not in it (so anyone who names a topic shows).
  const dir = directory ? await directory().catch((e) => { console.error("[wisdom] people directory failed:", (e as Error).message); return []; }) : [];
  const people = new Map<string, ExpertPerson & { ev: Evidence; byTopic: Map<string, TopicSignal>; own: Set<string> }>();
  const byEmail = new Map<string, string>();
  const nameCount = new Map<string, number>();
  for (const d of dir) nameCount.set(norm(d.name), (nameCount.get(norm(d.name)) ?? 0) + 1);
  const byName = new Map<string, string>();
  const blank = (): Evidence => ({ docs: new Map(), answers: new Map(), stewarded: new Map() });
  const add = (key: string, base: Omit<ExpertPerson, "key" | "totals" | "badges" | "topics">) => {
    people.set(key, { key, ...base, totals: { docs: 0, answers: 0, stewarded: 0, claims: 0, teach: 0, topics: 0 }, badges: [], topics: [], ev: blank(), byTopic: new Map(), own: new Set() });
  };
  for (const d of dir) {
    const key = `p${d.id}`;
    add(key, { personId: d.id, name: d.name, kind: d.kind, roles: d.roles, school: d.school, place: d.place, image: d.image });
    if (d.email) byEmail.set(d.email.toLowerCase(), key);
    if (nameCount.get(norm(d.name)) === 1) byName.set(norm(d.name), key);
  }
  const userRows = await db.select({ id: users.id, email: users.email, name: users.name, role: users.role }).from(users);
  const userKey = new Map<string, string>(); // wisdom user id -> person key (filled on demand)
  const keyForUser = (uid: string | null): string | null => {
    if (!uid) return null;
    const hit = userKey.get(uid);
    if (hit) return hit;
    const u = userRows.find((r) => r.id === uid);
    if (!u) return null;
    const k = byEmail.get(u.email.toLowerCase()) ?? byName.get(norm(u.name)) ?? null;
    if (k) { userKey.set(uid, k); return k; }
    return null;
  };
  const keyForName = (name: string | null): string | null => byName.get(norm(name)) ?? null;

  const credit = (pkey: string | null, kind: keyof Evidence, itemId: string, topics?: Set<string>) => {
    if (!pkey) return;
    const p = people.get(pkey);
    if (!p) return;
    const all = p.ev[kind].get("*") ?? new Set<string>();
    all.add(itemId); p.ev[kind].set("*", all);
    for (const t of topics ?? []) { const s = p.ev[kind].get(t) ?? new Set<string>(); s.add(itemId); p.ev[kind].set(t, s); }
  };

  // Resources written (not questions), live and not hidden.
  const written = await db.select({ id: items.id, author: sql<string | null>`nullif(btrim(coalesce(${itemMeta.displayAuthor}, ${items.authorName})), '')`, authorUserId: items.authorUserId })
    .from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id))
    .where(sql`${items.removedAt} is null and ${items.status} = 'published' and coalesce(${itemMeta.hidden}, false) = false and ${items.sourceKind} <> 'question'`);
  for (const r of written) credit(keyForUser(r.authorUserId) ?? keyForName(r.author), "docs", r.id, topicsOf.get(r.id));

  // Answers on Connected questions.
  const questions = await db.select({ id: items.id, bodyHtml: items.bodyHtml }).from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id))
    .where(sql`${items.removedAt} is null and ${items.sourceKind} = 'question' and coalesce(${itemMeta.hidden}, false) = false`);
  for (const q of questions) for (const who of answerersIn(q.bodyHtml)) credit(keyForName(who), "answers", q.id, topicsOf.get(q.id));

  // Notes on Ask questions by someone other than the asker: placed by the resources the answer cited.
  const notes = await db.select({ turnId: chatTurnNotes.turnId, authorUserId: chatTurnNotes.authorUserId, authorName: chatTurnNotes.authorName, citations: chatTurns.citations, asker: chatTurns.userId })
    .from(chatTurnNotes).innerJoin(chatTurns, eq(chatTurns.id, chatTurnNotes.turnId));
  for (const n of notes) {
    if (n.authorUserId === n.asker || n.authorName.endsWith("(asker)")) continue;
    const topics = new Set<string>();
    for (const c of n.citations ?? []) for (const t of topicsOf.get(c.itemId) ?? []) topics.add(t);
    credit(keyForUser(n.authorUserId), "answers", `turn:${n.turnId}`, topics);
  }

  // Resources looked after.
  const stewards = await db.select({ itemId: itemMeta.itemId, uid: itemMeta.stewardUserId }).from(itemMeta).innerJoin(items, eq(items.id, itemMeta.itemId))
    .where(sql`${itemMeta.stewardUserId} is not null and ${items.removedAt} is null`);
  for (const s of stewards) credit(keyForUser(s.uid), "stewarded", s.itemId, topicsOf.get(s.itemId));

  // What people say about themselves. Someone not in the directory still shows, under their Library name.
  const claims = await db.select().from(expertiseClaims);
  for (const c of claims) {
    if (!topicKeys.has(c.topicKey)) continue;
    let k = keyForUser(c.userId);
    if (!k) {
      const u = userRows.find((r) => r.id === c.userId);
      if (!u) continue;
      k = `u${u.id}`;
      if (!people.has(k)) add(k, { personId: null, name: u.name, kind: u.role === "staff" ? "staff" : "other", roles: [], school: null, place: null, image: null });
      userKey.set(c.userId, k);
    }
    const p = people.get(k)!;
    const sig = p.byTopic.get(c.topicKey) ?? { key: c.topicKey, docs: 0, answers: 0, stewarded: 0, claim: null, note: null, score: 0, level: 0 };
    sig.claim = c.level === "teach" ? "teach" : "done";
    sig.note = c.note;
    p.byTopic.set(c.topicKey, sig);
    p.own.add(c.topicKey);
  }

  const out: ExpertPerson[] = [];
  const evidence = new Map<string, Evidence>();
  for (const p of people.values()) {
    for (const kind of ["docs", "answers", "stewarded"] as const) {
      for (const [t, set] of p.ev[kind]) {
        if (t === "*") continue;
        const sig = p.byTopic.get(t) ?? { key: t, docs: 0, answers: 0, stewarded: 0, claim: null, note: null, score: 0, level: 0 };
        sig[kind] = set.size;
        p.byTopic.set(t, sig);
      }
    }
    // A sub-job someone named counts toward its job too (unless they named the job themselves).
    for (const sig of [...p.byTopic.values()]) {
      const job = jobOfSub.get(sig.key);
      if (!job || !sig.claim) continue;
      const j = p.byTopic.get(job) ?? { key: job, docs: 0, answers: 0, stewarded: 0, claim: null, note: null, score: 0, level: 0 };
      if (!j.claim) j.claim = sig.claim;
      else if (j.claim === "done" && sig.claim === "teach" && !p.own.has(job)) j.claim = "teach";
      p.byTopic.set(job, j);
    }
    if (!p.byTopic.size) continue;
    const topics = [...p.byTopic.values()].map((s) => { const score = scoreOf(s); return { ...s, score, level: levelOf(score) }; }).sort((a, b) => b.score - a.score);
    const ownClaims = claims.filter((c) => p.own.has(c.topicKey) && userKey.get(c.userId) === p.key);
    const totals = {
      docs: p.ev.docs.get("*")?.size ?? 0,
      answers: p.ev.answers.get("*")?.size ?? 0,
      stewarded: p.ev.stewarded.get("*")?.size ?? 0,
      claims: ownClaims.length,
      teach: ownClaims.filter((c) => c.level === "teach").length,
      topics: topics.filter((t) => !jobOfSub.has(t.key) && t.level >= 2).length,
    };
    const { ev, byTopic, own, ...rest } = p;
    out.push({ ...rest, totals, badges: badgesFor(totals), topics });
    evidence.set(p.key, ev);
  }
  out.sort((a, b) => (b.topics[0]?.score ?? 0) - (a.topics[0]?.score ?? 0) || a.name.localeCompare(b.name));
  for (const u of userRows) keyForUser(u.id);
  return {
    userKeys: userKey,
    map: {
      jobs: jobRows.map((j) => ({ key: j.key, name: j.name, description: j.description, subjobs: subRows.filter((s) => s.jobId === j.id).map((s) => ({ key: s.key, name: s.name })) })),
      people: out,
      levels: LEVELS,
    },
    evidence,
  };
}

/** Achievements a person has unlocked, from their totals. The counts themselves show as ability badges. */
export function badgesFor(t: ExpertPerson["totals"]): ExpertPerson["badges"] {
  const b: ExpertPerson["badges"] = [];
  if (t.docs >= 10) b.push({ key: "prolific", label: "Prolific author", detail: "Wrote 10 or more resources" });
  if (t.answers >= 5) b.push({ key: "helper", label: "Go-to helper", detail: "Answered 5 or more questions" });
  if (t.stewarded >= 5) b.push({ key: "guardian", label: "Guardian", detail: "Looks after 5 or more resources" });
  if (t.topics >= 4) b.push({ key: "polymath", label: "Polymath", detail: "Sprout or higher in 4 or more areas" });
  if (t.teach >= 3) b.push({ key: "mentor", label: "Mentor", detail: "Offered to teach 3 or more topics" });
  return b;
}

/** Topic keys people can name: every visible job and its sub-jobs (not the Archive). */
export async function topicExists(key: string): Promise<boolean> {
  const db = getDb();
  if (key === "archive" || key.startsWith("archive.")) return false;
  const [j] = await db.select({ k: jobs.key }).from(jobs).where(and(eq(jobs.key, key), eq(jobs.hidden, false), eq(jobs.staffOnly, false)));
  if (j) return true;
  const [s] = await db.select({ k: subjobs.key }).from(subjobs).innerJoin(jobs, eq(jobs.id, subjobs.jobId)).where(and(eq(subjobs.key, key), eq(jobs.hidden, false), eq(jobs.staffOnly, false)));
  return !!s;
}

export interface SuggestedExpert { key: string; name: string; kind: ExpertPerson["kind"]; school: string | null; image: string | null; topics: { key: string; name: string; level: number }[] }

/**
 * People to talk to about some resources: whoever has the strongest signal on the jobs and sub-jobs those
 * resources sit in. The Questions tab shows them beside an answer, next to the resources it drew on.
 */
export async function expertsForItems(itemIds: string[], limit = 4): Promise<SuggestedExpert[]> {
  if (!itemIds.length) return [];
  const db = getDb();
  const rows = await db.select({ itemId: placements.itemId, sub: subjobs.key, subName: subjobs.name, job: jobs.key, jobName: jobs.name })
    .from(placements).innerJoin(subjobs, eq(subjobs.id, placements.subjobId)).innerJoin(jobs, eq(jobs.id, subjobs.jobId))
    .where(and(inArray(placements.itemId, itemIds), sql`${jobs.key} <> 'archive'`));
  if (!rows.length) return [];
  // A sub-job weighs more than its whole job: it is closer to what was asked. Earlier resources weigh more.
  const weight = new Map<string, number>();
  const name = new Map<string, string>();
  for (const r of rows) {
    const w = 1 / (1 + itemIds.indexOf(r.itemId));
    weight.set(r.sub, (weight.get(r.sub) ?? 0) + 2 * w);
    weight.set(r.job, (weight.get(r.job) ?? 0) + w);
    name.set(r.sub, r.subName); name.set(r.job, r.jobName);
  }
  const { map } = await expertMap();
  return map.people
    .map((p) => {
      const hits = p.topics.filter((t) => weight.has(t.key) && t.level > 0);
      return { p, hits, score: hits.reduce((a, t) => a + t.score * weight.get(t.key)!, 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name))
    .slice(0, limit)
    .map(({ p, hits }) => ({
      key: p.key, name: p.name, kind: p.kind, school: p.school, image: p.image,
      topics: hits.sort((a, b) => weight.get(b.key)! * b.score - weight.get(a.key)! * a.score).slice(0, 2).map((t) => ({ key: t.key, name: name.get(t.key) ?? t.key, level: t.level })),
    }));
}
