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

  const schools = live.map((s): SupportedSchool => {
    const id = byFg.get(s.id) ?? (s.legacyAirtableId ? byLegacy.get(s.legacyAirtableId) : undefined) ?? null;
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
