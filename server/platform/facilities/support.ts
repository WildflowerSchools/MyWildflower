// Facilities toolkit, second round: licensing guides by city, and what facilities support sees to make the advice
// better over time (flagged answers, where schools get stuck, suggested playbook lessons).
// Tables: sql/045_facilities_round2.sql. A model call never runs inside a database transaction.

import { asSystem, asUser, type Q } from "../db";
import * as ai from "./ai";
import { FacilitiesError } from "./service";
import { getCard, STATES } from "../statecards/service";
import { fieldGuideConfigured } from "../fieldguide";
import { parsePlace } from "./terms";
import { randomUUID } from "node:crypto";
import { DeadlineError, failStaleGuides, limits, minutes, withDeadline } from "./jobs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const checkId = (id: string, what: string) => { if (!UUID.test(id)) throw new FacilitiesError(`No ${what} with that id.`, 404); };

const isStaff = (userId: string) => asUser(userId, async (q) => !!(await q<{ ok: boolean }>("SELECT wf_is_staff() AS ok"))[0]?.ok);
async function mustBeStaff(userId: string) { if (!(await isStaff(userId))) throw new FacilitiesError("Only Wildflower staff can do that.", 403); }
const hasAi = (userId: string) => asUser(userId, async (q) => !!(await q<{ ok: boolean }>("SELECT wf_has_feature('facilities_ai') AS ok"))[0]?.ok);

// ---------- licensing guides by city ----------

export const GUIDE_NOTE = "Made with AI from official city and state sources. Zoning, licensing and building rules change and vary by address: check everything with your licensing office, zoning office and building department.";
const DRAFT_NOTE = "Draft, not yet reviewed by Wildflower.";

