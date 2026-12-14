// A school's Startup Journey worksheets (./model.ts): start one, save answers as you type, mark it done, send it to
// Wildflower through Support@, remove it. Who may see or change which school's worksheets is decided in Postgres
// (sql/032_worksheets_and_album_prefill.sql).

import { asUser, type Q } from "../db";
import { profile } from "../plan/facts";
import { createRequest } from "../support/service";
import { WORKSHEETS, asText, cleanAnswers, fieldsOf, worksheet, type Worksheet } from "./model";

export class WorksheetError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Person { userId: string; email: string; name?: string | null }

const run = <T>(userId: string, fn: (q: Q) => Promise<T>) => asUser(userId, fn);
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

function shape(r: any) {
  const w = worksheet(r.kind);
  return {
    id: r.id, schoolKey: r.school_key, schoolName: r.school_name, kind: r.kind, title: r.title,
    answers: r.answers ?? {}, status: r.status as "working" | "done", sentRequestId: r.sent_request_id ?? null,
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
  const [r] = await run(userId, (q) => q("SELECT * FROM school_worksheets WHERE id = $1", [id]));
  if (!r) throw new WorksheetError(404, "No such worksheet, or it isn't one of your school's.");
  return { worksheet: shape(r), definition: worksheet(r.kind) };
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
