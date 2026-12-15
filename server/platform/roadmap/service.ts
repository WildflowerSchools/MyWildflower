// Roadmap: the big pieces of WildflowerOS, one item per capability, which program staff and
// MyWildflower administrators vote up or down and comment on. The web routes (./routes.ts) and Claude's
// tools (./tools.ts) both call these functions as the signed-in person; who may see or change what is
// decided in Postgres (sql/004_roadmap.sql), so nothing here filters by user.

import { asSystem, asUser } from "../db";

export const AREAS = [
  { code: "S", name: "Shared core" },
  { code: "A", name: "Money" },
  { code: "B", name: "Governance and compliance" },
  { code: "C", name: "Families and enrollment" },
  { code: "D", name: "Communication" },
  { code: "E", name: "Know-how and toolkits" },
  { code: "F", name: "Classroom and staff" },
  { code: "G", name: "Foundation support" },
  { code: "X", name: "Other" },
] as const;
export const PRIORITIES = ["now", "next", "later"] as const;
export const STATUSES = ["idea", "planned", "building", "testing", "live", "paused"] as const;
const AREA_CODES = AREAS.map((a) => a.code) as readonly string[];

export class RoadmapError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface Person { userId: string; email: string; name?: string | null }

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const notFound = () => new RoadmapError(404, "No such roadmap item.");

/** What this person may do here. Anyone signed in can ask; only program staff and administrators see the roadmap. */
export async function access(userId: string) {
  return asUser(userId, async (q) => {
    const [r] = await q<{ admin: boolean; staff: boolean }>("SELECT wf_is_feedback_admin() AS admin, wf_is_program_staff() AS staff");
    const admin = !!r?.admin, staff = !!r?.staff;
    return { canView: admin || staff, canManage: admin, isAdmin: admin, isProgramStaff: staff };
  });
}

const ITEM_COLUMNS = `i.id, i.code, i.area, i.title, i.summary, i.priority, i.status, i.sort_order, i.created_at, i.updated_at,
  COALESCE((SELECT sum(CASE WHEN v.value > 0 THEN 1 ELSE 0 END) FROM roadmap_votes v WHERE v.item_id = i.id), 0)::int AS up,
  COALESCE((SELECT sum(CASE WHEN v.value < 0 THEN 1 ELSE 0 END) FROM roadmap_votes v WHERE v.item_id = i.id), 0)::int AS down,
  (SELECT v.value FROM roadmap_votes v WHERE v.item_id = i.id AND v.user_id = wf_me())::int AS my_vote,
  (SELECT count(*) FROM roadmap_comments c WHERE c.item_id = i.id)::int AS comments,
  (SELECT count(*) FROM app_feedback f WHERE f.roadmap_item_id = i.id)::int AS feedback`;

