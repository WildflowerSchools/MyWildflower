// "Your Schools": every school the signed-in person currently supports, by Field Guide's support assignments
// (Maggie Paulin and Matt Kramer, Dec 14 2026: Field Guide is the record of who supports which school; MyWildflower's own
// school_relationships are a spring 2026 copy nobody keeps up). Any status or stage, open schools included.
//
// Field Guide's API for MyWildflower (Field Guide repo: docs/mywildflower-board-api.md, "Network directory"):
//   POST /directory/match    which Field Guide person this is: by Airtable id (MyWildflower's airtable_id), else by an
//                            active, unshared email held by exactly one person. Skipped when the person is already linked
//                            (people.fg_person_id, where the directory link has run).
//   GET  /directory/people   the person's `supports`, each with `current`: started on or before today, not ended, end
//                            not unknown (Field Guide's rule everywhere).
//   GET  /directory/schools  those schools' name, status, stage, place and dates, and their Airtable id, which finds the
//                            school in MyWildflower (or schools.fg_school_id where linked) so it can link to its dashboard.
//
// Schools that started their journey in MyWildflower (SSJ::InviteSchool, workflow/create.ts) have neither id: they were
// never in Airtable, the directory link can't place them by name, and their MyWildflower name is a placeholder built
// from the partners' first names ("Lisa-Elizabeth-school") while Field Guide names them after their teacher leaders
// ("Lisa Newsome and Elizabeth Warwick"). Those are found among the person's own MyWildflower schools only (the ones in
// their menu, not yet linked to Field Guide), by the school's people's names or the placeholder's names appearing in
// Field Guide's name, and only where one school and one Field Guide school point at each other and at nothing else.

import type { Pool } from "pg";

export type FieldGuideCall = <T = any>(method: "GET" | "POST", path: string, opts?: { body?: unknown }) => Promise<T>;

interface FgSupport { id: string; schoolId: string; type: string | null; subType: string | null; startDate: string | null; endDate: string | null; isPrimary: boolean; current: boolean }
interface FgDirectoryPerson { id: string; archived?: boolean; inDirectory?: boolean; supports?: FgSupport[] }
interface FgDirectorySchool {
  id: string; legacyAirtableId: string | null; name: string | null; status: string | null; stage: string | null; archived?: boolean;
  city: string | null; state: string | null; openedOn: string | null; projectedOpenOn: string | null;
}

export interface SupportedSchool {
  /** MyWildflower's id for the school, or null when MyWildflower has no record of it yet. */
  id: string | null;
  fieldGuideId: string;
  name: string;
  /** Visioning, Planning, Startup, Open, Paused, Closing or Other: what the page groups by. */
  phase: string;
  status: string | null;
  stage: string | null;
  location: string | null;
  openedOn: string | null;
  projectedOpenOn: string | null;
  /** The school's dashboard in the site (a path), or null. */
  link: string | null;
  support: Array<{ type: string | null; subType: string | null; isPrimary: boolean; startDate: string | null }>;
}

export const PHASES = ["Visioning", "Planning", "Startup", "Open", "Paused", "Closing", "Other"] as const;

