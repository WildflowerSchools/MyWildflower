// Enrollment for schools that don't use Transparent Classroom for admissions. Same steps as the TC workflow
// Wildflower built with teacher leaders: inquiry, visit, application, accepted or waitlisted, enrollment forms,
// enrolled. The school's own people do everything here as themselves (RLS in sql/016_enrollment.sql); a family's
// application comes in through the public page and is written by the server after it is checked.

import { waitingOn } from "../filings/service";
import { randomBytes } from "node:crypto";
import { asSystem, asUser, type Q } from "../db";
import { escapeHtml, sendMail } from "../mail";

export const STAGES = ["inquiry", "visit", "applied", "accepted", "waitlist", "enrolled", "declined", "withdrawn"] as const;
export const STAGE_LABEL: Record<Stage, string> = {
  inquiry: "Inquiry", visit: "Visit", applied: "Applied", accepted: "Accepted", waitlist: "Waitlist",
  enrolled: "Enrolled", declined: "Declined", withdrawn: "Withdrawn",
};
export const FORMS = ["enrollment_agreement", "tuition_setup", "media_release", "emergency_contacts", "authorized_pickups", "health_immunizations", "before_after_care"] as const;
export const FORM_LABEL: Record<FormKey, string> = {
  enrollment_agreement: "Enrollment agreement", tuition_setup: "Tuition payment set up", media_release: "Photo and media release",
  emergency_contacts: "Emergency contacts", authorized_pickups: "Authorized pickups", health_immunizations: "Health form and immunizations",
  before_after_care: "Before and aftercare agreement",
};
export const LANGUAGES = ["English", "Spanish", "Arabic", "Amharic", "Bengali", "Burmese", "Cantonese", "French", "Haitian Creole", "Hindi", "Hmong", "Karen", "Korean", "Mandarin", "Navajo", "Portuguese", "Russian", "Somali", "Swahili", "Tagalog", "Vietnamese", "Other"];
export const RACE_ETHNICITY = ["African-American, Afro-Caribbean or Black", "Native American or Alaska Native", "Asian-American", "Hispanic, Latinx, or Spanish Origin", "Middle Eastern or North African", "Native Hawaiian or Other Pacific Islander", "White", "Other"];
export const NON_DISCRIMINATION = "Our school admits students of any race, color, national and ethnic origin to all the rights, privileges, programs, and activities generally accorded or made available to students at the school. It does not discriminate on the basis of race, color, national and ethnic origin in administration of its educational policies, admissions policies, scholarship and loan programs, and athletic and other school-administered programs.";

export type Stage = (typeof STAGES)[number];
export type FormKey = (typeof FORMS)[number];
export type Person = { userId: string; email: string };

export class EnrollmentError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const text = (v: unknown, max: number): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (s.length > max) throw new EnrollmentError(400, `Please keep that under ${max} characters.`);
  return s;
};
const day = (v: unknown): string | null => {
  const s = text(v, 10);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new EnrollmentError(400, "Use a date like 2027-09-01.");
  return s;
};
const email = (v: unknown, required = false): string | null => {
  const s = text(v, 320);
  if (!s) { if (required) throw new EnrollmentError(400, "An email address is needed."); return null; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new EnrollmentError(400, "That email address doesn't look right.");
  return s.toLowerCase();
};
function guardian(v: any, required: boolean) {
  const g = v && typeof v === "object" ? v : {};
  const out = {
    name: text(g.name, 200), email: email(g.email, required), phone: text(g.phone, 40), address: text(g.address, 400),
    pronouns: text(g.pronouns, 60), relationship: text(g.relationship, 60),
  };
  if (required && !out.name) throw new EnrollmentError(400, "Please give the main parent or guardian's name.");
  return Object.fromEntries(Object.entries(out).filter(([, x]) => x != null));
}
/** How likely a child is to re-enroll: 0, 25, 50, 75 or 100 percent, or null (not set). */
const reenroll = (v: unknown): number | null => {
  if (v === null || v === "") return null;
  const n = Number(v);
  if (![0, 25, 50, 75, 100].includes(n)) throw new EnrollmentError(400, "Choose 0%, 25%, 50%, 75% or 100%.");
  return n;
};
const list = (v: unknown, allowed: string[]) => (Array.isArray(v) ? v.map(String).filter((x) => allowed.includes(x)) : []);
const strList = (v: unknown, max = 20) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, max).map((x) => x.slice(0, 200)) : []);

