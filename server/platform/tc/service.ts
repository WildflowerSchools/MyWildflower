// Transparent Classroom (TC) for the schools that use it (Matt, Dec 14 2026: integrate with TC, don't replace it).
//
// A school links its TC school in School settings, with its own TC API token, or a MyWildflower administrator links
// it to Wildflower's network account. A sync then copies the least the Families section needs into the enrollment
// records: each current and incoming child (name, birthday, classroom, session, parents' names and emails) and recent
// online applications (with their TC state as the admissions stage). Everything else, academics included, is read
// from TC when a page asks and is not kept. TC stays the place to change those details.
//
// Who may do what: the school's own people sync and read (the writes run as them, under the enrollment rules in
// sql/016_enrollment.sql); the link with its token is read and written only by the server (sql/029).

import { asSystem, asUser, type Q } from "../db";
import { mustBeAtSchool, slugFrom, EnrollmentError, STAGE_LABEL, type Person, type Stage } from "../enrollment/service";
import { Tc, TcError, authenticate, eachLimited, networkTokenSet } from "./client";
import { canKeepTokens, open, seal } from "./crypto";

export { TcError };
const TC_WHO = "Transparent Classroom";

interface Link { school_key: string; tc_school_id: number; tc_school_name: string | null; token_enc: string | null; synced_at: string | null; sync_error: string | null; sync_counts: any }

async function readLink(schoolKey: string): Promise<Link | null> {
  return (await asSystem((q) => q<Link>("SELECT * FROM tc_links WHERE school_key = $1", [schoolKey])))[0] ?? null;
}
function clientFor(l: Link): Tc {
  if (l.token_enc) {
    const token = open(l.token_enc);
    if (!token) throw new TcError(409, "MyWildflower can no longer read this school's Transparent Classroom token. Paste it again in School settings.");
    return new Tc({ token });
  }
  return new Tc({ schoolId: Number(l.tc_school_id) });
}
async function atSchool(p: Person, schoolKey: string) { await asUser(p.userId, (q) => mustBeAtSchool(q, schoolKey)); }
async function isAdmin(p: Person) {
  return asUser(p.userId, async (q) => !!(await q<{ a: boolean }>("SELECT wf_is_feedback_admin() AS a"))[0]?.a);
}

/* ---------- the link ---------- */

export async function status(p: Person, schoolKey: string) {
  const usesTc = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    return (await q<{ u: boolean | null }>("SELECT uses_tc AS u FROM enrollment_settings WHERE school_key = $1", [schoolKey]))[0]?.u ?? null;
  });
  const l = await readLink(schoolKey);
  return {
    usesTc: l ? true : usesTc,
    connected: !!l,
    tcSchoolName: l?.tc_school_name ?? null,
    how: l ? (l.token_enc ? "school_token" : "wildflower") : null,
    syncedAt: l?.synced_at ?? null,
    syncError: l?.sync_error ?? null,
    counts: l?.sync_counts ?? null,
    canUseOwnToken: canKeepTokens(),
    wildflowerAccount: networkTokenSet(),
  };
}

/** Does the school use TC? Saying no also stops reading from it (the children already copied stay). */
export async function setUses(p: Person, schoolKey: string, b: any) {
  if (typeof b?.usesTc !== "boolean") throw new TcError(400, "Say yes or no.");
  await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    await q(`INSERT INTO enrollment_settings (school_key, slug, uses_tc) VALUES ($1, $2, $3)
      ON CONFLICT (school_key) DO UPDATE SET uses_tc = EXCLUDED.uses_tc, updated_at = now()`, [schoolKey, slugFrom(null), b.usesTc]);
  });
  if (!b.usesTc) await asSystem((q) => q("DELETE FROM tc_links WHERE school_key = $1", [schoolKey]));
  return status(p, schoolKey);
}

// Signing in to TC from here: a few tries per person, then a pause, so this can't be used to guess passwords.
const tries = new Map<string, number[]>();
function limitTries(userId: string) {
  const now = Date.now();
  const recent = (tries.get(userId) ?? []).filter((t) => now - t < 15 * 60_000);
  if (recent.length >= 5) throw new TcError(429, "Too many sign-in tries. Wait 15 minutes, or paste the API token instead.");
  recent.push(now); tries.set(userId, recent);
  if (tries.size > 5000) tries.clear();
}

/**
 * A school connects with its own TC access: either an API token it pastes, or a TC administrator's email and password,
 * which MyWildflower sends to TC once to get that person's API token. Only the token is kept (encrypted).
 */
