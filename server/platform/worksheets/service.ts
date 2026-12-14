// A school's Startup Journey worksheets (./model.ts): start one, save answers as you type, mark it done, send it to
// Wildflower through Support@, remove it. Who may see or change which school's worksheets is decided in Postgres
// (sql/032_worksheets_and_album_prefill.sql).

import { asSystem, asUser, type Q } from "../db";
import { FieldGuideError, fieldGuide, fieldGuideConfigured } from "../fieldguide";
import { fieldGuideSchool } from "../plan/staff";
import { profile } from "../plan/facts";
import { createRequest } from "../support/service";
import { WORKSHEETS, asText, cleanAnswers, fieldsOf, worksheet, type Worksheet } from "./model";

export class WorksheetError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Person { userId: string; email: string; name?: string | null }

const dayOf = (d: unknown): string | null => d instanceof Date ? d.toISOString().slice(0, 10) : d == null ? null : String(d).slice(0, 10);
const run = <T>(userId: string, fn: (q: Q) => Promise<T>) => asUser(userId, fn);
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

function shape(r: any) {
  const w = worksheet(r.kind);
  return {
    id: r.id, schoolKey: r.school_key, schoolName: r.school_name, kind: r.kind, title: r.title,
    answers: r.answers ?? {}, status: r.status as "working" | "done", sentRequestId: r.sent_request_id ?? null,
    confirmation: r.confirmed_name ? { name: r.confirmed_name, on: dayOf(r.confirmed_on), by: r.confirmed_by ?? null, inFieldGuide: !!r.fg_saved_at } : null,
    createdAt: r.created_at, updatedAt: r.updated_at,
    answered: w ? fieldsOf(w).filter((f) => (r.answers ?? {})[f.id] !== undefined).length : 0,
    questions: w ? fieldsOf(w).length : 0,
  };
}

async function canUse(q: Q, schoolKey: string) {
  const [r] = await q<{ ok: boolean }>("SELECT (wf_is_support_team() OR $1 IN (SELECT wf_my_school_keys())) AS ok", [schoolKey]);
  if (!r?.ok) throw new WorksheetError(403, "You can only see and change your own school's worksheets.");
}

const mustKind = (kind: unknown): Worksheet => {
  const w = typeof kind === "string" ? worksheet(kind) : null;
  if (!w) throw new WorksheetError(404, "No such worksheet.");
  return w;
};

/** The worksheets Wildflower offers (questions included). */
export const definitions = () => ({ worksheets: WORKSHEETS });

/** A school's worksheets, newest first, with the ones it can start. */
export async function list(userId: string, schoolKey: string) {
  const rows = await run(userId, async (q) => {
    await canUse(q, schoolKey);
    return q("SELECT * FROM school_worksheets WHERE school_key = $1 ORDER BY created_at DESC", [schoolKey]);
  });
  return {
    worksheets: rows.map(shape),
    available: WORKSHEETS.map((w) => ({ kind: w.kind, title: w.title, about: w.about, stages: w.stages, many: w.many, started: rows.some((r) => r.kind === w.kind) })),
  };
}

export async function get(userId: string, id: string) {
  if (!isId(id)) throw new WorksheetError(404, "No such worksheet.");
  const [r, team] = await run(userId, async (q) => [
    (await q("SELECT * FROM school_worksheets WHERE id = $1", [id]))[0],
    !!(await q<{ ok: boolean }>("SELECT wf_is_support_team() AS ok"))[0]?.ok,
  ] as const);
  if (!r) throw new WorksheetError(404, "No such worksheet, or it isn't one of your school's.");
  // Wildflower's support team confirms the name on the school's name proposal (Filings waits on it).
  return { worksheet: shape(r), definition: worksheet(r.kind), canConfirmName: team && r.kind === "name-proposal" };
}

/** Answers that start from the school's profile (Field Guide's values when linked). Empty when it can't be read. */
async function fromProfile(who: Person, w: Worksheet, schoolKey: string): Promise<Record<string, unknown>> {
  const wanted = fieldsOf(w).filter((f) => f.fromProfile);
  if (!wanted.length) return {};
  try {
    const p = await profile({ userId: who.userId, email: who.email, name: who.name ?? null }, schoolKey);
    const out: Record<string, unknown> = {};
    for (const f of wanted) {
      const v = p.answers?.[f.fromProfile!];
      if (v === undefined || v === null || v === "") continue;
      out[f.id] = f.fromProfile === "firstYear" ? `Fall ${v}` : String(v);
    }
    return out;
  } catch { return {}; }
}

