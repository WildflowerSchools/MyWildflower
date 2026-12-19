// The network directory from Field Guide (Dec 14 2026: one source of truth for people and schools before the live app
// opens). MyWildflower's directory pages and search keep reading their own tables, so they work as before; what changes
// is where the facts come from:
//
//   link     gives each directory person and school its Field Guide id, by its Airtable id (which is Field Guide's
//            legacy id), else, for a person, by any email one Field Guide person holds, and for a school by its exact
//            name (or a match staff confirmed). Nothing is linked twice.
//   refresh  copies the facts Field Guide keeps onto the linked rows: names, phone, school name, contacts, About,
//            status, opening and closing dates, classrooms. Only what changed since the last run, unless asked for all.
//   edits    a change to one of those facts in MyWildflower is sent to Field Guide (directory_fg_writes), so the next
//            refresh doesn't put the old value back. Names, middle name and phone go to Wildflower staff for review there.
//
// Not copied yet (each needs a decision on how MyWildflower's choices map to Field Guide's): email (MyWildflower signs
// people in by it), demographics, pronouns, photos, ages served, addresses, and who works where (school_relationships
// also decide who can open a school's pages, so they are not changed from here).
//
// Reads are GETs, so they work on staging too; staging refuses the edits' writes (see staging.ts), which then wait.

import { backgroundJobsAllowed } from "../../staging";
import { asSystem, type Q } from "../db";
import { FieldGuideError, fieldGuide, fieldGuideConfigured, fieldGuideJobReady } from "../fieldguide";

type FgPerson = {
  id: string; legacyAirtableId: string | null; firstName: string | null; middleName: string | null; lastName: string | null;
  preferredName: string | null; email: string | null; phone: string | null; archived: boolean; changedAt: string;
  /** false: no longer in Field Guide's directory (no live school role or support); comes back as id and flags only */
  inDirectory?: boolean;
};
type FgSchool = {
  id: string; legacyAirtableId: string | null; name: string | null; shortName: string | null; longName?: string | null; status: string | null;
  overallStatus: string | null; participation: string | null; website: string | null; phone: string | null; email: string | null;
  facebook: string | null; instagram: string | null; about: string | null; aboutSpanish: string | null; openedOn: string | null;
  closedOn: string | null; classroomCount: number | null; archived: boolean; changedAt: string;
};

/** Field Guide's school status in MyWildflower's words. A school that left the network reads "Disaffiliated". */
export function mwSchoolStatus(fg: Pick<FgSchool, "status">): string | null {
  switch (fg.status) {
    case "emerging": return "Emerging";
    case "open": case "closing": return "Open";
    case "paused": return "Paused";
    case "abandoned": return "Abandoned";
    case "permanently_closed": return "Closed";
    case "disaffiliated": return "Disaffiliated";
    default: return null;
  }
}

/** The MyWildflower columns each Field Guide fact is copied to. */
export function personColumns(p: FgPerson): Record<string, unknown> {
  return { first_name: p.firstName, middle_name: p.middleName, last_name: p.lastName, preferred_name: p.preferredName, phone: p.phone };
}
export function schoolColumns(s: FgSchool): Record<string, unknown> {
  const status = mwSchoolStatus(s);
  return {
    // MyWildflower shows the full name ("Capucine Montessori"); Field Guide's display name is the short one
    name: s.longName ?? s.name, short_name: s.shortName, website: s.website, phone: s.phone, email: s.email, facebook: s.facebook,
    instagram: s.instagram, about: s.about, about_es: s.aboutSpanish, opened_on: s.openedOn, closed_on: s.closedOn,
    num_classrooms: s.classroomCount, ...(status ? { status } : {}),
    // a school that left keeps its history in MyWildflower but no longer reads as affiliated
    ...(s.status === "disaffiliated" || s.participation === "former" ? { affiliated: false } : {}),
  };
}
/** Person fields that go to Field Guide's staff review rather than straight in (its guarded profile command). */
const PROFILE_FIELDS = new Set(["first_name", "middle_name", "last_name", "preferred_name", "phone"]);