export async function connectOwn(p: Person, schoolKey: string, b: any) {
  await atSchool(p, schoolKey);
  if (!canKeepTokens()) throw new TcError(503, "MyWildflower can't keep Transparent Classroom tokens yet. Ask Wildflower to connect your school.");
  let token = String(b?.token ?? "").trim();
  let signedInSchool: number | null = null;
  if (!token && (b?.email || b?.password)) {
    const email = String(b.email ?? "").trim(), password = String(b.password ?? "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) throw new TcError(400, "Enter the email you sign in to Transparent Classroom with.");
    if (!password || password.length > 200) throw new TcError(400, "Enter your Transparent Classroom password.");
    limitTries(p.userId);
    ({ token, schoolId: signedInSchool } = await authenticate(email, password));
  }
  if (!/^[A-Za-z0-9_\-]{10,200}$/.test(token)) throw new TcError(400, "Sign in with your Transparent Classroom email and password, or paste your school's API token.");
  const schools = await new Tc({ token }).get<any[]>("schools.json");
  const list = (Array.isArray(schools) ? schools : []).map((s) => ({ id: Number(s.id), name: String(s.name ?? "") })).filter((s) => s.id > 0);
  if (!list.length) throw new TcError(400, "That token doesn't open any Transparent Classroom school.");
  const pick = b?.tcSchoolId ? list.find((s) => s.id === Number(b.tcSchoolId))
    : list.length === 1 ? list[0] : list.find((s) => s.id === signedInSchool) ?? null;
  if (!pick) {
    if (b?.tcSchoolId) throw new TcError(400, "That token doesn't open the school you chose.");
    return { choose: list }; // several schools: ask which, then the same sign-in or token comes back with tcSchoolId
  }
  await asSystem((q) => q(`INSERT INTO tc_links (school_key, tc_school_id, tc_school_name, token_enc, linked_by)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (school_key) DO UPDATE SET tc_school_id = EXCLUDED.tc_school_id, tc_school_name = EXCLUDED.tc_school_name,
        token_enc = EXCLUDED.token_enc, linked_by = EXCLUDED.linked_by, linked_at = now(), sync_error = NULL`,
    [schoolKey, pick.id, pick.name.slice(0, 300), seal(token), p.email]));
  await asUser(p.userId, (q) => q(`INSERT INTO enrollment_settings (school_key, slug, uses_tc) VALUES ($1, $2, true)
    ON CONFLICT (school_key) DO UPDATE SET uses_tc = true, updated_at = now()`, [schoolKey, slugFrom(null)]));
  return status(p, schoolKey);
}

/** Stop reading from TC. The children already copied stay in the school's records. */
export async function disconnect(p: Person, schoolKey: string) {
  if (!(await isAdmin(p))) await atSchool(p, schoolKey);
  await asSystem((q) => q("DELETE FROM tc_links WHERE school_key = $1", [schoolKey]));
  return { ok: true };
}

/** Administrators: MyWildflower schools, which take admissions in TC, how each is linked, and the TC network's schools. */
export async function adminOverview(p: Person) {
  if (!(await isAdmin(p))) throw new TcError(403, "Only MyWildflower administrators link schools to Wildflower's Transparent Classroom account.");
  const schools = await asSystem(async (q) => {
    if (!(await q<{ t: string | null }>("SELECT to_regclass('mywildflower.schools')::text AS t"))[0]?.t) return [];
    return q(`SELECT s.external_identifier::text AS "schoolKey", s.name, e.admissions, l.tc_school_id AS "tcSchoolId", l.tc_school_name AS "tcSchoolName",
        (l.token_enc IS NOT NULL) AS "ownToken", l.synced_at AS "syncedAt", l.sync_error AS "syncError"
      FROM mywildflower.schools s
      LEFT JOIN enrollment_settings e ON e.school_key = s.external_identifier::text
      LEFT JOIN tc_links l ON l.school_key = s.external_identifier::text
      WHERE s.deleted_at IS NULL AND s.external_identifier IS NOT NULL ORDER BY s.name LIMIT 2000`);
  });
  let tcSchools: { id: number; name: string }[] = [];
  let tcError: string | null = null;
  if (networkTokenSet()) {
    try { tcSchools = (await new Tc({}).get<any[]>("schools.json")).map((s) => ({ id: Number(s.id), name: String(s.name ?? "") })); }
    catch (e: any) { tcError = e?.message ?? "Transparent Classroom couldn't be reached."; }
  }
  return { wildflowerAccount: networkTokenSet(), tcSchools, tcError, schools };
}

export async function adminLink(p: Person, schoolKey: string, b: any) {
  if (!(await isAdmin(p))) throw new TcError(403, "Only MyWildflower administrators link schools to Wildflower's Transparent Classroom account.");
  if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(schoolKey)) throw new TcError(400, "Unknown school.");
  if (!networkTokenSet()) throw new TcError(503, "Wildflower's Transparent Classroom account isn't connected yet (TC_API_TOKEN).");
  const id = Number(b?.tcSchoolId);
  const pick = (await new Tc({}).get<any[]>("schools.json")).find((s) => Number(s.id) === id);
  if (!pick) throw new TcError(400, "Choose one of the network's Transparent Classroom schools.");
  await asSystem((q) => q(`INSERT INTO tc_links (school_key, tc_school_id, tc_school_name, token_enc, linked_by) VALUES ($1, $2, $3, NULL, $4)
      ON CONFLICT (school_key) DO UPDATE SET tc_school_id = EXCLUDED.tc_school_id, tc_school_name = EXCLUDED.tc_school_name,
        token_enc = NULL, linked_by = EXCLUDED.linked_by, linked_at = now(), sync_error = NULL`,
    [schoolKey, id, String(pick.name ?? "").slice(0, 300), p.email]));
  return { ok: true };
}