function childFields(b: any, opts: { requireGuardian: boolean }) {
  const name = text(b.childName, 200);
  if (!name) throw new EnrollmentError(400, "Please give the child's name.");
  return {
    child_name: name, child_pronouns: text(b.childPronouns, 60), child_gender: text(b.childGender, 60), birthday: day(b.birthday),
    session: text(b.session, 100), program: text(b.program, 200),
    guardian1: guardian(b.guardian1, opts.requireGuardian), guardian2: guardian(b.guardian2, false),
    home_language: text(b.homeLanguage, 100), race_ethnicity: list(b.raceEthnicity, RACE_ETHNICITY), heard_from: text(b.heardFrom, 300),
  };
}

const CHILD = `id, school_key AS "schoolKey", stage, child_name AS "childName", child_pronouns AS "childPronouns", child_gender AS "childGender",
  birthday::text, session, program, guardian1, guardian2, home_language AS "homeLanguage", race_ethnicity AS "raceEthnicity",
  heard_from AS "heardFrom", visit_on::text AS "visitOn", start_on::text AS "startOn", notes, came_from AS "cameFrom",
  reenroll_pct AS "reenrollPct", stage_changed_at AS "stageChangedAt", created_at AS "createdAt",
  (tc_child_id IS NOT NULL OR tc_application_id IS NOT NULL) AS "fromTc", tc_classroom AS "tcClassroom"`;
const SETTINGS = `school_key AS "schoolKey", school_name AS "schoolName", slug, accepting, sessions, programs, intro,
  notify_email AS "notifyEmail", ask_equity AS "askEquity", charter, admissions, admissions_other AS "admissionsOther",
  after_submit_url AS "afterSubmitUrl", uses_tc AS "usesTc", stage_weights AS "stageWeights", billing, form_docs AS "formDocs", updated_at AS "updatedAt"`;

export async function mustBeAtSchool(q: Q, schoolKey: string) {
  const ok = await q<{ ok: boolean }>("SELECT $1 IN (SELECT wf_my_school_keys()) AS ok", [schoolKey]);
  if (!ok[0]?.ok) throw new EnrollmentError(403, "Only people at this school can see its enrollment.");
}

export async function getBoard(p: Person, schoolKey: string) {
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const settings = (await q(`SELECT ${SETTINGS} FROM enrollment_settings WHERE school_key = $1`, [schoolKey]))[0] ?? null;
    const children = await q(`SELECT c.id, c.stage, c.child_name AS "childName", c.birthday::text, c.program, c.session,
        c.guardian1->>'name' AS "guardianName", c.guardian1->>'email' AS "guardianEmail", c.guardian2->>'name' AS "guardian2Name", c.came_from AS "cameFrom", (c.tc_child_id IS NOT NULL OR c.tc_application_id IS NOT NULL) AS "fromTc", c.tc_classroom AS "tcClassroom", c.reenroll_pct AS "reenrollPct", c.visit_on::text AS "visitOn", c.stage_changed_at AS "stageChangedAt",
        (SELECT count(*)::int FROM enrollment_forms f WHERE f.child_id = c.id AND f.status IN ('received', 'not_needed')) AS "formsDone",
        (SELECT count(*)::int FROM enrollment_forms f WHERE f.child_id = c.id) AS "formsTotal"
      FROM enrollment_children c WHERE c.school_key = $1 ORDER BY c.stage_changed_at DESC LIMIT 1000`, [schoolKey]);
    return { settings, children, stages: STAGES.map((k) => ({ key: k, label: STAGE_LABEL[k] })) };
  });
}

