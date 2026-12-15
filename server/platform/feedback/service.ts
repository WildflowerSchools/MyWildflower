// App feedback: the notes people send from the "App feedback" button (MyWildflower and facilities)
// and the review queue administrators work through. The web routes (./routes.ts) and Claude's tools
// (./tools.ts) both call these functions as the signed-in person; the rules about who may see or
// change what are in Postgres (sql/002_feedback.sql), so nothing here filters by user.

import { asUser } from "../db";

export const SOURCES = ["mywildflower", "facilities", "board"] as const;
export const CATEGORIES = ["bug", "question", "suggestion", "other"] as const;
export const STATUSES = ["open", "in_progress", "resolved", "dismissed"] as const;
export type Source = typeof SOURCES[number];
export type Category = typeof CATEGORIES[number];
export type Status = typeof STATUSES[number];

export const MAX_SCREENSHOT = 1_000_000;

export class FeedbackError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface Reporter { userId: string; email: string; name?: string | null }

export interface NewFeedback {
  source: string; category: string; message: string;
  pageUrl?: unknown; pagePath?: unknown; pageTitle?: unknown;
  screenshot?: unknown; context?: unknown;
  /** Optional: the same id sent again by the same person gives back the note already sent instead of a second one. */
  requestId?: unknown;
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);

