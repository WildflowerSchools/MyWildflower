// Tuition per family, the year's tuition billing plan, and the enrollment documents a school uses (sql/023).
// The tuition plan itself (rates by program and schedule, the flexible tuition levels and their discounts) is the
// school's adopted annual plan; here the school sets what each child pays against it, how the year is billed,
// and which document each enrollment form is.

import { asUser } from "../db";
import { EnrollmentError, FORMS, mustBeAtSchool, slugFrom, text, type Person } from "./service";

const YEAR = /^\d{4}-\d{2}$/;
const LEVELS = ["full", "moderate", "reduced", "custom"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const year = (v: unknown) => {
  const s = String(v ?? "");
  if (!YEAR.test(s)) throw new EnrollmentError(400, "Which school year? Use a year like 2027-28.");
  return s;
};
const money = (v: unknown, what: string): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n >= 1_000_000) throw new EnrollmentError(400, `${what} needs to be an amount in dollars.`);
  return Math.round(n * 100) / 100;
};

const ROW = `child_id AS "childId", school_year AS "schoolYear", rate, level, annual::float8 AS annual, note, updated_at AS "updatedAt"`;

/** What each child pays in a school year, as set so far. */
export async function listTuition(p: Person, schoolKey: string, schoolYear: unknown) {
  const y = year(schoolYear);
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const rows = await q(`SELECT ${ROW} FROM enrollment_tuition t
        WHERE t.school_year = $2 AND t.child_id IN (SELECT id FROM enrollment_children WHERE school_key = $1)`, [schoolKey, y]);
    return { schoolYear: y, tuition: rows };
  });
}

/** Set one child's tuition for a year: { schoolYear, rate, level, annual, note }. */
export async function saveTuition(p: Person, childId: string, b: any) {
  if (!UUID.test(childId)) throw new EnrollmentError(404, "That family isn't here.");
  const y = year(b?.schoolYear);
  const level = b?.level ?? "full";
  if (!LEVELS.includes(level)) throw new EnrollmentError(400, "Choose full, moderately reduced, significantly reduced or a set amount.");
  const annual = money(b?.annual, "Tuition");
  if (level === "custom" && annual === null) throw new EnrollmentError(400, "Give the yearly amount this family pays.");
  return asUser(p.userId, async (q) => {
    const [c] = await q<{ school_key: string }>("SELECT school_key FROM enrollment_children WHERE id = $1", [childId]);
    if (!c) throw new EnrollmentError(404, "That family isn't here.");
    const [row] = await q(`INSERT INTO enrollment_tuition (child_id, school_year, rate, level, annual, note)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (child_id, school_year) DO UPDATE SET rate = EXCLUDED.rate, level = EXCLUDED.level, annual = EXCLUDED.annual,
          note = EXCLUDED.note, updated_at = now()
        RETURNING ${ROW}`, [childId, y, text(b?.rate, 300), level, annual, text(b?.note, 1000)]);
    return row;
  });
}

export const INSTALLMENTS = [1, 2, 10, 12] as const;

/** The year's billing plan: how many payments, when, the deposit, the late fee and the sibling discount. */
export async function saveBilling(p: Person, schoolKey: string, b: any) {
  const y = year(b?.schoolYear);
  const installments = Number(b?.installments ?? 10);
  if (!INSTALLMENTS.includes(installments as any)) throw new EnrollmentError(400, "Choose 1, 2, 10 or 12 payments.");
  const firstDue = text(b?.firstDue, 10);
  if (firstDue && (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue) || Number.isNaN(Date.parse(firstDue)))) throw new EnrollmentError(400, "Use a date like 2027-08-01.");
  const dueDay = Number(b?.dueDay ?? 1);
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) throw new EnrollmentError(400, "The day payments are due is from 1 to 28.");
  const lateAfterDays = Number(b?.lateAfterDays ?? 10);
  if (!Number.isInteger(lateAfterDays) || lateAfterDays < 0 || lateAfterDays > 60) throw new EnrollmentError(400, "Late after 0 to 60 days.");
  const siblingPct = Number(b?.siblingPct ?? 0);
  if (!Number.isFinite(siblingPct) || siblingPct < 0 || siblingPct > 100) throw new EnrollmentError(400, "The sibling discount is a percent from 0 to 100.");
  const plan = {
    installments, firstDue, dueDay, lateAfterDays, siblingPct: Math.round(siblingPct),
    deposit: money(b?.deposit, "The deposit") ?? 0, lateFee: money(b?.lateFee, "The late fee") ?? 0,
    autopay: b?.autopay !== false, note: text(b?.note, 1000),
  };
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const [row] = await q(`INSERT INTO enrollment_settings(school_key, slug, billing) VALUES ($1, $2, jsonb_build_object($3::text, $4::jsonb))
        ON CONFLICT (school_key) DO UPDATE SET billing = coalesce(enrollment_settings.billing, '{}'::jsonb) || jsonb_build_object($3::text, $4::jsonb), updated_at = now()
        RETURNING billing`, [schoolKey, slugFrom(null), y, JSON.stringify(plan)]);
    return { billing: row.billing };
  });
}

/** Which enrollment forms the school uses, and the school document for each: { form_key: { used, docId } }. */
export async function saveFormDocs(p: Person, schoolKey: string, b: any) {
  const out: Record<string, { used: boolean; docId: string | null }> = {};
  for (const k of FORMS) {
    const v = b?.[k];
    if (v === undefined) continue;
    const docId = v?.docId ? String(v.docId) : null;
    if (docId && !UUID.test(docId)) throw new EnrollmentError(400, "That document isn't one of the school's documents.");
    out[k] = { used: v?.used !== false, docId };
  }
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const ids = Object.values(out).map((v) => v.docId).filter(Boolean);
    if (ids.length) {
      const found = await q<{ n: number }>("SELECT count(*)::int AS n FROM school_documents WHERE school_key = $1 AND id = ANY($2::uuid[])", [schoolKey, ids]);
      if ((found[0]?.n ?? 0) < new Set(ids).size) throw new EnrollmentError(400, "That document isn't one of the school's documents.");
    }
    const [row] = await q(`INSERT INTO enrollment_settings(school_key, slug, form_docs) VALUES ($1, $2, $3::jsonb)
        ON CONFLICT (school_key) DO UPDATE SET form_docs = coalesce(enrollment_settings.form_docs, '{}'::jsonb) || EXCLUDED.form_docs, updated_at = now()
        RETURNING form_docs AS "formDocs"`, [schoolKey, slugFrom(null), JSON.stringify(out)]);
    return row;
  });
}