function shape(r: any) {
  return {
    id: r.id, code: r.code, area: r.area, title: r.title, summary: r.summary,
    priority: r.priority, status: r.status, sortOrder: r.sort_order,
    votes: { up: r.up, down: r.down, score: r.up - r.down, mine: r.my_vote ?? 0 },
    commentCount: r.comments, feedbackCount: r.feedback,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

async function requireView(q: any) {
  const [r] = await q("SELECT wf_can_see_roadmap() AS ok");
  if (!r?.ok) throw new RoadmapError(403, "The roadmap is for Wildflower program staff and administrators.");
}

/** Every roadmap item, in plan order, with vote counts and this person's own vote. */
export async function listItems(userId: string) {
  return asUser(userId, async (q) => {
    await requireView(q);
    const rows = await q(`SELECT ${ITEM_COLUMNS} FROM roadmap_items i ORDER BY i.sort_order, i.code NULLS LAST, i.created_at`);
    const [a] = await q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin");
    return { items: rows.map(shape), areas: AREAS, canManage: !!a?.admin };
  });
}

/** One item with its comments and the feedback notes linked to it. */
export async function getItem(userId: string, id: string) {
  if (!isId(id)) throw notFound();
  return asUser(userId, async (q) => {
    await requireView(q);
    const [row] = await q(`SELECT ${ITEM_COLUMNS} FROM roadmap_items i WHERE i.id = $1`, [id]);
    if (!row) throw notFound();
    const comments = await q(
      `SELECT c.id, c.body, c.author_name, c.author_email, c.created_by, c.created_at, (c.created_by = wf_me()) AS mine
         FROM roadmap_comments c WHERE c.item_id = $1 ORDER BY c.created_at`, [id]);
    const feedback = await q(
      `SELECT f.id, f.category, f.status, f.message, f.created_at FROM app_feedback f
        WHERE f.roadmap_item_id = $1 ORDER BY f.created_at DESC LIMIT 50`, [id]);
    return {
      ...shape(row),
      comments: comments.map((c: any) => ({
        id: c.id, body: c.body, author: { userId: c.created_by, name: c.author_name, email: c.author_email },
        mine: c.mine, createdAt: c.created_at,
      })),
      feedback: feedback.map((f: any) => ({
        id: f.id, category: f.category, status: f.status, createdAt: f.created_at,
        message: f.message.length > 200 ? `${f.message.slice(0, 200)}…` : f.message,
      })),
    };
  });
}

/** Vote up (1), down (-1), or take the vote back (0). */
export async function vote(userId: string, id: string, value: unknown) {
  if (!isId(id)) throw notFound();
  if (value !== 1 && value !== -1 && value !== 0) throw new RoadmapError(400, "A vote is 1 (up), -1 (down) or 0 (take it back).");
  return asUser(userId, async (q) => {
    await requireView(q);
    const [item] = await q("SELECT id FROM roadmap_items WHERE id = $1", [id]);
    if (!item) throw notFound();
    if (value === 0) await q("DELETE FROM roadmap_votes WHERE item_id = $1 AND user_id = wf_me()", [id]);
    else await q(
      `INSERT INTO roadmap_votes (item_id, user_id, value) VALUES ($1, wf_me(), $2)
       ON CONFLICT (item_id, user_id) DO UPDATE SET value = EXCLUDED.value`, [id, value]);
    const [row] = await q(`SELECT ${ITEM_COLUMNS} FROM roadmap_items i WHERE i.id = $1`, [id]);
    return shape(row);
  });
}

export async function addComment(who: Person, id: string, body: unknown) {
  if (!isId(id)) throw notFound();
  const text = typeof body === "string" ? body.trim() : "";
  if (!text) throw new RoadmapError(400, "Write a comment first.");
  if (text.length > 5000) throw new RoadmapError(400, "That comment is too long (5,000 characters at most).");
  return asUser(who.userId, async (q) => {
    await requireView(q);
    const [item] = await q("SELECT id FROM roadmap_items WHERE id = $1", [id]);
    if (!item) throw notFound();
    const [c] = await q(
      `INSERT INTO roadmap_comments (item_id, created_by, author_email, author_name, body)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
      [id, who.userId, who.email.toLowerCase(), who.name ?? null, text]);
    return { id: c.id, body: text, author: { userId: who.userId, name: who.name ?? null, email: who.email.toLowerCase() }, mine: true, createdAt: c.created_at };
  });
}

export async function deleteComment(userId: string, commentId: string) {
  if (!isId(commentId)) throw new RoadmapError(404, "No such comment.");
  return asUser(userId, async (q) => {
    const rows = await q("DELETE FROM roadmap_comments WHERE id = $1 RETURNING id", [commentId]);
    if (!rows.length) throw new RoadmapError(404, "No such comment, or it isn't yours to delete.");
    return { deleted: true };
  });
}

export interface ItemFields { area?: unknown; title?: unknown; summary?: unknown; priority?: unknown; status?: unknown; sortOrder?: unknown }

function fields(f: ItemFields, creating: boolean) {
  const out: Record<string, unknown> = {};
  if (f.area !== undefined || creating) {
    if (!AREA_CODES.includes(String(f.area ?? ""))) throw new RoadmapError(400, `Area must be one of ${AREA_CODES.join(", ")}.`);
    out.area = f.area;
  }
  if (f.title !== undefined || creating) {
    const t = typeof f.title === "string" ? f.title.trim() : "";
    if (!t || t.length > 200) throw new RoadmapError(400, "Give the item a title (200 characters at most).");
    out.title = t;
  }
  if (f.summary !== undefined) {
    const s = f.summary === null ? "" : String(f.summary);
    if (s.length > 5000) throw new RoadmapError(400, "The summary is too long (5,000 characters at most).");
    out.summary = s.trim();
  }
  if (f.priority !== undefined) {
    if (!PRIORITIES.includes(f.priority as any)) throw new RoadmapError(400, "Priority must be now, next or later.");
    out.priority = f.priority;
  }
  if (f.status !== undefined) {
    if (!STATUSES.includes(f.status as any)) throw new RoadmapError(400, `Status must be one of ${STATUSES.join(", ")}.`);
    out.status = f.status;
  }
  if (f.sortOrder !== undefined) {
    const n = Number(f.sortOrder);
    if (!Number.isInteger(n) || Math.abs(n) > 1_000_000) throw new RoadmapError(400, "Order must be a whole number.");
    out.sort_order = n;
  }
  return out;
}

async function requireAdmin(q: any) {
  const [r] = await q("SELECT wf_is_feedback_admin() AS ok");
  if (!r?.ok) throw new RoadmapError(403, "Only MyWildflower administrators can change the roadmap.");
}

export async function createItem(userId: string, f: ItemFields) {
  const vals = fields(f, true);
  return asUser(userId, async (q) => {
    await requireAdmin(q);
    const cols = [...Object.keys(vals), "created_by"];
    const params = [...Object.values(vals), userId];
    const [row] = await q(`INSERT INTO roadmap_items (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, params);
    const [full] = await q(`SELECT ${ITEM_COLUMNS} FROM roadmap_items i WHERE i.id = $1`, [row.id]);
    return shape(full);
  });
}

export async function updateItem(userId: string, id: string, f: ItemFields) {
  if (!isId(id)) throw notFound();
  const vals = fields(f, false);
  const keys = Object.keys(vals);
  if (!keys.length) throw new RoadmapError(400, "Nothing to change.");
  return asUser(userId, async (q) => {
    await requireAdmin(q);
    const rows = await q(`UPDATE roadmap_items SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1 RETURNING id`, [id, ...Object.values(vals)]);
    if (!rows.length) throw notFound();
    const [full] = await q(`SELECT ${ITEM_COLUMNS} FROM roadmap_items i WHERE i.id = $1`, [id]);
    return shape(full);
  });
}

// ---------- program staff, followed from Field Guide ----------

export interface StaffEntry { email: string; fgUserId?: string | null; name?: string | null }

/**
 * Replace the program staff list with Field Guide's (its users with role 'program_staff'), all at once.
 * Administrators only. An empty or unreadable list is refused and the current list is kept, so a failed
 * pull never takes everyone's access away. Returns who was added and removed.
 */
export async function syncProgramStaff(userId: string, entries: unknown) {
  if (!Array.isArray(entries) || !entries.length) throw new RoadmapError(400, "The program staff list is empty; nothing was changed.");
  if (entries.length > 500) throw new RoadmapError(400, "That list is too long (500 people at most).");
  const clean = new Map<string, StaffEntry>();
  for (const e of entries as any[]) {
    const email = typeof e?.email === "string" ? e.email.trim().toLowerCase() : "";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new RoadmapError(400, `Not an email address: ${String(e?.email ?? "")}`);
    clean.set(email, { email, fgUserId: e?.fgUserId != null ? String(e.fgUserId).slice(0, 100) : null, name: typeof e?.name === "string" ? e.name.slice(0, 200) : null });
  }
  const [admin] = await asUser(userId, (q) => q<{ ok: boolean }>("SELECT wf_is_feedback_admin() AS ok"));
  if (!admin?.ok) throw new RoadmapError(403, "Only MyWildflower administrators can update the program staff list.");
  // program_staff has no grants for the per-person role: the server writes it, after the check above.
  return asSystem(async (q) => {
    const before = (await q<{ email: string }>("SELECT email FROM program_staff")).map((r) => r.email);
    await q("DELETE FROM program_staff");
    for (const s of clean.values()) {
      await q("INSERT INTO program_staff (email, fg_user_id, name, source, synced_at) VALUES ($1, $2, $3, 'field_guide', now())", [s.email, s.fgUserId, s.name]);
    }
    const now = [...clean.keys()];
    return {
      count: now.length,
      added: now.filter((e) => !before.includes(e)),
      removed: before.filter((e) => !clean.has(e)),
    };
  });
}

/** The current program staff list (administrators only). */
export async function listProgramStaff(userId: string) {
  const [admin] = await asUser(userId, (q) => q<{ ok: boolean }>("SELECT wf_is_feedback_admin() AS ok"));
  if (!admin?.ok) throw new RoadmapError(403, "Only MyWildflower administrators can see the program staff list.");
  return asSystem(async (q) => {
    const rows = await q("SELECT email, fg_user_id, name, synced_at FROM program_staff ORDER BY email");
    return { count: rows.length, people: rows.map((r: any) => ({ email: r.email, fgUserId: r.fg_user_id, name: r.name, syncedAt: r.synced_at })) };
  });
}