export async function createFeedback(who: Reporter, f: NewFeedback): Promise<{ id: string }> {
  if (!SOURCES.includes(f.source as Source)) throw new FeedbackError(400, "Unknown part of the app.");
  if (!CATEGORIES.includes(f.category as Category)) throw new FeedbackError(400, "Choose bug, question, suggestion or other.");
  const message = typeof f.message === "string" ? f.message.trim() : "";
  if (!message) throw new FeedbackError(400, "Write a note first.");
  if (message.length > 10_000) throw new FeedbackError(400, "That note is too long (10,000 characters at most).");
  let screenshot: string | null = null;
  if (typeof f.screenshot === "string" && f.screenshot) {
    if (!f.screenshot.startsWith("data:image/jpeg;base64,")) throw new FeedbackError(400, "The screenshot must be a JPEG.");
    if (f.screenshot.length > MAX_SCREENSHOT) throw new FeedbackError(413, "The screenshot is too large.");
    screenshot = f.screenshot;
  }
  let context: Record<string, unknown> = {};
  if (f.context && typeof f.context === "object" && !Array.isArray(f.context)) {
    const text = JSON.stringify(f.context);
    if (text.length <= 20_000) context = JSON.parse(text);
  }
  const requestId = typeof f.requestId === "string" && /^[\w.:-]{1,100}$/.test(f.requestId) ? f.requestId : null;
  if (requestId) context.requestId = requestId;
  return asUser(who.userId, async (q) => {
    if (requestId) {
      const [sent] = await q<{ id: string }>("SELECT id FROM app_feedback WHERE created_by = $1 AND context->>'requestId' = $2 LIMIT 1", [who.userId, requestId]);
      if (sent) return { id: sent.id };
    }
    const [row] = await q<{ id: string }>(
      `INSERT INTO app_feedback (source, created_by, reporter_email, reporter_name, category, message, page_url, page_path, page_title, screenshot_data_url, context)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [f.source, who.userId, who.email.toLowerCase(), who.name ?? null, f.category, message,
       str(f.pageUrl, 2000), str(f.pagePath, 2000), str(f.pageTitle, 500), screenshot, JSON.stringify(context)],
    );
    return { id: row.id };
  });
}

export async function isFeedbackAdmin(userId: string): Promise<boolean> {
  const [r] = await asUser(userId, (q) => q<{ ok: boolean }>("SELECT wf_is_feedback_admin() AS ok"));
  return !!r?.ok;
}

export interface ListOptions {
  status?: string | string[]; // default: open and in_progress; "all" for every status
  category?: string | string[];
  source?: string | string[];
  search?: string;
  page?: number; limit?: number;
}

const listOf = (v: string | string[] | undefined, allowed: readonly string[]) => {
  if (v === undefined || v === "") return null;
  const items = (Array.isArray(v) ? v : String(v).split(",")).map((s) => s.trim()).filter(Boolean);
  const bad = items.filter((s) => !allowed.includes(s));
  if (bad.length) throw new FeedbackError(400, `Unknown value: ${bad.join(", ")}`);
  return items.length ? items : null;
};

const COLUMNS = `f.id, f.source, f.category, f.status, f.message, f.page_url, f.page_path, f.page_title,
  f.reporter_email, f.reporter_name, f.created_by, f.admin_notes, f.resolved_at, f.created_at, f.updated_at,
  (f.screenshot_data_url IS NOT NULL) AS has_screenshot, f.roadmap_item_id,
  (SELECT r.title FROM roadmap_items r WHERE r.id = f.roadmap_item_id) AS roadmap_title,
  (SELECT r.code FROM roadmap_items r WHERE r.id = f.roadmap_item_id) AS roadmap_code`;

/** The queue (administrators and program staff see every note; anyone else sees their own), newest first. */
export async function listFeedback(userId: string, o: ListOptions = {}) {
  const status = o.status === "all" ? null : listOf(o.status ?? ["open", "in_progress"], STATUSES);
  const category = listOf(o.category, CATEGORIES);
  const source = listOf(o.source, SOURCES);
  const limit = Math.min(Math.max(Math.trunc(o.limit ?? 25), 1), 100);
  const page = Math.max(Math.trunc(o.page ?? 1), 1);
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace("?", `$${params.length}`)); };
  if (status) add("f.status = ANY(?)", status);
  if (category) add("f.category = ANY(?)", category);
  if (source) add("f.source = ANY(?)", source);
  if (o.search?.trim()) {
    params.push(`%${o.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const n = `$${params.length}`;
    where.push(`(f.message ILIKE ${n} OR f.page_title ILIKE ${n} OR f.admin_notes ILIKE ${n} OR f.reporter_email ILIKE ${n} OR f.reporter_name ILIKE ${n})`);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return asUser(userId, async (q) => {
    const [{ total }] = await q<{ total: number }>(`SELECT count(*)::int AS total FROM app_feedback f ${w}`, params);
    const items = await q(`SELECT ${COLUMNS} FROM app_feedback f ${w} ORDER BY f.created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    const [{ ok, staff }] = await q<{ ok: boolean; staff: boolean }>("SELECT wf_is_feedback_admin() AS ok, wf_is_program_staff() AS staff");
    return { items: items.map(shape), total, page, limit, isAdmin: ok, canSeeAll: ok || staff };
  });
}

export async function getFeedback(userId: string, id: string, withScreenshot = true) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new FeedbackError(404, "No such feedback.");
  return asUser(userId, async (q) => {
    const [row] = await q(`SELECT ${COLUMNS}, f.context${withScreenshot ? ", f.screenshot_data_url" : ""} FROM app_feedback f WHERE f.id = $1`, [id]);
    if (!row) throw new FeedbackError(404, "No such feedback.");
    return { ...shape(row), context: row.context, screenshot: withScreenshot ? row.screenshot_data_url ?? null : undefined };
  });
}

export async function updateFeedback(userId: string, id: string, changes: { status?: unknown; adminNotes?: unknown; roadmapItemId?: unknown }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new FeedbackError(404, "No such feedback.");
  const sets: string[] = [];
  const params: unknown[] = [id];
  if (changes.status !== undefined) {
    if (!STATUSES.includes(changes.status as Status)) throw new FeedbackError(400, "Status must be open, in_progress, resolved or dismissed.");
    params.push(changes.status); sets.push(`status = $${params.length}`);
  }
  if (changes.adminNotes !== undefined) {
    const notes = changes.adminNotes === null ? null : String(changes.adminNotes);
    if (notes && notes.length > 10_000) throw new FeedbackError(400, "Admin notes are too long (10,000 characters at most).");
    params.push(notes && notes.trim() ? notes : null); sets.push(`admin_notes = $${params.length}`);
  }
  if (changes.roadmapItemId !== undefined) {
    const rid = changes.roadmapItemId === null || changes.roadmapItemId === "" ? null : String(changes.roadmapItemId);
    if (rid !== null && !/^[0-9a-f-]{36}$/i.test(rid)) throw new FeedbackError(400, "No such roadmap item.");
    params.push(rid); sets.push(`roadmap_item_id = $${params.length}`);
  }
  if (!sets.length) throw new FeedbackError(400, "Nothing to change.");
  return asUser(userId, async (q) => {
    const [ok] = await q<{ ok: boolean }>("SELECT wf_is_feedback_admin() AS ok");
    if (!ok?.ok) throw new FeedbackError(403, "Only MyWildflower administrators can change feedback.");
    const [row] = await q(`UPDATE app_feedback f SET ${sets.join(", ")} WHERE f.id = $1 RETURNING ${COLUMNS}`, params);
    if (!row) throw new FeedbackError(404, "No such feedback.");
    return shape(row);
  });
}

function shape(r: any) {
  return {
    id: r.id, source: r.source, category: r.category, status: r.status, message: r.message,
    pageUrl: r.page_url, pagePath: r.page_path, pageTitle: r.page_title,
    reporter: { userId: r.created_by, email: r.reporter_email, name: r.reporter_name },
    adminNotes: r.admin_notes, hasScreenshot: r.has_screenshot,
    roadmapItem: r.roadmap_item_id ? { id: r.roadmap_item_id, code: r.roadmap_code, title: r.roadmap_title } : null,
    resolvedAt: r.resolved_at, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
