// The five-year worksheet uses the existing school answers. A local preview
// recalculates only. A confirmed main plan owns one revision across all rooms.
import { readFacilityDraft } from "@shared/facilities/workingPlan";
import { asUser } from "../db";
import { stableJson } from "../confirm";
import { BudgetError, type Person } from "./service";
import { compute, fromExercises, indoorSquareFeet, outdoorSquareFeet } from "./model";
import { visionResult } from "./vision";
import * as facts from "./facts";

type Read = Awaited<ReturnType<typeof facts.readBase>>;
const same = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);
function preview({ c, base, source, answers }: Read, body?: any) {
  if (body !== undefined && (body.expectedUpdatedAt !== c.updatedAt || !body.vision)) throw facts.changed();
  const extra = body?.answers ?? {};
  const patched = facts.patchAnswers(answers, extra);
  const result = visionResult(patched, base.facilityDraft, body?.vision);
  // A legacy value that no longer has a question remains in the dated
  // history. Do not blank a shared fact unless a teacher cleared it.
  const changes = facts.shared.flatMap(({ id: key, label, only }) => {
    if (only && only !== String(result.answers.kind).toLowerCase()) return [];
    const clear = extra[key] === null || c.publication.clears?.includes(key);
    const after = result.answers[key] ?? null;
    if (after === null && !clear) return [];
    const before = source.available ? source.values[key] ?? null : base.answers[key] ?? null;
    if (source.available && same(before, after)) return [];
    const pending = c.publication.pending?.includes(key);
    // A later outside edit to a previously published value is not a
    // request to restore our old value. Leave it alone on unrelated saves.
    if (!pending && base.answers.vision && same(base.answers[key], after) && !Object.hasOwn(extra, key)) return [];
    return [{ key, label, before, after, status: source.facts[key]?.status ?? null }];
  });
  const fieldGuide = facts.state(c, source);
  if (base.answers.vision && source.available) {
    // Flag differences even when the teacher is working on another part of
    // the plan. Do not silently adopt or re-send the remote change.
    const drift = Object.keys(source.values).filter(k => !fieldGuide.pending.includes(k)
      && !same(base.answers[k], source.values[k]));
    fieldGuide.conflicts = Array.from(new Set([...fieldGuide.conflicts, ...drift]));
  }
  const token = facts.sourceToken(c, source);
  const reviewToken = facts.sign({ source: token, answers: result.answers, changes, plan: result.plan, cash: result.cash });
  return { ...base, ...result, hasMain: !!base.answers.vision, canPublish: c.canPublish, stage: c.stage, updatedAt: c.updatedAt,
    indoorSquareFeet: indoorSquareFeet(result.answers), outdoorSquareFeet: outdoorSquareFeet(result.answers),
    preview: compute(fromExercises(result.answers, 0, base.facilityDraft)), fiveYear: result.plan,
    sourceToken: token, reviewToken, changes, fieldGuide };
}

export async function vision(who: Person, key: string) {
  return preview(await facts.readBase(who, key));
}

export async function previewVision(who: Person, key: string, body: any) {
  // Never fall back to a remote read from the preview endpoint.
  const read = await facts.readBase(who, key, body?.sourceToken ?? null);
  return preview(read, body);
}

export async function setMain(who: Person, key: string, body: any) {
  if (body?.confirm !== true || typeof body.reviewToken !== "string") {
    throw new BudgetError(400, "Review the plan and confirm the changes before setting it as main.");
  }
  const read = await facts.readBase(who, key, body.sourceToken ?? null);
  facts.requireTeacher(read.c);
  const reviewed = preview(read, body);
  if (body.reviewToken !== reviewed.reviewToken) throw facts.changed();
  return asUser(who.userId, async q => {
    const c = await facts.context(q, who, key, true);
    if (c.updatedAt !== read.c.updatedAt || c.target !== read.c.target) throw facts.changed();
    // A review made offline only authorizes a local save. A new review
    // after reconnection displays the actual prior values before sending.
    let fresh = read.source.available ? await facts.readSource(c) : read.source;
    const pending: string[] = [], clears: string[] = [], conflicts: string[] = [];
    const patch: Record<string, unknown> = {};
    for (const { key: k, before, after } of reviewed.changes) {
      if (fresh.available && same(fresh.values[k], after)) continue;
      pending.push(k);
      if (after === null) clears.push(k);
      if (fresh.available && (!same(fresh.values[k], before) || !same(fresh.facts[k], read.source.facts[k]))) {
        conflicts.push(k);
      } else patch[k] = after;
    }
    // Protect against a changed link or role during the provider read.
    const checked = await facts.context(q, who, key, true);
    if (checked.target !== c.target || checked.updatedAt !== c.updatedAt) throw facts.changed();
    await facts.persist(q, c, reviewed.answers, { pending, clears, conflicts }, body.schoolName);
    fresh = await facts.publish(q, who, c, patch, fresh);
    if (conflicts.length) fresh.message = "Saved here. Some facts changed in Field Guide. Review those differences before applying them.";
    const base = { ...read.base, answers: reviewed.answers };
    return preview({ c, base, source: fresh, answers: reviewed.answers });
  });
}

/** Return dated originals under the same exact-school rules as live detail. */
export async function history(who: Person, key: string, id?: string) {
  return asUser(who.userId, async q => {
    await facts.context(q, who, key);
    if (!id) return q(`SELECT id, saved_at AS "savedAt" FROM plan_exercise_history
      WHERE school_key = $1 ORDER BY saved_at DESC LIMIT 100`, [key]);
    const [row] = await q(`SELECT saved_at AS "savedAt", answers, facility_draft AS "facilityDraft"
      FROM plan_exercise_history WHERE school_key = $1 AND id::text = $2`, [key, id]);
    if (!row) throw new BudgetError(404, "That revision is unavailable.");
    return { ...row, facilityDraft: readFacilityDraft(row.facilityDraft) };
  });
}