async function allPages<T>(path: string, key: "people" | "schools", query: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  for (let i = 0; i < 200; i++) {
    const qs = new URLSearchParams({ ...query, limit: "500", ...(after ? { after } : {}) });
    const page: { next: string | null } & Record<string, T[]> = await fieldGuide("GET", `${path}?${qs}`);
    out.push(...page[key]);
    if (!page.next) return out;
    after = page.next;
  }
  throw new Error(`Field Guide's ${key} list did not end after 100,000 rows`);
}

async function legacyReady(q: Q): Promise<boolean> {
  const [r] = await q<{ ok: boolean }>(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'mywildflower'
    AND table_name = 'people' AND column_name = 'fg_person_id') AND EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'mywildflower' AND table_name = 'schools' AND column_name = 'fg_school_id') AS ok`);
  return r?.ok === true;
}

type Proposal = { id: number; name: string; fgId: string; fgName: string };
type Duplicate = { id: number; name: string; fgId: string; fgName: string; sameAsMyWildflowerId: number };
export interface LinkResult {
  dryRun: boolean;
  people: { alreadyLinked: number; byAirtableId: number; byEmail: number; byChoice: number; ambiguous: number; unmatched: number; takenByAnother: number;
    /** a Field Guide directory person with the same first and last name; linked only when chosen in personLinks */
    proposals: Proposal[];
    /** rows that are the same Field Guide person as another MyWildflower row: duplicates inside MyWildflower */
    duplicates: Duplicate[];
    /** MyWildflower id and name of each person Field Guide could not place, for staff to add or archive */
    unmatchedList: Array<{ id: number; name: string }> };
  schools: { alreadyLinked: number; byAirtableId: number; byName: number; byChoice: number; unmatched: number; takenByAnother: number;
    /** a likely Field Guide school for an unmatched one (the names start the same way); linked only when chosen in schoolLinks */
    proposals: Proposal[];
    duplicates: Duplicate[];
    unmatchedList: Array<{ id: number; name: string }> };
}

/** How names compare: case, accents, punctuation and extra spaces don't count. */
export function nameKey(v: string | null | undefined): string {
  return (v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** The Field Guide schools whose name starts like this one (or this one like theirs), keeping only the closest. */
function closestSchools(key: string, fgSchools: FgSchool[]): FgSchool[] {
  if (key.length < 4) return [];
  let best: FgSchool[] = []; let bestLen = 0;
  for (const f of fgSchools) {
    for (const k of [nameKey(f.name), nameKey(f.shortName), nameKey(f.longName ?? null)]) {
      if (!k || !(k.startsWith(key) || key.startsWith(k))) continue;
      const len = Math.min(k.length, key.length);
      if (len > bestLen) { best = [f]; bestLen = len; } else if (len === bestLen && !best.includes(f)) best.push(f);
    }
  }
  return best;
}

/**
 * Give each directory person and school its Field Guide id. With dryRun, only count what would be linked.
 * People: Field Guide's match (POST /directory/match) places each by Airtable id, else by an email any one Field Guide
 * person holds, primary or not. Schools: by Airtable id, else by a name that is exactly one Field Guide school's name or
 * short name. What is left gets a proposal where a name points to one Field Guide record (a person's same first and
 * last name; a school whose name starts the same way); a proposal is linked only when staff list it in personLinks or
 * schoolLinks (MyWildflower id to Field Guide id). A row whose Field Guide record another MyWildflower row already
 * holds is listed as a duplicate, and is not linked.
 */
export async function linkDirectory(opts: { dryRun?: boolean; schoolLinks?: Record<string, string>; personLinks?: Record<string, string> } = {}): Promise<LinkResult> {
  const dryRun = opts.dryRun !== false;
  const fgSchools = await allPages<FgSchool>("/directory/schools", "schools", {});
  const fgPeople = await allPages<FgPerson>("/directory/people", "people", {});
  const fgSchoolIds = new Set(fgSchools.map((s) => s.id));
  const fgPersonIds = new Set(fgPeople.map((p) => p.id));
  const schoolByLegacy = new Map(fgSchools.filter((s) => s.legacyAirtableId).map((s) => [s.legacyAirtableId!, s.id]));
  const byNameKey = new Map<string, Set<string>>();
  for (const s of fgSchools) for (const k of [nameKey(s.name), nameKey(s.shortName), nameKey(s.longName ?? null)]) if (k) byNameKey.set(k, new Set(Array.from(byNameKey.get(k) ?? []).concat(s.id)));
  const schoolName = new Map(fgSchools.map((s) => [s.id, s.name ?? s.shortName ?? s.id]));
  const personKey = (first: string | null | undefined, last: string | null | undefined) => `${nameKey(first)}|${nameKey(last)}`;
  const peopleByName = new Map<string, FgPerson[]>();
  for (const p of fgPeople) {
    for (const first of Array.from(new Set([p.firstName, p.preferredName].filter(Boolean)))) {
      const k = personKey(first, p.lastName);
      if (!peopleByName.get(k)?.includes(p)) peopleByName.set(k, [...(peopleByName.get(k) ?? []), p]);
    }
  }
  const personName = new Map(fgPeople.map((p) => [p.id, `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim()]));

  return asSystem(async (q) => {
    if (!(await legacyReady(q))) throw new Error("The directory's Field Guide link columns aren't in the database yet (sql/036).");
    const result: LinkResult = {
      dryRun,
      people: { alreadyLinked: 0, byAirtableId: 0, byEmail: 0, byChoice: 0, ambiguous: 0, unmatched: 0, takenByAnother: 0, proposals: [], duplicates: [], unmatchedList: [] },
      schools: { alreadyLinked: 0, byAirtableId: 0, byName: 0, byChoice: 0, unmatched: 0, takenByAnother: 0, proposals: [], duplicates: [], unmatchedList: [] },
    };

    // ---- people
    const people = await q<{ id: number; airtable_id: string | null; email: string | null; fg_person_id: string | null; first_name: string | null; last_name: string | null }>(
      `SELECT id, airtable_id, email, fg_person_id, first_name, last_name FROM mywildflower.people WHERE deleted_at IS NULL ORDER BY id`);
    const personHolder = new Map<string, number>();
    for (const p of people) if (p.fg_person_id) personHolder.set(p.fg_person_id, p.id);
    const toMatch = people.filter((p) => !p.fg_person_id);
    result.people.alreadyLinked = people.length - toMatch.length;
    const placed = new Map<string, { id: string | null; how: string }>();
    for (let i = 0; i < toMatch.length; i += 1000) {
      const batch = toMatch.slice(i, i + 1000).map((p) => ({ ref: String(p.id), ...(p.airtable_id ? { legacyAirtableId: p.airtable_id } : {}),
        ...(p.email?.trim() ? { email: p.email.trim() } : {}) }));
      const r = await fieldGuide<{ people: Array<{ ref: string; id: string | null; how: string }> }>("POST", "/directory/match", { body: { people: batch } });
      for (const m of r.people) placed.set(m.ref, m);
    }
    const leftPeople: typeof toMatch = [];
    for (const p of toMatch) {
      const label = `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim();
      const choice = opts.personLinks?.[String(p.id)];
      const m = choice && fgPersonIds.has(choice) ? { id: choice, how: "choice" } : placed.get(String(p.id));
      if (!m?.id) { if (m?.how === "ambiguous") result.people.ambiguous++; leftPeople.push(p); continue; }
      const holder = personHolder.get(m.id);
      if (holder !== undefined) {
        result.people.takenByAnother++;
        result.people.duplicates.push({ id: p.id, name: label, fgId: m.id, fgName: personName.get(m.id) ?? label, sameAsMyWildflowerId: holder });
        continue;
      }
      personHolder.set(m.id, p.id);
      if (m.how === "choice") result.people.byChoice++; else if (m.how === "airtable_id") result.people.byAirtableId++; else result.people.byEmail++;
      if (!dryRun) await q(`UPDATE mywildflower.people SET fg_person_id = $2 WHERE id = $1`, [p.id, m.id]);
    }
    for (const p of leftPeople) {
      const label = `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || "(no name)";
      result.people.unmatched++;
      result.people.unmatchedList.push({ id: p.id, name: label });
      const same = peopleByName.get(personKey(p.first_name, p.last_name)) ?? [];
      if (same.length !== 1 || !nameKey(p.first_name) || !nameKey(p.last_name)) continue;
      const fg = same[0]!; const holder = personHolder.get(fg.id);
      if (holder !== undefined) result.people.duplicates.push({ id: p.id, name: label, fgId: fg.id, fgName: personName.get(fg.id)!, sameAsMyWildflowerId: holder });
      else result.people.proposals.push({ id: p.id, name: label, fgId: fg.id, fgName: personName.get(fg.id)! });
    }

    // ---- schools
    const schools = await q<{ id: number; airtable_id: string | null; fg_school_id: string | null; name: string | null; short_name: string | null }>(
      `SELECT id, airtable_id, fg_school_id, name, short_name FROM mywildflower.schools WHERE deleted_at IS NULL ORDER BY id`);
    const schoolHolder = new Map<string, number>();
    for (const s of schools) if (s.fg_school_id) schoolHolder.set(s.fg_school_id, s.id);
    const leftSchools: typeof schools = [];
    for (const s of schools) {
      if (s.fg_school_id) { result.schools.alreadyLinked++; continue; }
      const label = s.name ?? s.short_name ?? String(s.id);
      let fgId: string | undefined; let how: "byAirtableId" | "byName" | "byChoice" | undefined;
      const choice = opts.schoolLinks?.[String(s.id)];
      if (choice && fgSchoolIds.has(choice)) { fgId = choice; how = "byChoice"; }
      else if (s.airtable_id && schoolByLegacy.has(s.airtable_id)) { fgId = schoolByLegacy.get(s.airtable_id); how = "byAirtableId"; }
      else {
        const exact = new Set([nameKey(s.name), nameKey(s.short_name)].filter(Boolean).flatMap((k) => Array.from(byNameKey.get(k) ?? [])));
        if (exact.size === 1) { fgId = Array.from(exact)[0]; how = "byName"; }
      }
      if (!fgId || !how) { leftSchools.push(s); continue; }
      const holder = schoolHolder.get(fgId);
      if (holder !== undefined) {
        result.schools.takenByAnother++;
        result.schools.duplicates.push({ id: s.id, name: label, fgId, fgName: schoolName.get(fgId) ?? label, sameAsMyWildflowerId: holder });
        continue;
      }
      schoolHolder.set(fgId, s.id);
      result.schools[how]++;
      if (!dryRun) await q(`UPDATE mywildflower.schools SET fg_school_id = $2 WHERE id = $1`, [s.id, fgId]);
    }
    for (const s of leftSchools) {
      const label = s.name ?? s.short_name ?? String(s.id);
      result.schools.unmatched++;
      result.schools.unmatchedList.push({ id: s.id, name: label });
      const close = closestSchools(nameKey(s.name ?? s.short_name), fgSchools);
      if (close.length !== 1) continue;
      const fg = close[0]!; const holder = schoolHolder.get(fg.id);
      if (holder !== undefined) result.schools.duplicates.push({ id: s.id, name: label, fgId: fg.id, fgName: schoolName.get(fg.id)!, sameAsMyWildflowerId: holder });
      else result.schools.proposals.push({ id: s.id, name: label, fgId: fg.id, fgName: schoolName.get(fg.id)! });
    }
    return result;
  });
}