/** Start a worksheet for a school. A one-per-school worksheet already started is returned as it is. */
export async function start(who: Person, b: { schoolKey?: unknown; schoolName?: unknown; kind?: unknown }) {
  const schoolKey = typeof b.schoolKey === "string" ? b.schoolKey.trim() : "";
  if (!schoolKey) throw new WorksheetError(400, "Which school is this for?");
  const w = mustKind(b.kind);
  const schoolName = typeof b.schoolName === "string" ? b.schoolName.trim().slice(0, 300) || null : null;
  const existing = await run(who.userId, async (q) => {
    await canUse(q, schoolKey);
    return w.many ? null : (await q("SELECT * FROM school_worksheets WHERE school_key = $1 AND kind = $2 ORDER BY created_at LIMIT 1", [schoolKey, w.kind]))[0];
  });
  if (existing) return { worksheet: shape(existing), definition: w, existed: true };
  const answers = cleanAnswers(w, await fromProfile(who, w, schoolKey));
  const when = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  const title = w.many ? `${w.title}, ${when}` : w.title;
  const [r] = await run(who.userId, (q) => q(
    `INSERT INTO school_worksheets (school_key, school_name, kind, title, answers, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, wf_me(), wf_me()) RETURNING *`,
    [schoolKey, schoolName, w.kind, title, JSON.stringify(answers)]));
  return { worksheet: shape(r), definition: w, existed: false };
}

/** Save answers (all of them: what's left out is cleared), and optionally the title or status. */
export async function save(userId: string, id: string, b: { answers?: unknown; title?: unknown; status?: unknown }) {
  const cur = await get(userId, id);
  const w = mustKind(cur.worksheet.kind);
  const answers = b.answers === undefined ? cur.worksheet.answers : cleanAnswers(w, b.answers);
  const title = typeof b.title === "string" && b.title.trim() ? b.title.trim().slice(0, 300) : cur.worksheet.title;
  const status = b.status === undefined ? cur.worksheet.status : b.status === "done" ? "done" : b.status === "working" ? "working" : null;
  if (!status) throw new WorksheetError(400, "A worksheet is either working or done.");
  const [r] = await run(userId, (q) => q(
    "UPDATE school_worksheets SET answers = $2, title = $3, status = $4, updated_by = wf_me(), updated_at = now() WHERE id = $1 RETURNING *",
    [id, JSON.stringify(answers), title, status]));
  if (!r) throw new WorksheetError(404, "No such worksheet, or it isn't one of your school's.");
  return { worksheet: shape(r), definition: w };
}

/** Send the worksheet to Wildflower as a Support@ request (for advice, or to share a final decision). */
export async function send(who: Person, id: string, b: { note?: unknown; pagePath?: unknown } = {}) {
  const cur = await get(who.userId, id);
  const w = mustKind(cur.worksheet.kind);
  if (!w.send) throw new WorksheetError(400, "This worksheet isn't sent to Wildflower.");
  const answers = cur.worksheet.answers as Record<string, unknown>;
  const body = asText(w, answers);
  if (!body.trim()) throw new WorksheetError(400, "Fill in some of the worksheet before sending it.");
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 5000) : "";
  const name = (answers.finalName ?? answers.topChoice ?? "") as string;
  const req = await createRequest(who, {
    schoolKey: cur.worksheet.schoolKey, schoolName: cur.worksheet.schoolName ?? undefined, topic: w.send.topic,
    title: `${w.send.summary}${name ? `: ${name}` : ""}`.slice(0, 300),
    body: `${note ? `${note}\n\n` : ""}${body}`,
    pagePath: typeof b.pagePath === "string" ? b.pagePath : `/school/${cur.worksheet.schoolKey}/documents/worksheets/${id}`,
  });
  await run(who.userId, (q) => q("UPDATE school_worksheets SET sent_request_id = $2, updated_at = now() WHERE id = $1", [id, req.id]));
  return { request: { id: req.id, number: req.number, title: req.title }, worksheet: (await get(who.userId, id)).worksheet };
}

export async function remove(userId: string, id: string) {
  if (!isId(id)) throw new WorksheetError(404, "No such worksheet.");
  const gone = await run(userId, (q) => q("DELETE FROM school_worksheets WHERE id = $1 RETURNING id", [id]));
  if (!gone.length) throw new WorksheetError(404, "No such worksheet, or it isn't one of your school's.");
  return { removed: true };
}