/** Field Guide's status and stage as one of the page's groups. */
export function phaseOf(status: string | null, stage: string | null): string {
  if (status === "emerging") return stage === "planning" ? "Planning" : stage === "startup" ? "Startup" : "Visioning";
  if (status === "open") return "Open";
  if (status === "paused") return "Paused";
  if (status === "closing") return "Closing";
  return "Other";
}

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** The Field Guide person this MyWildflower person is, or null when Field Guide has no one (or more than one) for them. */
async function fieldGuidePerson(pool: Pick<Pool, "query">, fg: FieldGuideCall, personId: number, email: string | null) {
  // to_jsonb: airtable_id and fg_person_id are read when the table has them, without failing where it doesn't.
  const { rows } = await pool.query(
    `SELECT to_jsonb(p) ->> 'fg_person_id' AS fg_person_id, to_jsonb(p) ->> 'airtable_id' AS airtable_id, p.email
       FROM people p WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [personId],
  );
  const me = rows[0];
  if (!me) return null;
  if (isUuid(me.fg_person_id)) return me.fg_person_id as string;
  const address = (email || me.email || "").trim().toLowerCase();
  const ask = { ref: "me", ...(me.airtable_id ? { legacyAirtableId: String(me.airtable_id) } : {}), ...(address ? { email: address } : {}) };
  if (!ask.legacyAirtableId && !ask.email) return null;
  const found = await fg<{ people: Array<{ ref: string; id: string | null }> }>("POST", "/directory/match", { body: { people: [ask], schools: [] } });
  const id = found.people?.find((p) => p.ref === "me")?.id;
  return isUuid(id) ? id : null;
}

/** How names compare: case, accents, punctuation and extra spaces don't count (as directory/sync.ts nameKey). */
export function nameKey(v: string | null | undefined): string {
  return (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
/** Words that say nothing about which school this is. */
const GENERIC = new Set(["school", "schools", "montessori", "the", "and", "emerging", "wildflower", "academy", "house", "children", "childrens"]);
/** The telling words of a name: no short words (state codes, "s"), numbers (ages, "3-6") or generic words. */
export function nameWords(v: string | null | undefined): string[] {
  return nameKey(v).split(" ").filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !GENERIC.has(w));
}

interface OwnSchool { ext: string; names: string[]; people: Array<{ first: string[]; last: string[] }> }

/**
 * How strongly a MyWildflower school and a Field Guide school look like the same school: the same name; each of the
 * school's current people whose first (or preferred) and last name are both in Field Guide's name; every telling word
 * of the MyWildflower name (a placeholder's partner first names) in Field Guide's name. 0 is no sign at all.
 */
export function nameScore(mw: OwnSchool, fgName: string | null): number {
  const key = nameKey(fgName);
  if (!key) return 0;
  const words = new Set(nameWords(fgName));
  let score = 0;
  if (mw.names.some((n) => nameKey(n) === key)) score += 100;
  for (const p of mw.people) if (p.last.length && p.last.every((w) => words.has(w)) && p.first.some((f) => words.has(f))) score += 10;
  const own = Array.from(new Set(mw.names.flatMap(nameWords)));
  if (own.length && own.every((w) => words.has(w))) score += 1;
  return score;
}

/**
 * Field Guide schools (by id) found among the person's own MyWildflower schools that aren't linked to Field Guide yet,
 * each to the MyWildflower external id. A pair counts only when each is the other's single best match.
 */
async function ownSchoolsByName(pool: Pick<Pool, "query">, personId: number, fgSchools: FgDirectorySchool[], taken: Set<string>) {
  const out = new Map<string, string>();
  const { rows } = await pool.query(
    `SELECT s.external_identifier, s.name, to_jsonb(s) ->> 'short_name' AS short_name,
            p.first_name, p.last_name, to_jsonb(p) ->> 'preferred_name' AS preferred_name
       FROM school_relationships mine
       JOIN schools s ON s.id = mine.school_id AND s.deleted_at IS NULL
       LEFT JOIN school_relationships sr ON sr.school_id = s.id AND sr.person_id <> mine.person_id AND sr.deleted_at IS NULL AND sr.end_date IS NULL
       LEFT JOIN people p ON p.id = sr.person_id AND p.deleted_at IS NULL
      WHERE mine.person_id = $1 AND mine.deleted_at IS NULL AND mine.end_date IS NULL
        AND to_jsonb(s) ->> 'fg_school_id' IS NULL
      ORDER BY s.id, sr.id`,
    [personId],
  );
  const own = new Map<string, OwnSchool>();
  for (const r of rows) {
    if (!r.external_identifier || taken.has(r.external_identifier)) continue;
    const school: OwnSchool = own.get(r.external_identifier) ?? { ext: r.external_identifier, names: [r.name, r.short_name].filter(Boolean), people: [] };
    own.set(r.external_identifier, school);
    const last = nameWords(r.last_name);
    const first = [r.first_name, r.preferred_name].flatMap(nameWords);
    if (last.length && first.length) school.people.push({ first, last });
  }
  if (!own.size) return out;

  const scores = fgSchools.map((f) => Array.from(own.values()).map((c) => nameScore(c, f.name)));
  const ownList = Array.from(own.values());
  // the single best of a list, or -1 when nothing scores or the best is tied
  const single = (xs: number[]) => {
    const top = Math.max(0, ...xs);
    return top > 0 && xs.filter((x) => x === top).length === 1 ? xs.indexOf(top) : -1;
  };
  fgSchools.forEach((f, i) => {
    const j = single(scores[i]!);
    if (j < 0 || single(scores.map((row) => row[j]!)) !== i) return;
    out.set(f.id, ownList[j]!.ext);
  });
  return out;
}

export async function supportedSchools(
  deps: { pool: Pick<Pool, "query">; fieldGuide: FieldGuideCall },
  me: { personId: number | null; email: string | null },
): Promise<{ inFieldGuide: boolean; schools: SupportedSchool[] }> {
  if (me.personId == null) return { inFieldGuide: false, schools: [] };
  const fgPersonId = await fieldGuidePerson(deps.pool, deps.fieldGuide, me.personId, me.email);
  if (!fgPersonId) return { inFieldGuide: false, schools: [] };

  const { people } = await deps.fieldGuide<{ people: FgDirectoryPerson[] }>("GET", `/directory/people?ids=${fgPersonId}`);
  const person = people?.find((p) => p.id === fgPersonId);
  const current = (person?.supports ?? []).filter((s) => s.current && isUuid(s.schoolId));
  if (!current.length) return { inFieldGuide: true, schools: [] };

  const schoolIds = Array.from(new Set(current.map((s) => s.schoolId))).slice(0, 500);
  const { schools: fgSchools } = await deps.fieldGuide<{ schools: FgDirectorySchool[] }>(
    "GET", `/directory/schools?ids=${schoolIds.join(",")}&limit=500`,
  );
  const live = (fgSchools ?? []).filter((s) => !s.archived);

  // The same schools in MyWildflower: linked by Field Guide id where the directory link has run, else by Airtable id.
  const legacy = live.map((s) => s.legacyAirtableId).filter((v): v is string => !!v);
  const { rows } = await deps.pool.query(
    `SELECT s.external_identifier, to_jsonb(s) ->> 'fg_school_id' AS fg_school_id, to_jsonb(s) ->> 'airtable_id' AS airtable_id
       FROM schools s
      WHERE s.deleted_at IS NULL AND (to_jsonb(s) ->> 'fg_school_id' = ANY($1::text[]) OR to_jsonb(s) ->> 'airtable_id' = ANY($2::text[]))
      ORDER BY s.id`,
    [live.map((s) => s.id), legacy],
  );
  const byFg = new Map<string, string>();
  const byLegacy = new Map<string, string>();
  for (const r of rows) {
    if (r.fg_school_id && !byFg.has(r.fg_school_id)) byFg.set(r.fg_school_id, r.external_identifier);
    if (r.airtable_id && !byLegacy.has(r.airtable_id)) byLegacy.set(r.airtable_id, r.external_identifier);
  }

  const linked = new Map<string, string>();
  for (const s of live) {
    const id = byFg.get(s.id) ?? (s.legacyAirtableId ? byLegacy.get(s.legacyAirtableId) : undefined);
    if (id) linked.set(s.id, id);
  }
  const unlinked = live.filter((s) => !linked.has(s.id));
  if (unlinked.length) {
    const taken = new Set(linked.values());
    const found = await ownSchoolsByName(deps.pool, me.personId, unlinked, taken);
    found.forEach((id, fgId) => linked.set(fgId, id));
  }

  const schools = live.map((s): SupportedSchool => {
    const id = linked.get(s.id) ?? null;
    return {
      id,
      fieldGuideId: s.id,
      name: s.name ?? "Unnamed school",
      phase: phaseOf(s.status, s.stage),
      status: s.status,
      stage: s.stage,
      location: [s.city, s.state].filter(Boolean).join(", ") || null,
      openedOn: s.openedOn,
      projectedOpenOn: s.projectedOpenOn,
      link: id ? `/school/${id}` : null,
      support: current
        .filter((a) => a.schoolId === s.id)
        .map((a) => ({ type: a.type, subType: a.subType, isPrimary: !!a.isPrimary, startDate: a.startDate })),
    };
  });
  schools.sort((a, b) => PHASES.indexOf(a.phase as any) - PHASES.indexOf(b.phase as any) || a.name.localeCompare(b.name));
  return { inFieldGuide: true, schools };
}