export interface RefreshResult {
  dryRun: boolean; full: boolean;
  people: { fromFieldGuide: number; linked: number; changed: number; archivedInFieldGuide: number; heldForReview: number };
  schools: { fromFieldGuide: number; linked: number; changed: number; archivedInFieldGuide: number; heldForEdits: number };
  fieldsChanged: Record<string, number>;
  /**
   * Pronouns are not copied yet. Matt (Dec 14 2026) wants to see where the two disagree and confirm which wins, so a run
   * lists them: both set and different (conflicts), and set only in MyWildflower (count). Names go only to admins.
   */
  pronouns: { conflicts: Array<{ personId: string; name: string; myWildflower: string; fieldGuide: string }>; onlyInMyWildflower: number };
}

/** Pronouns written the same way on both sides: lower case, list items sorted, "she/her/hers" and "she/her" kept apart. */
const pronounWords = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : String(v).split(/[,;]/))
  .map((x) => String(x).trim().toLowerCase()).filter(Boolean).sort().join(", ");

const same = (a: unknown, b: unknown) => {
  const norm = (v: unknown) => (v === undefined || v === "" ? null : v instanceof Date ? v.toISOString().slice(0, 10) : v);
  return String(norm(a)) === String(norm(b));
};

/**
 * Copy Field Guide's facts onto the linked directory rows. Only rows whose values differ are written (with updated_at,
 * so caches see the change). With dryRun, only count. full ignores where the last run got to.
 */