/* ---------- Wildflower confirms the school's name ---------- */

const NAME_SOURCE = "MyWildflower name proposal (confirmed by Wildflower)";

/** Sends a confirmation to Field Guide as the staff member who made it. Never throws; says whether it got there. */
async function confirmationToFieldGuide(id: string, schoolKey: string, userId: string, c: { name: string; on: string; by: string }): Promise<string | null> {
  if (!fieldGuideConfigured()) return null;
  const fg = await fieldGuideSchool(userId, schoolKey).catch(() => null);
  // The school's Field Guide record is found through its people's menu, so from a staff member's account it often
  // isn't: then it goes the next time someone at the school opens Filings (resendConfirmation).
  if (!fg) return "Confirmed. It goes to Field Guide the next time someone at the school opens Filings.";
  try {
    await fieldGuide("POST", `/schools/${fg}/name-confirmation`, { body: { name: c.name, confirmedOn: c.on, source: NAME_SOURCE }, actingFor: c.by });
    await asSystem((q) => q("UPDATE platform.school_worksheets SET fg_saved_at = now() WHERE id = $1", [id]));
    return null;
  } catch (e) {
    if (e instanceof FieldGuideError && e.status === 403) return "Confirmed in MyWildflower. Field Guide takes a confirmed name only from Wildflower staff with a Field Guide account, so it wasn't recorded there.";
    if (e instanceof FieldGuideError && e.status === 404) return "Confirmed in MyWildflower. Field Guide doesn't take confirmed names yet; it will be sent once it does.";
    return "Confirmed in MyWildflower. Field Guide couldn't be reached; it will be sent again later.";
  }
}

/**
 * The support team confirms the school's name (the final name on the proposal, or the one they give). Filings won't
 * let the school file incorporation until this is done.
 */
export async function confirmName(who: Person, id: string, b: { name?: unknown; on?: unknown } = {}) {
  const cur = await get(who.userId, id);
  if (cur.worksheet.kind !== "name-proposal") throw new WorksheetError(400, "Only a school name proposal confirms a name.");
  if (!cur.canConfirmName) throw new WorksheetError(403, "Only Wildflower's support team confirms a school's name.");
  const answers = cur.worksheet.answers as Record<string, unknown>;
  const given = typeof b.name === "string" ? b.name.trim() : "";
  const name = (given || String(answers.finalName ?? "").trim()).slice(0, 200);
  if (!name) throw new WorksheetError(400, "The proposal has no final name yet. Type the name you're confirming.");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const on = typeof b.on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.on) ? b.on : today;
  await run(who.userId, (q) => q(
    "UPDATE school_worksheets SET confirmed_name = $2, confirmed_on = $3, confirmed_by = $4, fg_saved_at = NULL, updated_by = wf_me(), updated_at = now() WHERE id = $1",
    [id, name, on, who.email]));
  const message = await confirmationToFieldGuide(id, cur.worksheet.schoolKey, who.userId, { name, on, by: who.email });
  return { ...(await get(who.userId, id)), fieldGuideMessage: message };
}

/** The confirmed name for a school, as MyWildflower recorded it (Filings reads Field Guide first). */
export async function confirmedName(userId: string, schoolKey: string): Promise<{ id: string; name: string; on: string | null; by: string | null; fgSaved: boolean } | null> {
  const [r] = await run(userId, (q) => q(
    `SELECT id, confirmed_name, confirmed_on, confirmed_by, fg_saved_at FROM school_worksheets
      WHERE school_key = $1 AND kind = 'name-proposal' AND confirmed_name IS NOT NULL ORDER BY confirmed_on DESC NULLS LAST LIMIT 1`, [schoolKey]));
  return r ? { id: r.id, name: r.confirmed_name, on: dayOf(r.confirmed_on), by: r.confirmed_by, fgSaved: !!r.fg_saved_at } : null;
}

/** A confirmation Field Guide doesn't have yet is sent again (as the staff member who made it), when Filings is opened. */
export async function resendConfirmation(userId: string, schoolKey: string) {
  const c = await confirmedName(userId, schoolKey);
  if (!c || c.fgSaved || !c.by || !c.on) return;
  await confirmationToFieldGuide(c.id, schoolKey, userId, { name: c.name, on: c.on, by: c.by });
}