/* ---------- sync ---------- */

/** "3-6" -> "3 to 6 years", "1.5-3" -> "18 months to 3 years": the age ranges the Families tabs read. */
export function levelRange(level: unknown): string | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*$/.exec(String(level ?? ""));
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  const part = (x: number) => (Number.isInteger(x) ? `${x}` : `${Math.round(x * 12)} months`);
  if (!Number.isInteger(b)) return `${Math.round(a * 12)} to ${Math.round(b * 12)} months`;
  return Number.isInteger(a) ? `${a} to ${b} years` : `${part(a)} to ${b} years`;
}
/** A session's school year label ("2026-27") from its start date (a session starting before July counts for the year before). */
export function yearLabel(start: unknown): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(String(start ?? ""));
  if (!m) return null;
  const y = Number(m[2]) >= 7 ? Number(m[1]) : Number(m[1]) - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
/** TC's application states to the admissions stages. */
export function stageFor(state: unknown): "applied" | "accepted" | "waitlist" | "enrolled" | "declined" | "withdrawn" {
  const s = String(state ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (s.includes("waitlist")) return "waitlist";
  if (s === "offered" || s === "approved") return "accepted";
  if (s === "accepted" || s === "enrolled") return "enrolled";
  if (s === "rejected" || s === "declined" || s === "denied") return "declined";
  if (s === "withdrawn" || s === "cancelled" || s === "canceled" || s === "deleted") return "withdrawn";
  return "applied";
}
/** An application's fields flattened ("Child Name": { first } -> "child_name.first"): schools' forms name the same
 *  fields "child_name" or "Child Name", so keys are matched in lower case with spaces as underscores. */
const flatFields = (o: any, pre = "", out: Record<string, unknown> = {}): Record<string, unknown> => {
  for (const [k, v] of Object.entries(o ?? {})) {
    const key = `${pre}${k.trim().toLowerCase().replace(/\s+/g, "_")}`;
    if (v && typeof v === "object" && !Array.isArray(v)) flatFields(v, `${key}.`, out); else out[key] = v;
  }
  return out;
};
const field = (f: any, key: string): string | null => {
  if (!f || typeof f !== "object") return null;
  const v = flatFields(f)[key];
  return v == null || typeof v === "object" ? null : String(v).trim() || null;
};
/** "M"/"F"/"male" -> "Male"/"Female"; anything else as given. */
export const genderOf = (v: unknown): string | null => {
  const t = String(v ?? "").trim();
  if (/^m(ale)?$/i.test(t)) return "Male";
  if (/^f(emale)?$/i.test(t)) return "Female";
  return t ? t.slice(0, 60) : null;
};
/** TC's own test records carry scrambled names ("KrarbGwQbCXJCElBbGPPXnD vGqHpRR..."): a long run of letters with
 *  capitals scattered inside it. Real names don't look like that, so those records aren't copied. */
export const looksScrambled = (name: string) => name.split(/\s+/).some((w) => /^[A-Za-z]{14,}$/.test(w) && (w.slice(1).match(/[A-Z]/g) ?? []).length >= 3);
const STAGE_RANK: Record<string, number> = { enrolled: 5, accepted: 4, waitlist: 3, applied: 2, declined: 1, withdrawn: 1 };
const nameOf = (first: unknown, last: unknown) => [first, last].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ") || null;
/** A date as YYYY-MM-DD, from TC's ISO dates or the M/D/YYYY its application forms use. */
export const dateOnly = (v: unknown) => {
  const t = String(v ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
};
const clip = (v: string | null, n: number) => (v == null ? null : v.slice(0, n));
const sameKid = (aName: string, aBday: string | null, bName: string, bBday: string | null) =>
  aName.trim().toLowerCase() === bName.trim().toLowerCase() && (aBday ?? "") === (bBday ?? "");

function guardianFrom(u: any) {
  if (!u) return {};
  const g: Record<string, string> = {};
  const n = nameOf(u.first_name, u.last_name); if (n) g.name = n.slice(0, 200);
  if (u.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email)) g.email = String(u.email).toLowerCase().slice(0, 320);
  return g;
}
function appGuardian(f: any, who: string) {
  const g: Record<string, string> = {};
  const n = nameOf(field(f, `${who}_name.first`) ?? field(f, `${who}_first_name`), field(f, `${who}_name.last`) ?? field(f, `${who}_last_name`)) ?? field(f, `${who}_name`);
  if (n) g.name = n.slice(0, 200);
  const e = field(f, `${who}_email`);
  if (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) g.email = e.toLowerCase().slice(0, 320);
  return g;
}

/** The application's first two parents or guardians, whichever way the form names them. */
function twoGuardians(f: any) {
  const found = ["mother", "parent1", "parent_1", "guardian1", "guardian_1", "parent", "father", "parent2", "parent_2", "guardian2", "guardian_2"].map((w) => appGuardian(f, w)).filter((g) => g.name || g.email);
  return { g1: found[0] ?? {}, g2: found[1] ?? {} };
}

const running = new Set<string>();

export async function sync(p: Person, schoolKey: string, today = new Date()) {
  await atSchool(p, schoolKey);
  const link = await readLink(schoolKey);
  if (!link) throw new TcError(409, "Connect Transparent Classroom in School settings first.");
  if (running.has(schoolKey)) throw new TcError(409, "A Transparent Classroom sync for this school is already running.");
  running.add(schoolKey);
  try {
    const counts = await syncWith(p, schoolKey, clientFor(link), today);
    await asSystem((q) => q("UPDATE tc_links SET synced_at = now(), sync_error = NULL, sync_counts = $2::jsonb WHERE school_key = $1", [schoolKey, JSON.stringify(counts)]));
    return { ok: true, counts };
  } catch (e: any) {
    const msg = e instanceof TcError || e instanceof EnrollmentError ? e.message : "Something went wrong while syncing.";
    if (!(e instanceof TcError || e instanceof EnrollmentError)) console.error("tc sync failed:", e?.message ?? e);
    await asSystem((q) => q("UPDATE tc_links SET sync_error = $2 WHERE school_key = $1", [schoolKey, msg.slice(0, 1000)]));
    throw e instanceof TcError || e instanceof EnrollmentError ? e : new TcError(500, msg);
  } finally { running.delete(schoolKey); }
}

async function syncWith(p: Person, schoolKey: string, tc: Tc, today: Date) {
  const todayStr = today.toISOString().slice(0, 10);
  const classrooms = new Map<number, { name: string; level: string | null; lessonSetId: number | null }>();
  for (const c of await tc.get<any[]>("classrooms.json", { show_inactive: true }).catch(() => tc.get<any[]>("classrooms.json")))
    classrooms.set(Number(c.id), { name: String(c.name ?? "Classroom"), level: c.level ?? null, lessonSetId: c.lesson_set_id ?? null });
  const programOf = (ids: unknown) => {
    for (const id of Array.isArray(ids) ? ids : []) {
      const c = classrooms.get(Number(id));
      if (c) { const r = levelRange(c.level); return { program: (r ? `${c.name}: ${r}` : c.name).slice(0, 200), classroom: c.name.slice(0, 200) }; }
    }
    return { program: null, classroom: null };
  };

  // Sessions: this year's (TC marks it current) and the next one that starts after today.
  const allSessions = await tc.get<any[]>("sessions.json");
  const sessions = allSessions.filter((s) => !s.inactive);
  const label = new Map<number, string | null>(allSessions.map((s) => [Number(s.id), yearLabel(s.start_date)]));
  const labelByName = new Map<string, string | null>(allSessions.map((s) => [String(s.name ?? "").trim().toLowerCase(), yearLabel(s.start_date)]));
  // An application names its session by id, or (forms that use labels) by the session's name, such as "2026-27".
  const sessionOf = (v: string | null) => {
    if (!v) return null;
    if (/^\d+$/.test(v)) return label.get(Number(v)) ?? null;
    return labelByName.get(v.toLowerCase()) ?? (/^\d{4}-\d{2}$/.test(v) ? v : null);
  };
  const current = sessions.filter((s) => s.current);
  const next = sessions.filter((s) => !s.current && String(s.start_date ?? "") > todayStr)
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))[0];
  const nowLabel = yearLabel(current[0]?.start_date) ?? yearLabel(todayStr);

  type Kid = { tcId: number; name: string; birthday: string | null; gender: string | null; language: string | null; parentIds: number[]; classroomIds: unknown; session: string | null };
  const kids = new Map<number, Kid>();
  // Every child id TC sent, kept or not: a child this sync leaves out (no name, a test-looking name) hasn't left.
  const seenInTc = new Set<number>();
  const addKids = async (sessionId: number | null, sessionLabel: string | null) => {
    const rows = await tc.all<any>("children.json", sessionId ? { session_id: sessionId } : { only_current: true });
    for (const c of rows) {
      const id = Number(c.id), name = nameOf(c.first_name, c.last_name);
      if (id) seenInTc.add(id);
      if (!id || !name || kids.has(id) || looksScrambled(name)) continue; // a child in this year's and next year's sessions counts for this year
      kids.set(id, { tcId: id, name: name.slice(0, 200), birthday: dateOnly(c.birth_date), gender: genderOf(c.gender),
        language: clip(c.dominant_language ? String(c.dominant_language) : null, 100), parentIds: (c.parent_ids ?? []).map(Number),
        classroomIds: c.classroom_ids, session: sessionLabel });
    }
    return rows.length;
  };
  let currentSeen = 0;
  if (current.length) for (const s of current) currentSeen += await addKids(Number(s.id), nowLabel);
  else currentSeen = await addKids(null, nowLabel);
  if (next) await addKids(Number(next.id), yearLabel(next.start_date));

  const parents = new Map<number, any>();
  for (const u of await tc.all<any>("users.json", { roles: ["parent"] })) parents.set(Number(u.id), u);

  // Online applications from the last 18 months, with their details (a few at a time).
  const since = new Date(today.getTime() - 548 * 86400_000).toISOString().slice(0, 10);
  const appList = (await tc.get<any[]>("online_applications.json", { created_at: since }).catch((e) => { if (e instanceof TcError && e.status === 404) return []; throw e; }))
    .filter((a) => a && Number(a.id)).slice(0, 400);
  const apps = (await eachLimited(appList, 4, async (a) => {
    const d = await tc.get<any>(`online_applications/${Number(a.id)}.json`).catch(() => null);
    const f = d?.fields ?? {};
    const name = nameOf(field(f, "child_name.first") ?? a.first_name, field(f, "child_name.last") ?? a.last_name);
    if (!name || looksScrambled(name)) return null;
    return {
      tcAppId: Number(a.id), name: name.slice(0, 200), stage: stageFor(d?.state ?? a.state), birthday: dateOnly(field(f, "child_birth_date")),
      gender: genderOf(field(f, "child_gender")), program: clip(field(f, "program"), 200), session: sessionOf(field(f, "session_id") ?? field(f, "session")),
      ...twoGuardians(f),
    };
  })).filter(Boolean) as { tcAppId: number; name: string; stage: string; birthday: string | null; gender: string | null; program: string | null; session: string | null; g1: any; g2: any }[];

  // A family can send one application per program: one child, one row. Keep the furthest-along application (the newest
  // when level), and remember the others so their rows from earlier syncs fold into it.
  const keyOf = (name: string, bday: string | null) => `${name.trim().toLowerCase()}|${bday ?? ""}`;
  const best = new Map<string, (typeof apps)[number]>();
  for (const a of apps) {
    const k = keyOf(a.name, a.birthday), b = best.get(k);
    if (!b || (STAGE_RANK[a.stage] ?? 0) > (STAGE_RANK[b.stage] ?? 0) || ((STAGE_RANK[a.stage] ?? 0) === (STAGE_RANK[b.stage] ?? 0) && a.tcAppId > b.tcAppId)) best.set(k, a);
  }
  const keptApps = Array.from(best.values());
  const extraApps = apps.filter((a) => best.get(keyOf(a.name, a.birthday)) !== a).map((a) => ({ id: a.tcAppId, keep: best.get(keyOf(a.name, a.birthday))!.tcAppId }));

  // A child TC made from an accepted application can sit in a classroom without being in a session yet: look in the
  // classrooms for those children only.
  const kidKeys = new Set(Array.from(kids.values()).map((k) => keyOf(k.name, k.birthday)));
  const waiting = new Map(keptApps.filter((a) => a.stage === "enrolled" && !kidKeys.has(keyOf(a.name, a.birthday))).map((a) => [keyOf(a.name, a.birthday), a]));
  if (waiting.size) {
    for (const cid of Array.from(classrooms.keys())) {
      const rows = await tc.all<any>("children.json", { classroom_id: cid }).catch(() => [] as any[]);
      for (const c of rows) {
        const id = Number(c.id), name = nameOf(c.first_name, c.last_name);
        if (id) seenInTc.add(id);
        if (!id || !name || kids.has(id)) continue;
        const a = waiting.get(keyOf(name, dateOnly(c.birth_date)));
        if (!a) continue;
        kids.set(id, { tcId: id, name: name.slice(0, 200), birthday: dateOnly(c.birth_date), gender: genderOf(c.gender),
          language: clip(c.dominant_language ? String(c.dominant_language) : null, 100), parentIds: (c.parent_ids ?? []).map(Number),
          classroomIds: c.classroom_ids ?? [cid], session: a.session ?? nowLabel });
      }
    }
  }

  // Write as the person syncing: the enrollment rules decide what they may change.
  const done = await asUser(p.userId, async (q) => {
    const rows = await q<{ id: string; tc_child_id: string | null; tc_application_id: string | null; child_name: string; birthday: string | null; stage: string; session: string | null }>(
      `SELECT id, tc_child_id, tc_application_id, child_name, birthday::text, stage, session FROM enrollment_children
        WHERE school_key = $1 AND (tc_child_id IS NOT NULL OR tc_application_id IS NOT NULL)`, [schoolKey]);
    const byChild = new Map(rows.filter((r) => r.tc_child_id).map((r) => [Number(r.tc_child_id), r]));
    const byApp = new Map(rows.filter((r) => r.tc_application_id).map((r) => [Number(r.tc_application_id), r]));
    const out = { students: 0, incoming: 0, applications: 0, added: 0, leftTc: 0, leftHeld: 0, removed: 0 };

    // Rows an earlier sync made for a second application of the same child: the kept application takes one over, and the
    // rest go, unless the school has added something to them (notes, forms, tuition).
    const gone: string[] = rows.filter((r) => !r.tc_child_id && looksScrambled(r.child_name)).map((r) => r.id); // TC's test records
    for (const x of extraApps) {
      const r = byApp.get(x.id);
      if (!r || r.tc_child_id) continue;
      if (!byApp.has(x.keep)) {
        await q("UPDATE enrollment_children SET tc_application_id = $2 WHERE id = $1", [r.id, x.keep]);
        byApp.delete(x.id); r.tc_application_id = String(x.keep); byApp.set(x.keep, r);
      } else gone.push(r.id);
    }
    const event = (id: string, kind: string, detail: string) =>
      q("INSERT INTO enrollment_events(child_id, by_email, kind, detail) VALUES ($1, $2, $3, $4)", [id, TC_WHO, kind, detail.slice(0, 4000)]);

    // Applications first, so a child TC made from an accepted application takes over that application's row.
    for (const a of keptApps) {
      out.applications++;
      let row = byApp.get(a.tcAppId);
      if (!row && a.stage === "enrolled") {
        row = rows.find((r) => r.tc_child_id && !r.tc_application_id && sameKid(r.child_name, r.birthday, a.name, a.birthday));
        if (row) { await q("UPDATE enrollment_children SET tc_application_id = $2 WHERE id = $1", [row.id, a.tcAppId]); row.tc_application_id = String(a.tcAppId); byApp.set(a.tcAppId, row); continue; }
      }
      if (row?.tc_child_id) continue; // the child's own record decides from here
      if (!row) {
        const id = (await q<{ id: string }>(`INSERT INTO enrollment_children (school_key, stage, came_from, tc_application_id, child_name, child_gender, birthday,
            session, program, guardian1, guardian2) VALUES ($1, $2, 'transparent_classroom', $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb) RETURNING id`,
          [schoolKey, a.stage === "enrolled" ? "accepted" : a.stage, a.tcAppId, a.name, a.gender, a.birthday, a.session, a.program, JSON.stringify(a.g1), JSON.stringify(a.g2)]))[0].id;
        await event(id, "created", "Application in Transparent Classroom");
        const r = { id, tc_child_id: null, tc_application_id: String(a.tcAppId), child_name: a.name, birthday: a.birthday, stage: a.stage === "enrolled" ? "accepted" : a.stage, session: a.session };
        rows.push(r); byApp.set(a.tcAppId, r); out.added++;
        continue;
      }
      const stage = a.stage === "enrolled" ? "accepted" : a.stage; // enrolled once TC makes the child
      await q(`UPDATE enrollment_children SET child_name = $2, child_gender = $3, birthday = $4, session = coalesce($5, session), program = coalesce($6, program),
          guardian1 = $7::jsonb, guardian2 = $8::jsonb, updated_at = now() WHERE id = $1`,
        [row.id, a.name, a.gender, a.birthday, a.session, a.program, JSON.stringify(a.g1), JSON.stringify(a.g2)]);
      if (row.stage !== stage) {
        await q("UPDATE enrollment_children SET stage = $2, stage_changed_at = now() WHERE id = $1", [row.id, stage]);
        await event(row.id, "stage", `${STAGE_LABEL[row.stage as Stage] ?? row.stage} → ${STAGE_LABEL[stage as Stage]} (in Transparent Classroom)`);
        row.stage = stage;
      }
    }

    for (const k of Array.from(kids.values())) {
      if (k.session === nowLabel) out.students++; else out.incoming++;
      const { program, classroom } = programOf(k.classroomIds);
      const [p1, p2] = k.parentIds.map((id: number) => parents.get(id)).filter(Boolean);
      let row = byChild.get(k.tcId)
        ?? rows.find((r) => !r.tc_child_id && r.tc_application_id && sameKid(r.child_name, r.birthday, k.name, k.birthday));
      if (!row) {
        const id = (await q<{ id: string }>(`INSERT INTO enrollment_children (school_key, stage, came_from, tc_child_id, child_name, child_gender, birthday,
            session, program, tc_classroom, guardian1, guardian2, home_language)
          VALUES ($1, 'enrolled', 'transparent_classroom', $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11) RETURNING id`,
          [schoolKey, k.tcId, k.name, k.gender, k.birthday, k.session, program, classroom, JSON.stringify(guardianFrom(p1)), JSON.stringify(guardianFrom(p2)), k.language]))[0].id;
        await event(id, "created", "From Transparent Classroom");
        out.added++;
        continue;
      }
      await q(`UPDATE enrollment_children SET tc_child_id = $2, child_name = $3, child_gender = $4, birthday = $5, session = $6, program = coalesce($7, program),
          tc_classroom = $8, guardian1 = $9::jsonb, guardian2 = $10::jsonb, home_language = coalesce($11, home_language), updated_at = now() WHERE id = $1`,
        [row.id, k.tcId, k.name, k.gender, k.birthday, k.session, program, classroom, JSON.stringify(guardianFrom(p1)), JSON.stringify(guardianFrom(p2)), k.language]);
      if (row.stage !== "enrolled") {
        await q("UPDATE enrollment_children SET stage = 'enrolled', stage_changed_at = now() WHERE id = $1", [row.id]);
        await event(row.id, "stage", `${STAGE_LABEL[row.stage as Stage] ?? row.stage} → Enrolled (in Transparent Classroom)`);
      }
      row.tc_child_id = String(k.tcId);
    }

    // A child TC listed this year who isn't in this year's class any more has left. Only when TC sent this year's class,
    // and never for a child TC did send but this sync left out. When most of the class would go at once, that is far
    // more likely a changed session or a short answer from TC than a real exodus: nobody is withdrawn, and the count
    // comes back so the school can look.
    if (currentSeen > 0) {
      const enrolledNow = rows.filter((r) => r.tc_child_id && r.stage === "enrolled" && r.session === nowLabel);
      const leaving = enrolledNow.filter((r) => !kids.has(Number(r.tc_child_id)) && !seenInTc.has(Number(r.tc_child_id)));
      if (leaving.length >= 4 && leaving.length * 2 > enrolledNow.length) out.leftHeld = leaving.length;
      else for (const r of leaving) {
        await q("UPDATE enrollment_children SET stage = 'withdrawn', stage_changed_at = now() WHERE id = $1", [r.id]);
        await event(r.id, "stage", "No longer in this year's class in Transparent Classroom");
        out.leftTc++;
      }
    }
    return { out, gone };
  });
  // The duplicate rows (the person syncing works at this school: checked above). Only rows TC made that nobody has added to.
  if (done.gone.length) {
    const removed = await asSystem((q) => q<{ id: string }>(`DELETE FROM enrollment_children c WHERE c.school_key = $1 AND c.id = ANY($2::uuid[])
        AND c.came_from = 'transparent_classroom' AND c.tc_child_id IS NULL AND coalesce(c.notes, '') = ''
        AND NOT EXISTS (SELECT 1 FROM enrollment_forms f WHERE f.child_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM enrollment_tuition t WHERE t.child_id = c.id) RETURNING c.id`, [schoolKey, done.gone]));
    done.out.removed = removed.length;
  }
  return done.out;
}