export async function refreshDirectory(opts: { dryRun?: boolean; full?: boolean } = {}): Promise<RefreshResult> {
  const dryRun = opts.dryRun !== false, full = opts.full === true;
  const state = full ? [] : await asSystem((q) => q<{ kind: string; changed_since: Date | null; last_result: { heldIds?: unknown } | null }>(
    `SELECT kind, changed_since, last_result FROM directory_sync_state`));
  const since = Object.fromEntries(state.map((r) => [r.kind, r.changed_since ? r.changed_since.toISOString() : null])) as Record<string, string | null>;
  const fgPeople = await allPages<FgPerson>("/directory/people", "people", since.people ? { changedSince: since.people } : { includeArchived: "1" });
  const fgSchools = await allPages<FgSchool>("/directory/schools", "schools", since.schools ? { changedSince: since.schools } : { includeArchived: "1" });
  // A record the last run left alone (an edit was on its way, or in review) is read again by id, however long ago it
  // changed in Field Guide. Without this the run after the hold ends would not ask for it: its change is older than
  // where the last run got to, so Field Guide's value would never be copied.
  for (const [kind, list] of [["people", fgPeople], ["schools", fgSchools]] as const) {
    if (!since[kind]) continue;                       // everything was just read
    const have = new Set(list.map((r: { id: string }) => r.id));
    const again = heldIdsOf(state.find((r) => r.kind === kind)?.last_result).filter((id) => !have.has(id));
    for (let i = 0; i < again.length; i += 200) {
      const page = await fieldGuide<Record<string, Array<FgPerson & FgSchool>>>("GET", `/directory/${kind}?${new URLSearchParams({ ids: again.slice(i, i + 200).join(","), limit: "500" })}`);
      (list as Array<FgPerson | FgSchool>).push(...(page[kind] ?? []));
    }
  }
  const result: RefreshResult = {
    dryRun, full,
    people: { fromFieldGuide: fgPeople.length, linked: 0, changed: 0, archivedInFieldGuide: 0, heldForReview: 0 },
    schools: { fromFieldGuide: fgSchools.length, linked: 0, changed: 0, archivedInFieldGuide: 0, heldForEdits: 0 },
    fieldsChanged: {},
    pronouns: { conflicts: [], onlyInMyWildflower: 0 },
  };
  await asSystem(async (q) => {
    if (!(await legacyReady(q))) throw new Error("The directory's Field Guide link columns aren't in the database yet (sql/036).");
    // a person's edit that Field Guide doesn't have yet, or that its staff are reviewing (for up to 30 days). An edit
    // Field Guide saved straight away holds nothing: its value is already there.
    const held = new Set((await q<{ fg_id: string }>(`SELECT DISTINCT fg_id FROM directory_fg_writes
      WHERE kind = 'person_profile' AND failed_at IS NULL
        AND (written_at IS NULL OR (in_review_at IS NOT NULL AND created_at > now() - interval '30 days'))`)).map((r) => r.fg_id));
    const heldPeople: string[] = [], heldSchools: string[] = [];
    const rows = fgPeople.length ? await q<Record<string, any>>(`SELECT id, fg_person_id, first_name, middle_name, last_name, preferred_name, phone, pronouns, pronouns_other
      FROM mywildflower.people WHERE deleted_at IS NULL AND fg_person_id = ANY($1::uuid[])`, [fgPeople.map((p) => p.id)]) : [];
    const byFg = new Map(rows.map((r) => [r.fg_person_id, r]));
    for (const p of fgPeople) {
      const row = byFg.get(p.id);
      if (!row) continue;
      result.people.linked++;
      // archived, or no longer in the directory: nothing to copy (the record comes as id and flags only)
      if (p.archived || p.inDirectory === false) { result.people.archivedInFieldGuide++; continue; }
      const mine = pronounWords([row.pronouns, row.pronouns_other].filter(Boolean).join(", "));
      const theirs = pronounWords((p as FgPerson & { pronouns?: string[] | null }).pronouns);
      if (mine && !theirs) result.pronouns.onlyInMyWildflower++;
      else if (mine && theirs && mine !== theirs && result.pronouns.conflicts.length < 1000) {
        result.pronouns.conflicts.push({ personId: row.id, name: [row.first_name, row.last_name].filter(Boolean).join(" "), myWildflower: mine, fieldGuide: theirs });
      }
      if (held.has(p.id)) { result.people.heldForReview++; heldPeople.push(p.id); continue; }
      await apply(q, "people", row, personColumns(p), dryRun, result);
      if (!dryRun) await q(`UPDATE mywildflower.people SET fg_synced_at = now() WHERE id = $1`, [row.id]);
    }
    const srows = fgSchools.length ? await q<Record<string, any>>(`SELECT id, fg_school_id, name, short_name, website, phone, email, facebook,
      instagram, about, about_es, opened_on, closed_on, num_classrooms, status, affiliated
      FROM mywildflower.schools WHERE deleted_at IS NULL AND fg_school_id = ANY($1::uuid[])`, [fgSchools.map((s) => s.id)]) : [];
    const sByFg = new Map(srows.map((r) => [r.fg_school_id, r]));
    // a school edit Field Guide doesn't have yet: leave the school until it does, so the edit doesn't flip back
    const waitingSchools = new Set((await q<{ fg_id: string }>(`SELECT DISTINCT fg_id FROM directory_fg_writes
      WHERE kind = 'school' AND written_at IS NULL AND failed_at IS NULL`)).map((r) => r.fg_id));
    for (const s of fgSchools) {
      const row = sByFg.get(s.id);
      if (!row) continue;
      result.schools.linked++;
      if (s.archived) { result.schools.archivedInFieldGuide++; continue; }
      if (waitingSchools.has(s.id)) { result.schools.heldForEdits++; heldSchools.push(s.id); continue; }
      await apply(q, "schools", row, schoolColumns(s), dryRun, result);
      if (!dryRun) await q(`UPDATE mywildflower.schools SET fg_synced_at = now() WHERE id = $1`, [row.id]);
    }
    if (!dryRun) {
      const latest = (list: Array<{ changedAt: string }>) => list.reduce<string | null>((m, r) => (!m || r.changedAt > m ? r.changedAt : m), null);
      for (const [kind, list] of [["people", fgPeople], ["schools", fgSchools]] as const) {
        await q(`INSERT INTO directory_sync_state(kind, changed_since, last_run_at, last_result, last_error) VALUES($1, $2, now(), $3, NULL)
          ON CONFLICT (kind) DO UPDATE SET changed_since = coalesce(EXCLUDED.changed_since, directory_sync_state.changed_since),
            last_run_at = now(), last_result = EXCLUDED.last_result, last_error = NULL`,
          [kind, latest(list), JSON.stringify(kind === "people" ? { ...result.people, heldIds: heldPeople } : { ...result.schools, heldIds: heldSchools })]);
      }
    }
  });
  return result;
}