export const slugFrom = (name: string | null) =>
  `${(name ?? "school").toLowerCase().replace(/^wildflower\s+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "school"}-${randomBytes(3).toString("hex")}`;

const ADMISSIONS = ["transparent_classroom", "mywildflower", "other"];

export async function saveSettings(p: Person, schoolKey: string, b: any) {
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const name = text(b.schoolName, 300);
    const admissions = b.admissions == null || b.admissions === "" ? null : String(b.admissions);
    if (admissions !== null && !ADMISSIONS.includes(admissions)) throw new EnrollmentError(400, "Choose Transparent Classroom, MyWildflower or another system.");
    const after = text(b.afterSubmitUrl, 1000);
    if (after && !/^https:\/\/\S{3,}$/.test(after)) throw new EnrollmentError(400, "The page after applying needs a full web address starting with https://");
    const row = await q(`INSERT INTO enrollment_settings(school_key, school_name, slug, accepting, sessions, programs, intro, notify_email, ask_equity, charter,
          admissions, admissions_other, after_submit_url, uses_tc)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, CASE WHEN $11 = 'transparent_classroom' THEN true END)
        ON CONFLICT (school_key) DO UPDATE SET school_name = coalesce(EXCLUDED.school_name, enrollment_settings.school_name),
          accepting = EXCLUDED.accepting, sessions = EXCLUDED.sessions, programs = EXCLUDED.programs, intro = EXCLUDED.intro,
          notify_email = EXCLUDED.notify_email, ask_equity = EXCLUDED.ask_equity, charter = EXCLUDED.charter,
          admissions = EXCLUDED.admissions, admissions_other = EXCLUDED.admissions_other, after_submit_url = EXCLUDED.after_submit_url,
          uses_tc = CASE WHEN EXCLUDED.admissions = 'transparent_classroom' THEN true ELSE enrollment_settings.uses_tc END,
          updated_at = now()
        RETURNING ${SETTINGS}`,
      [schoolKey, name, slugFrom(name), admissions === null || admissions === "mywildflower" ? Boolean(b.accepting) : false, strList(b.sessions), strList(b.programs),
       text(b.intro, 4000), email(b.notifyEmail), b.askEquity !== false, Boolean(b.charter),
       admissions, admissions === "other" ? text(b.admissionsOther, 200) : null, after || null]);
    return row[0];
  });
}

/** The stages that count toward next year's class, and how much each counts by default (percent). */
export const DEFAULT_WEIGHTS: Record<string, number> = { inquiry: 10, visit: 25, applied: 50, accepted: 80, waitlist: 20 };

/** How much each admissions stage counts toward next year's projected class (whole percents, 0 to 100). */
export async function saveWeights(p: Person, schoolKey: string, b: any) {
  const w: Record<string, number> = {};
  for (const k of Object.keys(DEFAULT_WEIGHTS)) {
    const v = b?.[k] === undefined ? DEFAULT_WEIGHTS[k] : Number(b[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100) throw new EnrollmentError(400, "Each stage's weight is a percent from 0 to 100.");
    w[k] = Math.round(v);
  }
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const row = await q(`INSERT INTO enrollment_settings(school_key, slug, stage_weights) VALUES ($1, $2, $3::jsonb)
        ON CONFLICT (school_key) DO UPDATE SET stage_weights = EXCLUDED.stage_weights, updated_at = now()
        RETURNING ${SETTINGS}`, [schoolKey, slugFrom(null), JSON.stringify(w)]);
    return row[0];
  });
}

/** A startup school accepts or enrolls families only once its child care license is in hand (Matt, Dec 14 2026). */
async function mustBeLicensed(p: Person, schoolKey: string, stage: string) {
  if (stage !== "accepted" && stage !== "enrolled") return;
  const { wait } = await waitingOn(p, schoolKey, "enrollment");
  if (wait) throw new EnrollmentError(409, `Not yet: ${wait.text}`);
}