/** "Saint Paul" and "St. Paul " are one place; the key is the city in lower case with the state's code. */
export function placeKey(city: string, state: string): string {
  const c = city.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/^city of\s+/, "").replace(/\bsaint\b/g, "st").replace(/\bst\b\.?/g, "st")
    .replace(/[^a-z0-9 .'-]/g, " ").replace(/\s+/g, " ").trim();
  return `${c}|${state}`;
}
function place(input: { city?: unknown; state?: unknown; place?: unknown }): { city: string; state: string; key: string } {
  let city = typeof input.city === "string" ? input.city.trim() : "", state = typeof input.state === "string" ? input.state.trim() : "";
  if (!city && typeof input.place === "string") ({ city, state } = parsePlace(input.place));
  if (state.length > 2) state = Object.entries(STATES).find(([, n]) => n.toLowerCase() === state.toLowerCase())?.[0] ?? state;
  state = state.toUpperCase();
  city = city.replace(/,\s*$/, "").replace(/\s+/g, " ").slice(0, 100);
  if (!city) throw new FacilitiesError("Enter the city.");
  if (!STATES[state] || state === "US") throw new FacilitiesError("Enter the state (for example MN or Minnesota).");
  const key = placeKey(city, state);
  if (!/^[a-z0-9 .'-]{1,100}\|[A-Z]{2}$/.test(key)) throw new FacilitiesError("That city name has characters the toolkit can't use.");
  return { city, state, key };
}

export interface CityGuideRow {
  id: string; city: string; state: string; stateName: string; buildStatus: "running" | "done" | "failed"; buildError: string | null; guide: ai.CityGuide | null;
  reviewStatus: "draft" | "reviewed"; reviewNote: string; reviewedBy: string; reviewedAt: string | null; builtAt: string | null; stateRulesAsOf: string; note: string; status: string;
  /** When the latest build started (for "running for 2 minutes"). */
  buildStartedAt: string | null;
  /** Still "running" past the build's deadline: whoever was making it can no longer save it, so it may be started again. */
  stuck: boolean;
}
/** Builds this process is running: guide id → the attempt id that may save its result. */
const building = new Map<string, string>();
const pastDeadline = (startedAt: unknown) => !!startedAt && Date.now() - new Date(startedAt as string).getTime() > limits.deadlineMs;
const guideOf = (r: any): CityGuideRow => ({
  id: r.id, city: r.city, state: r.state, stateName: STATES[r.state] ?? r.state,
  buildStatus: r.build_status, buildError: r.build_error, guide: r.guide,
  buildStartedAt: r.build_started_at ? new Date(r.build_started_at).toISOString() : null, stuck: r.build_status === "running" && pastDeadline(r.build_started_at),
  reviewStatus: r.review_status, reviewNote: r.review_note, reviewedBy: r.reviewer ?? "", reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
  builtAt: r.built_at ? new Date(r.built_at).toISOString() : null, stateRulesAsOf: r.state_rules_as_of,
  note: GUIDE_NOTE, status: r.review_status === "reviewed" ? "Reviewed by Wildflower" : DRAFT_NOTE,
});
const G_SELECT = "SELECT g.*, (SELECT lower(u.email) FROM users u WHERE u.id = g.reviewed_by) AS reviewer FROM facilities_city_guides g";

/** The kept guide for a city, if one has been built. Any signed-in person may read it. */
export async function getCityGuide(userId: string, input: { city?: unknown; state?: unknown; place?: unknown; id?: unknown }): Promise<CityGuideRow | null> {
  if (typeof input.id === "string" && input.id) checkId(input.id, "city guide");
  await failStaleGuides();
  if (typeof input.id === "string" && input.id) {
    const [r] = await asSystem((q) => q(`${G_SELECT} WHERE g.id = $1`, [input.id]));
    return r ? guideOf(r) : null;
  }
  const p = place(input);
  const [r] = await asSystem((q) => q(`${G_SELECT} WHERE g.place_key = $1`, [p.key]));
  void userId;
  return r ? guideOf(r) : null;
}

/** The state's rules from Field Guide, in words, as the starting point. Empty when Field Guide has none or can't be reached. */
async function stateRulesText(state: string): Promise<{ text: string; asOf: string }> {
  if (!fieldGuideConfigured()) return { text: "", asOf: "" };
  try {
    const c: any = await getCard("licensing", state);
    if (!c.found) return { text: "", asOf: "" };
    const lines = [
      c.summary ? `Summary: ${c.summary}` : "",
      c.agency?.name ? `Licensing agency: ${c.agency.name}${c.agency.website ? ` (${c.agency.website})` : ""}` : "",
      ...(c.facts ?? []).map((f: any) => `${f.label}: ${f.value}${f.cites?.length ? ` [${f.cites.join("; ")}]` : ""}`),
      c.steps?.length ? `How to get licensed: ${c.steps.map((s: string, i: number) => `${i + 1}) ${s}`).join(" ")}` : "",
      ...(c.tips ?? []).map((t: string) => `What Wildflower teacher leaders learned: ${t}`),
      c.regulations?.link ? `Regulations: ${c.regulations.link}` : "",
      ...(c.sources ?? []).map((s: any) => `Source: ${s.title} ${s.url}`),
    ].filter(Boolean);
    return { text: lines.join("\n").slice(0, 40_000), asOf: c.asOf ?? "" };
  } catch (e: any) {
    console.warn(`[facilities] no state card for ${state}: ${e?.message ?? e}`);
    return { text: "", asOf: "" };
  }
}

/**
 * Build the guide for a city, or answer the one already kept (each city's guide is built once and reused).
 * Building needs the toolkit's AI switched on for the person; staff may build a kept guide again (rebuild).
 * Building runs after this returns (a minute or three); buildStatus says when it is done. A build that is still
 * "running" past its deadline, or failed, can be started again: the new attempt is the only one that may save.
 */
export async function buildCityGuide(userId: string, input: { city?: unknown; state?: unknown; place?: unknown; rebuild?: unknown }): Promise<CityGuideRow> {
  const p = place(input);
  const rebuild = input.rebuild === true;
  await failStaleGuides();
  const [existing] = await asSystem((q) => q(`${G_SELECT} WHERE g.place_key = $1`, [p.key]));
  const staff = await isStaff(userId);
  if (existing) {
    const g = guideOf(existing);
    if (g.buildStatus === "running" && !g.stuck) return g;
    if (g.buildStatus === "done" && !rebuild) return g;
    if (g.buildStatus === "done" && rebuild && !staff) throw new FacilitiesError("Only Wildflower staff can build a kept guide again.", 403);
  }
  if (!(await hasAi(userId)) && !staff) throw new FacilitiesError("Building a city's guide isn't switched on for you yet. Ask Wildflower facilities support.", 404);
  if (!ai.aiConfigured()) throw new FacilitiesError("Building guides isn't set up yet. Tell Wildflower facilities support.", 409);
  if (!staff) {
    const [{ n }] = await asSystem((q) => q<{ n: string }>("SELECT count(*) AS n FROM facilities_city_guides WHERE requested_by = $1 AND build_started_at > now() - interval '1 day'", [userId]));
    if (Number(n) >= 5) throw new FacilitiesError("That's a lot of new guides for one day. Try again tomorrow, or ask Wildflower facilities support.", 409);
  }
  const attempt = randomUUID();
  const started: { id: string } | undefined = await asSystem(async (q: Q) => {
    const [r] = await q(`INSERT INTO facilities_city_guides (place_key, city, state, requested_by, model, build_attempt) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (place_key) DO UPDATE SET build_status = 'running', build_error = NULL, build_started_at = now(), requested_by = EXCLUDED.requested_by,
        build_attempt = EXCLUDED.build_attempt
        -- A rebuilt guide is new text: it is a draft again until staff review it.
        , review_status = 'draft', reviewed_by = NULL, reviewed_at = NULL
      WHERE facilities_city_guides.build_status <> 'running' OR facilities_city_guides.build_started_at < now() - make_interval(secs => $7)
      RETURNING id`, [p.key, p.city, p.state, userId, ai.model(), attempt, limits.deadlineMs / 1000]);
    return r;
  });
  // Someone else started a build a moment ago: show theirs.
  if (!started) return guideOf((await asSystem((q) => q(`${G_SELECT} WHERE g.place_key = $1`, [p.key])))[0]);
  const id = started.id;
  building.set(id, attempt);
  const t0 = Date.now();
  console.log(`[facilities] city guide started: ${p.city}, ${p.state} (${id}, attempt ${attempt}, model ${ai.model()})`);
  void (async () => {
    let guide: ai.CityGuide | null = null, error: string | null = null, asOf = "";
    try {
      guide = await withDeadline((async () => {
        const rules = await stateRulesText(p.state);
        asOf = rules.asOf;
        const g = await ai.buildCityGuide({ city: p.city, state: p.state, stateName: STATES[p.state], stateRules: rules.text });
        return { ...g, sources: (g.sources ?? []).filter((s) => /^https?:\/\//i.test(s.url)) };
      })(), limits.deadlineMs, `Making the guide took longer than ${minutes(limits.deadlineMs)} minutes, so it was stopped. Please try again.`);
    } catch (e: any) {
      error = e instanceof ai.AiError ? e.message.replace(/review/g, "guide") : e instanceof DeadlineError ? e.message : "Building the guide didn't work this time. Please try again.";
      if (!(e instanceof ai.AiError)) console.error("[facilities] city guide failed:", e?.message ?? e);
    }
    try {
      // Only this attempt may save: a newer start (Try again) or a stale mark has moved the row on.
      const saved = await asSystem((q) => q(`UPDATE facilities_city_guides SET build_status = $2, build_error = $3, guide = COALESCE($4, guide), state_rules_as_of = $5, model = $6,
        built_at = CASE WHEN $4::jsonb IS NULL THEN built_at ELSE now() END WHERE id = $1 AND build_attempt = $7 RETURNING id`,
        [id, error ? "failed" : "done", error, guide ? JSON.stringify(guide) : null, asOf, ai.model(), attempt]));
      console.log(`[facilities] city guide ${error ? "failed" : "done"}: ${p.city}, ${p.state} (${id}) after ${Math.round((Date.now() - t0) / 1000)} s${saved.length ? "" : "; not saved, a newer attempt replaced it"}${error ? `: ${error}` : ""}`);
    } catch (e: any) { console.error("[facilities] could not save a city guide:", e?.message ?? e); }
    finally { if (building.get(id) === attempt) building.delete(id); }
  })();
  const [r] = await asSystem((q) => q(`${G_SELECT} WHERE g.id = $1`, [id]));
  return guideOf(r);
}
/** For tests: wait until no guide is being built. */
export async function guidesSettled(): Promise<void> { while (building.size) await new Promise((r) => setTimeout(r, 20)); }

/** Staff: every kept guide, drafts first. */
export async function listCityGuides(userId: string): Promise<CityGuideRow[]> {
  await mustBeStaff(userId);
  await failStaleGuides();
  return (await asSystem((q) => q(`${G_SELECT} ORDER BY (g.review_status = 'draft') DESC, g.created_at DESC LIMIT 500`))).map(guideOf);
}

/** Staff: mark a guide reviewed (or back to draft), with a note teams see. */
export async function reviewCityGuide(userId: string, id: string, input: { reviewed?: unknown; note?: unknown }): Promise<CityGuideRow> {
  checkId(id, "city guide");
  const reviewed = input.reviewed !== false;
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 2000) : "";
  const r = await asUser(userId, (q) => q(`UPDATE facilities_city_guides SET review_status = $2, review_note = $3, reviewed_by = CASE WHEN $2 = 'reviewed' THEN wf_me() END,
      reviewed_at = CASE WHEN $2 = 'reviewed' THEN now() END WHERE id = $1 AND build_status = 'done' RETURNING id`, [id, reviewed ? "reviewed" : "draft", note]));
  if (!r[0]) {
    await mustBeStaff(userId);
    throw new FacilitiesError("No finished city guide with that id.", 404);
  }
  return (await getCityGuide(userId, { id }))!;
}

// ---------- the questions: flagged answers and where schools get stuck ----------

export interface Flagged { id: string; project: string; shared: boolean; step: "loi" | "lease"; question: string; answer: string; quotes: string[]; escalated: boolean; reasons: string[];
  flagNote: string; flaggedAt: string | null; askedAt: string; handled: boolean; handledAt: string | null; handledBy: string; staffNote: string }

/** Staff: every flagged answer, from any project (a team flags an answer to send it to facilities support), open ones first. */
export async function flaggedAnswers(userId: string): Promise<Flagged[]> {
  await mustBeStaff(userId);
  const rows = await asSystem((q) => q(`SELECT x.*, p.name AS project_name, p.share_with_wildflower AS shared, (SELECT lower(u.email) FROM users u WHERE u.id = x.handled_by) AS handler
    FROM facilities_questions x JOIN facilities_projects p ON p.id = x.project_id WHERE x.flagged ORDER BY (x.handled_at IS NULL) DESC, coalesce(x.flagged_at, x.asked_at) DESC LIMIT 300`));
  return rows.map((r: any) => ({
    id: r.id, project: r.shared ? r.project_name : `${r.project_name} (not shared with Wildflower: only this question)`, shared: r.shared, step: r.step, question: r.question, answer: r.answer,
    quotes: ai.answerSources(r.quotes).map((x) => (x.source ? `${x.text} (${x.source})` : x.text)), escalated: r.escalated, reasons: r.reasons ?? [], flagNote: r.flag_note, flaggedAt: r.flagged_at ? new Date(r.flagged_at).toISOString() : null,
    askedAt: new Date(r.asked_at).toISOString(), handled: !!r.handled_at, handledAt: r.handled_at ? new Date(r.handled_at).toISOString() : null, handledBy: r.handler ?? "", staffNote: r.staff_note,
  }));
}

/** Staff: mark a flagged answer handled (or open again), with a note for facilities support's own record. */
export async function handleFlag(userId: string, questionId: string, input: { handled?: unknown; note?: unknown }): Promise<{ handled: boolean }> {
  checkId(questionId, "question");
  await mustBeStaff(userId);
  const handled = input.handled !== false;
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 2000) : "";
  const [r] = await asSystem((q) => q(`UPDATE facilities_questions SET handled_at = CASE WHEN $2 THEN now() END, handled_by = CASE WHEN $2 THEN $3::uuid END, staff_note = $4
    WHERE id = $1 AND flagged RETURNING id`, [questionId, handled, userId, note]));
  if (!r) throw new FacilitiesError("No flagged answer with that id.", 404);
  return { handled };
}

export interface StuckReport {
  days: number; asked: number; projects: number; byStep: { loi: number; lease: number }; escalated: number; flagged: number; openFlags: number;
  reasons: { reason: string; n: number }[]; common: { question: string; n: number; projects: number }[];
}
/**
 * Staff: where schools get stuck, from every project (counts only). The questions listed are ones at least two
 * different projects asked, so no one school's wording shows.
 */
export async function stuckReport(userId: string, days = 90): Promise<StuckReport> {
  await mustBeStaff(userId);
  const d = Math.min(Math.max(Math.round(days) || 90, 1), 730);
  return asSystem(async (q) => {
    const since = "asked_at > now() - make_interval(days => $1::int)";
    const [t] = await q(`SELECT count(*) AS asked, count(DISTINCT project_id) AS projects, count(*) FILTER (WHERE step = 'loi') AS loi, count(*) FILTER (WHERE step = 'lease') AS lease,
      count(*) FILTER (WHERE escalated) AS escalated, count(*) FILTER (WHERE flagged) AS flagged, count(*) FILTER (WHERE flagged AND handled_at IS NULL) AS open_flags FROM facilities_questions WHERE ${since}`, [d]);
    const reasons = await q(`SELECT r AS reason, count(*) AS n FROM facilities_questions, jsonb_array_elements_text(reasons) r WHERE ${since} GROUP BY r ORDER BY n DESC LIMIT 12`, [d]);
    const common = await q(`SELECT min(question) AS question, count(*) AS n, count(DISTINCT project_id) AS projects FROM facilities_questions WHERE ${since}
      GROUP BY lower(regexp_replace(btrim(question), '[[:space:][:punct:]]+', ' ', 'g')) HAVING count(DISTINCT project_id) >= 2 ORDER BY n DESC LIMIT 15`, [d]);
    return {
      days: d, asked: Number(t.asked), projects: Number(t.projects), byStep: { loi: Number(t.loi), lease: Number(t.lease) }, escalated: Number(t.escalated), flagged: Number(t.flagged), openFlags: Number(t.open_flags),
      reasons: reasons.map((r: any) => ({ reason: r.reason, n: Number(r.n) })), common: common.map((r: any) => ({ question: r.question, n: Number(r.n), projects: Number(r.projects) })),
    };
  });
}

// ---------- playbook lessons ----------

export interface LessonRow { id: string; source: string; lesson: string; why: string; status: "suggested" | "approved" | "declined"; decidedBy: string; decidedAt: string | null; at: string }
const SOURCE_NAME: Record<string, string> = { landlord_loi: "A landlord's letter review", draft_lease: "A draft lease review", signed_lease: "A signed lease review", school_loi: "A review of a school's own letter", flagged_answer: "A flagged answer" };
const lessonOf = (r: any): LessonRow => ({ id: r.id, source: SOURCE_NAME[r.source] ?? r.source, lesson: r.lesson, why: r.why, status: r.status, decidedBy: r.decider ?? "", decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null, at: new Date(r.created_at).toISOString() });

/** Staff: suggested lessons waiting for a decision, then the approved ones (which reviews and answers follow), then declined. */
export async function listLessons(userId: string): Promise<LessonRow[]> {
  await mustBeStaff(userId);
  return (await asSystem((q) => q(`SELECT l.*, (SELECT lower(u.email) FROM users u WHERE u.id = l.decided_by) AS decider FROM facilities_lessons l
    ORDER BY CASE l.status WHEN 'suggested' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, coalesce(l.decided_at, l.created_at) DESC LIMIT 300`))).map(lessonOf);
}

/** Staff: approve a lesson (reworded first if they like) so reviews and answers follow it, or decline it. */
export async function decideLesson(userId: string, id: string, input: { status?: unknown; lesson?: unknown }): Promise<LessonRow> {
  checkId(id, "lesson");
  const status = input.status;
  if (status !== "approved" && status !== "declined" && status !== "suggested") throw new FacilitiesError("Approve or decline the lesson.");
  const text = typeof input.lesson === "string" ? input.lesson.trim() : null;
  if (text !== null && (!text || text.length > 2000)) throw new FacilitiesError("A lesson is one to 2,000 characters.");
  await mustBeStaff(userId);
  const [r] = await asUser(userId, (q) => q(`UPDATE facilities_lessons SET status = $2, lesson = coalesce($3, lesson), decided_by = CASE WHEN $2 = 'suggested' THEN NULL ELSE wf_me() END,
      decided_at = CASE WHEN $2 = 'suggested' THEN NULL ELSE now() END WHERE id = $1 RETURNING id`, [id, status, text]));
  if (!r) throw new FacilitiesError("No lesson with that id.", 404);
  return (await listLessons(userId)).find((l) => l.id === id)!;
}