/** The Field Guide ids the last run left alone, as it recorded them (at most 2,000, so one bad row can't flood a run). */
function heldIdsOf(lastResult: { heldIds?: unknown } | null | undefined): string[] {
  const ids = Array.isArray(lastResult?.heldIds) ? lastResult!.heldIds : [];
  return ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 2000);
}

async function apply(q: Q, table: "people" | "schools", row: Record<string, any>, wanted: Record<string, unknown>, dryRun: boolean, result: RefreshResult) {
  const changed = Object.entries(wanted).filter(([col, v]) => !same(row[col], v));
  if (!changed.length) return;
  result[table].changed++;
  for (const [col] of changed) result.fieldsChanged[`${table}.${col}`] = (result.fieldsChanged[`${table}.${col}`] ?? 0) + 1;
  if (dryRun) return;
  const sets = changed.map(([col], i) => `"${col}" = $${i + 2}`);
  await q(`UPDATE mywildflower.${table} SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`, [row.id, ...changed.map(([, v]) => v)]);
}

// ---------------- edits on their way to Field Guide ----------------

const SCHOOL_FIELDS: Record<string, string> = {
  website: "website", phone: "phone", email: "email", facebook: "facebook", instagram: "instagram", about: "about", about_es: "aboutSpanish",
};
const PERSON_PROFILE_FIELDS: Record<string, string> = {
  first_name: "firstName", last_name: "lastName", middle_name: "middleName", preferred_name: "preferredName", phone: "phone",
};