export async function addChild(p: Person, schoolKey: string, b: any) {
  const f = childFields(b, { requireGuardian: false });
  const stage = STAGES.includes(b.stage) ? (b.stage as Stage) : "inquiry";
  await mustBeLicensed(p, schoolKey, stage);
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const c = (await q<{ id: string }>(`INSERT INTO enrollment_children(school_key, stage, child_name, child_pronouns, child_gender, birthday, session, program,
        guardian1, guardian2, home_language, race_ethnicity, heard_from, visit_on, start_on, notes, reenroll_pct)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
      [schoolKey, stage, f.child_name, f.child_pronouns, f.child_gender, f.birthday, f.session, f.program, JSON.stringify(f.guardian1),
       JSON.stringify(f.guardian2), f.home_language, f.race_ethnicity, f.heard_from, day(b.visitOn), day(b.startOn), text(b.notes, 20000),
       b.reenrollPct === undefined ? null : reenroll(b.reenrollPct)]))[0];
    await q("INSERT INTO enrollment_events(child_id, by_email, kind, detail) VALUES ($1, $2, 'created', $3)", [c.id, p.email, `Added as ${STAGE_LABEL[stage]}`]);
    if (stage === "accepted" || stage === "enrolled") await ensureForms(q, c.id);
    return { id: c.id };
  });
}

async function ensureForms(q: Q, childId: string) {
  await q(`INSERT INTO enrollment_forms(child_id, form_key) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`, [childId, FORMS as unknown as string[]]);
}

export async function getChild(p: Person, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new EnrollmentError(404, "Not found.");
  return asUser(p.userId, async (q) => {
    const child = (await q(`SELECT ${CHILD} FROM enrollment_children WHERE id = $1`, [id]))[0];
    if (!child) throw new EnrollmentError(404, "Not found.");
    const forms = await q<{ formKey: FormKey; status: string; updatedAt: string }>(`SELECT form_key AS "formKey", status, updated_at AS "updatedAt"
      FROM enrollment_forms WHERE child_id = $1`, [id]);
    const events = await q(`SELECT at, by_email AS "byEmail", kind, detail FROM enrollment_events WHERE child_id = $1 ORDER BY at DESC LIMIT 200`, [id]);
    return {
      child, events,
      forms: forms.sort((a, b) => FORMS.indexOf(a.formKey) - FORMS.indexOf(b.formKey)).map((f) => ({ ...f, label: FORM_LABEL[f.formKey] })),
    };
  });
}

const TC_OWNED = ["stage", "childName", "childGender", "birthday", "session", "program", "guardian1", "guardian2"];

export async function updateChild(p: Person, id: string, b: any) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new EnrollmentError(404, "Not found.");
  return asUser(p.userId, async (q) => {
    const before = (await q<{ stage: Stage; tc: boolean; schoolKey: string }>(
      `SELECT stage, (tc_child_id IS NOT NULL OR tc_application_id IS NOT NULL) AS tc, school_key AS "schoolKey" FROM enrollment_children WHERE id = $1`, [id]))[0];
    if (!before) throw new EnrollmentError(404, "Not found.");
    if (b.stage !== undefined && b.stage !== before.stage) await mustBeLicensed(p, before.schoolKey, b.stage);
    // Transparent Classroom owns these for its children and applications (tc/service.ts copies them on each sync).
    if (before.tc && TC_OWNED.some((k) => b[k] !== undefined))
      throw new EnrollmentError(409, "This child's details come from Transparent Classroom. Change them there, then sync.");
    const sets: string[] = [], vals: unknown[] = [];
    const set = (col: string, v: unknown, cast = "") => { vals.push(v); sets.push(`${col} = $${vals.length}${cast}`); };
    if (b.stage !== undefined) {
      if (!STAGES.includes(b.stage)) throw new EnrollmentError(400, "Unknown stage.");
      if (b.stage !== before.stage) { set("stage", b.stage); sets.push("stage_changed_at = now()"); }
    }
    if (b.childName !== undefined || b.guardian1 !== undefined) {
      const f = childFields({ childName: b.childName, ...b }, { requireGuardian: false });
      if (b.childName !== undefined) set("child_name", f.child_name);
      for (const [k, col] of [["childPronouns", "child_pronouns"], ["childGender", "child_gender"], ["birthday", "birthday"], ["session", "session"],
        ["program", "program"], ["homeLanguage", "home_language"], ["heardFrom", "heard_from"]] as const) if (b[k] !== undefined) set(col, (f as any)[col]);
      if (b.guardian1 !== undefined) set("guardian1", JSON.stringify(f.guardian1), "::jsonb");
      if (b.guardian2 !== undefined) set("guardian2", JSON.stringify(f.guardian2), "::jsonb");
    }
    if (b.visitOn !== undefined) set("visit_on", day(b.visitOn));
    if (b.startOn !== undefined) set("start_on", day(b.startOn));
    if (b.notes !== undefined) set("notes", text(b.notes, 20000));
    if (b.reenrollPct !== undefined) set("reenroll_pct", reenroll(b.reenrollPct));
    if (sets.length) {
      vals.push(id);
      await q(`UPDATE enrollment_children SET ${sets.join(", ")}, updated_at = now() WHERE id = $${vals.length}`, vals);
    }
    if (b.stage !== undefined && b.stage !== before.stage) {
      await q("INSERT INTO enrollment_events(child_id, by_email, kind, detail) VALUES ($1, $2, 'stage', $3)",
        [id, p.email, `${STAGE_LABEL[before.stage]} → ${STAGE_LABEL[b.stage as Stage]}`]);
      if (b.stage === "accepted" || b.stage === "enrolled") await ensureForms(q, id);
    } else if (sets.length) {
      await q("INSERT INTO enrollment_events(child_id, by_email, kind, detail) VALUES ($1, $2, 'edit', 'Details changed')", [id, p.email]);
    }
    return { ok: true };
  });
}

export async function setForm(p: Person, id: string, formKey: string, status: string) {
  if (!FORMS.includes(formKey as FormKey)) throw new EnrollmentError(400, "Unknown form.");
  if (!["not_sent", "sent", "received", "not_needed"].includes(status)) throw new EnrollmentError(400, "Unknown status.");
  return asUser(p.userId, async (q) => {
    const c = (await q("SELECT 1 FROM enrollment_children WHERE id = $1", [id]))[0];
    if (!c) throw new EnrollmentError(404, "Not found.");
    await q(`INSERT INTO enrollment_forms(child_id, form_key, status) VALUES ($1, $2, $3)
      ON CONFLICT (child_id, form_key) DO UPDATE SET status = EXCLUDED.status, updated_at = now()`, [id, formKey, status]);
    await q("INSERT INTO enrollment_events(child_id, by_email, kind, detail) VALUES ($1, $2, 'form', $3)",
      [id, p.email, `${FORM_LABEL[formKey as FormKey]}: ${status.replace("_", " ")}`]);
    return { ok: true };
  });
}

export async function addNote(p: Person, id: string, b: any) {
  const note = text(b.note, 4000);
  if (!note) throw new EnrollmentError(400, "Write a note first.");
  return asUser(p.userId, async (q) => {
    const c = (await q("SELECT 1 FROM enrollment_children WHERE id = $1", [id]))[0];
    if (!c) throw new EnrollmentError(404, "Not found.");
    await q("INSERT INTO enrollment_events(child_id, by_email, kind, detail) VALUES ($1, $2, 'note', $3)", [id, p.email, note]);
    return { ok: true };
  });
}

// ---- The public application (no sign-in) ----

export async function publicSchool(slug: string) {
  if (!/^[a-z0-9-]{3,61}$/.test(slug)) throw new EnrollmentError(404, "This application page doesn't exist.");
  const s = (await asSystem((q) => q(`SELECT school_name AS "schoolName", accepting, sessions, programs, intro, ask_equity AS "askEquity", charter,
      after_submit_url AS "afterSubmitUrl"
    FROM enrollment_settings WHERE slug = $1`, [slug])))[0];
  if (!s) throw new EnrollmentError(404, "This application page doesn't exist.");
  return { ...s, languages: LANGUAGES, raceEthnicity: RACE_ETHNICITY, nonDiscrimination: NON_DISCRIMINATION };
}

export async function apply(slug: string, b: any, appUrl: string) {
  if (b?.website) return { ok: true }; // a form-filling bot: say thanks, keep nothing
  if (!/^[a-z0-9-]{3,61}$/.test(slug)) throw new EnrollmentError(404, "This application page doesn't exist.");
  const f = childFields(b ?? {}, { requireGuardian: true });
  return asSystem(async (q) => {
    const s = (await q<{ school_key: string; school_name: string | null; accepting: boolean; notify_email: string | null; ask_equity: boolean; charter: boolean; sessions: string[]; programs: string[] }>(
      "SELECT school_key, school_name, accepting, notify_email, ask_equity, charter, sessions, programs FROM enrollment_settings WHERE slug = $1", [slug]))[0];
    if (!s) throw new EnrollmentError(404, "This application page doesn't exist.");
    if (!s.accepting) throw new EnrollmentError(409, "This school isn't taking applications right now.");
    if (s.programs.length && f.program && !s.programs.includes(f.program)) throw new EnrollmentError(400, "Please choose one of the school's programs.");
    if (s.sessions.length && f.session && !s.sessions.includes(f.session)) throw new EnrollmentError(400, "Please choose one of the school's sessions.");
    const equity = s.ask_equity && !s.charter;
    const recent = await q<{ n: number }>(`SELECT count(*)::int AS n FROM enrollment_children WHERE school_key = $1 AND came_from = 'application'
      AND created_at > now() - interval '1 hour'`, [s.school_key]);
    if ((recent[0]?.n ?? 0) >= 30) throw new EnrollmentError(429, "Too many applications at once. Please try again in an hour.");
    const c = (await q<{ id: string }>(`INSERT INTO enrollment_children(school_key, stage, came_from, child_name, child_pronouns, child_gender, birthday,
        session, program, guardian1, guardian2, home_language, race_ethnicity, heard_from)
        VALUES ($1, 'applied', 'application', $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12) RETURNING id`,
      [s.school_key, f.child_name, f.child_pronouns, f.child_gender, f.birthday, f.session, f.program, JSON.stringify(f.guardian1),
       JSON.stringify(f.guardian2), f.home_language, equity ? f.race_ethnicity : [], f.heard_from]))[0];
    await q("INSERT INTO enrollment_events(child_id, by_email, kind, detail) VALUES ($1, $2, 'created', 'Application received')", [c.id, (f.guardian1 as any).email ?? null]);
    if (s.notify_email) {
      const link = `${appUrl}/school/${encodeURIComponent(s.school_key)}/enrollment/${c.id}`;
      // No child or family details in the email: they stay in MyWildflower.
      await sendMail({
        to: s.notify_email,
        subject: `New application${f.program ? ` for ${f.program}` : ""}`,
        html: `<p>A family applied to ${escapeHtml(s.school_name ?? "your school")}.</p><p><a href="${escapeHtml(link)}">Open the application in MyWildflower</a></p>`,
        text: `A family applied to ${s.school_name ?? "your school"}. Open it in MyWildflower: ${link}`,
      }).catch((e) => console.error("enrollment notify failed:", e?.message ?? e));
    }
    return { ok: true };
  });
}
