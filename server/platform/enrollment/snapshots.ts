// The Enrollment card's numbers by day (sql/033_enrollment_snapshots.sql), so it can show the change since last week.
// The card works the numbers out from the board (site lib/enrollmentOutlook.js) and saves today's; this returns the
// latest saved at least a week before, for the same school year.

import { asUser } from "../db";
import { EnrollmentError, mustBeAtSchool, type Person } from "./service";

/** The numbers a snapshot keeps. Anything else is dropped. */
export const KEYS = [
  "capacityNow", "capacityNext", "enrolledNow", "reenrollExpected", "enrolledNext", "pipelineExpected", "newExpected", "total",
  "inquiry", "visit", "applied", "accepted", "waitlist",
] as const;

export function cleanNumbers(raw: any): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of KEYS) {
    const v = raw?.[k];
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 100000) throw new EnrollmentError(400, `"${k}" must be a number from 0 to 100,000.`);
    out[k] = Math.round(n * 100) / 100;
  }
  return out;
}

const YEAR = /^\d{4}-\d{2}$/;

/** Save today's numbers ({ yearLabel, numbers }) and return the latest from 7 or more days ago, or null. */
export async function saveSnapshot(p: Person, schoolKey: string, b: any) {
  const yearLabel = String(b?.yearLabel ?? "");
  if (!YEAR.test(yearLabel)) throw new EnrollmentError(400, "Give the school year, like 2027-28.");
  const numbers = cleanNumbers(b?.numbers);
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    await q(`INSERT INTO enrollment_snapshots (school_key, year_label, numbers) VALUES ($1, $2, $3::jsonb)
      ON CONFLICT (school_key, year_label, taken_on) DO UPDATE SET numbers = EXCLUDED.numbers, updated_at = now()`,
      [schoolKey, yearLabel, JSON.stringify(numbers)]);
    const [prev] = await q(`SELECT taken_on::text AS "takenOn", numbers FROM enrollment_snapshots
      WHERE school_key = $1 AND year_label = $2 AND taken_on <= current_date - 7 ORDER BY taken_on DESC LIMIT 1`, [schoolKey, yearLabel]);
    return { yearLabel, numbers, previous: prev ?? null };
  });
}