/**
 * A directory person or school was just saved in MyWildflower. If it is linked to Field Guide and a fact Field Guide
 * keeps changed, queue that change and send it. Never throws: the MyWildflower save already happened.
 */
export async function directoryEdited(o: { table: "people" | "schools"; before: Record<string, any>; after: Record<string, any>; actingFor: string }) {
  try {
    const fgId = o.table === "people" ? o.after.fg_person_id : o.after.fg_school_id;
    if (!fgId || !o.actingFor) return;
    const fields = o.table === "people" ? PERSON_PROFILE_FIELDS : SCHOOL_FIELDS;
    const changes: Record<string, unknown> = {};
    for (const [col, key] of Object.entries(fields)) {
      if (col in o.after && !same(o.before[col], o.after[col])) changes[key] = o.after[col] == null || o.after[col] === "" ? null : String(o.after[col]);
    }
    if (!Object.keys(changes).length) return;
    const kind = o.table === "people" ? "person_profile" : "school";
    // lastName and firstName can't be cleared in Field Guide; leave those out rather than have the whole change refused
    if (kind === "person_profile") for (const k of ["firstName", "lastName"]) if (changes[k] === null) delete changes[k];
    if (!Object.keys(changes).length) return;
    await asSystem((q) => q(`INSERT INTO directory_fg_writes(kind, fg_id, changes, acting_for) VALUES($1, $2, $3, $4)`,
      [kind, fgId, JSON.stringify(changes), o.actingFor.trim().toLowerCase()]));
    void sendDirectoryEdits().catch((e) => console.error("directory edits to Field Guide failed:", e?.message ?? e));
  } catch (e: any) {
    console.error("directory edit not queued for Field Guide:", e?.message ?? e);
  }
}