/* ---------- academics, read from TC each time ---------- */

const lessonSets = new Map<string, { at: number; names: Map<number, string> }>();
async function lessonNames(tc: Tc, key: string, setId: number): Promise<Map<number, string>> {
  const k = `${key}:${setId}`, hit = lessonSets.get(k);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.names;
  const names = new Map<number, string>();
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.id && n.name && (n.lesson_type !== undefined || !n.children)) names.set(Number(n.id), String(n.name));
    walk(n.children);
  };
  walk((await tc.get<any>(`lesson_sets/${setId}.json`).catch(() => null))?.children);
  lessonSets.set(k, { at: Date.now(), names });
  return names;
}
export const plainText = (html: unknown, max = 2000) => String(html ?? "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);

/** One child's recent observations, lessons and conference reports, straight from TC (nothing is kept). */
export async function academics(p: Person, childId: string, today = new Date()) {
  if (!/^[0-9a-f-]{36}$/i.test(childId)) throw new TcError(404, "Not found.");
  const row = (await asUser(p.userId, (q: Q) => q<{ school_key: string; tc_child_id: string | null }>(
    "SELECT school_key, tc_child_id FROM enrollment_children WHERE id = $1", [childId])))[0];
  if (!row) throw new TcError(404, "Not found.");
  if (!row.tc_child_id) return { inTc: false };
  const link = await readLink(row.school_key);
  if (!link) return { inTc: true, connected: false };
  const tc = clientFor(link), id = Number(row.tc_child_id);
  const day = (d: number) => new Date(today.getTime() - d * 86400_000).toISOString().slice(0, 10);
  const [child, activity, levels, reports] = await Promise.all([
    tc.get<any>(`children/${id}.json`).catch(() => null),
    tc.get<any[]>("activity.json", { child_id: id, date_start: day(90) }).catch(() => []),
    tc.get<any[]>("levels/by_date.json", { child_id: id, date_start: day(180), date_end: day(0) }).catch(() => []),
    tc.get<any[]>("conference_reports.json", { child_id: id, created_after: day(730) }).catch(() => []),
  ]);
  const names = new Map<number, string>();
  for (const cid of child?.classroom_ids ?? []) {
    const c = (await tc.get<any[]>("classrooms.json").catch(() => [])).find((x) => Number(x.id) === Number(cid));
    if (c?.lesson_set_id) (await lessonNames(tc, row.school_key, Number(c.lesson_set_id))).forEach((v, k) => names.set(k, v));
    break;
  }
  return {
    inTc: true, connected: true,
    observations: (Array.isArray(activity) ? activity : []).map((a) => ({ date: dateOnly(a.date) ?? dateOnly(a.created_at), text: plainText(a.text ?? a.html, 1500) }))
      .filter((a) => a.text).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 30),
    lessons: (Array.isArray(levels) ? levels : []).map((l) => ({ date: dateOnly(l.date), lesson: names.get(Number(l.lesson_id)) ?? `Lesson ${l.lesson_id}`, level: l.proficiency ?? null }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 60),
    conferences: (Array.isArray(reports) ? reports : []).map((r) => ({
      name: String(r.name ?? "Conference report").slice(0, 200),
      date: dateOnly((r.data ?? [])[0]?.created_at),
      sections: (Array.isArray(r.data) ? r.data : []).map((s: any) => ({ title: String(s.title ?? "").slice(0, 200), text: plainText(s.data, 4000) })).filter((s: any) => s.text).slice(0, 20),
    })).slice(0, 12),
    firstDay: dateOnly(child?.first_day), lastDay: dateOnly(child?.last_day),
  };
}