const GIVE_UP_DAYS = 7;

/** Send waiting edits, oldest first. Returns how many Field Guide took. */
export async function sendDirectoryEdits(): Promise<number> {
  if (!(await fieldGuideJobReady())) return 0;
  // An edit Field Guide could not take is tried every run for its first 50 tries, then once an hour, and after
  // GIVE_UP_DAYS days it is marked failed so staff see it. Before, it stopped at 50 tries without being marked, and
  // went on holding its school out of the copy for good.
  await asSystem((q) => q(`UPDATE directory_fg_writes SET failed_at = now(), updated_at = now(),
      last_error = left('Not sent after ${GIVE_UP_DAYS} days of trying. Last answer: ' || coalesce(last_error, 'none'), 1000)
    WHERE written_at IS NULL AND failed_at IS NULL AND attempts >= 50 AND created_at < now() - interval '${GIVE_UP_DAYS} days'`));
  const waiting = await asSystem((q) => q<{ id: string; kind: string; fg_id: string; changes: Record<string, unknown>; acting_for: string }>(
    `SELECT id, kind, fg_id, changes, acting_for FROM directory_fg_writes WHERE written_at IS NULL AND failed_at IS NULL
      AND (attempts < 50 OR updated_at < now() - interval '1 hour') ORDER BY created_at LIMIT 100`));
  let sent = 0;
  for (const w of waiting) {
    try {
      let inReview = false;
      if (w.kind === "school") {
        await fieldGuide("PATCH", `/directory/schools/${w.fg_id}`, { body: w.changes, actingFor: w.acting_for, idempotencyKey: `mw-directory:${w.id}` });
      } else {
        const out = await fieldGuide<{ nameCorrection?: { status: string } | null; contactChange?: { status: string } | null }>("PATCH", `/people/${w.fg_id}`,
          { body: w.changes, actingFor: w.acting_for, idempotencyKey: `mw-directory:${w.id}` });
        // names, and middle name or phone, are separate review items in Field Guide
        // a person's own phone or middle name is saved in Field Guide straight away (contactChange "saved"); others wait for staff
        inReview = out?.nameCorrection?.status === "sent_for_review" || out?.contactChange?.status === "sent_for_review";
      }
      await asSystem((q) => q(`UPDATE directory_fg_writes SET attempts = attempts + 1, written_at = now(), in_review_at = CASE WHEN $2 THEN now() END,
        last_error = NULL, updated_at = now() WHERE id = $1`, [w.id, inReview]));
      sent++;
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 1000) : "Field Guide couldn't be reached.";
      // A refusal is final, except a 404 for the address itself: this Field Guide doesn't have the endpoint yet, so it waits.
      const routeMissing = e instanceof FieldGuideError && e.status === 404 && !/_not_found$/.test(e.code);
      const final = e instanceof FieldGuideError && !e.retryable && !routeMissing;
      await asSystem((q) => q(`UPDATE directory_fg_writes SET attempts = attempts + 1, last_error = $2, failed_at = CASE WHEN $3 THEN now() END,
        updated_at = now() WHERE id = $1`, [w.id, msg, final]));
    }
  }
  return sent;
}

let timer: NodeJS.Timeout | null = null;
let running = false;
let lastFullAt = 0;
/**
 * Every five minutes on the live app: send waiting edits, then copy what changed in Field Guide. The copy runs only once
 * an administrator has turned it on (DIRECTORY_FROM_FIELD_GUIDE=on), after checking a dry run. Once a day (and on the
 * first run after a start) the copy reads everything instead of only what changed, so anything an earlier run missed
 * is put right within a day.
 */
export function startDirectorySync(): void {
  if (timer || !fieldGuideConfigured() || !backgroundJobsAllowed()) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      try {
        await sendDirectoryEdits();
        if (process.env.DIRECTORY_FROM_FIELD_GUIDE === "on") {
          const full = Date.now() - lastFullAt > 24 * 60 * 60_000;
          await refreshDirectory({ dryRun: false, full });
          if (full) lastFullAt = Date.now();
        }
      } catch (e: any) {
        console.error("directory sync failed:", e?.message ?? e);
        await asSystem((q) => q(`UPDATE directory_sync_state SET last_error = $1, last_run_at = now()`, [String(e?.message ?? e).slice(0, 1000)])).catch(() => {});
      } finally { running = false; }
    })();
  }, 5 * 60_000);
  timer.unref?.();
}
