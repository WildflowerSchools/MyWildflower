// The signed-in reader's own corner of the Library: resources they wrote, submitted or look after as
// steward, and the resources they bookmarked. (Bookmarks are the Library's own; Wisdom had none.)
import { Router } from "express5";
import { z } from "zod";
import { and, bookmarks, chatTurns, desc, eq, getDb, inArray, itemFlags, itemMeta, items, jobs, placements, subjobs, sql, users } from "../../db/index.js";
import { actor, requireUser } from "../auth.js";
import { applyMetaPatch, CurationError } from "../services/curation.js";
import { itemSelect, toSummary, visibleWhere, type ItemRow } from "../services/items.js";
import { markReviewed, setSteward } from "../services/stewardship.js";
import { nativeEditRoutes, publishNative } from "./native.js";

export const mineRouter = Router();
mineRouter.use(requireUser);

/**
 * Resources this person wrote (credited to them by name, which is how resources brought over from
 * Connected record their author), submitted through the Library (any status), or stewards.
 */
/**
 * The resources that are this person's: they added or shared it here, they look after it as steward, or it
 * is credited to them by name (how resources brought over from Connected record their author).
 */
function ownsWhere(me: { id: string; name: string }) {
  const name = me.name.trim().toLowerCase();
  const authorName = sql`lower(btrim(regexp_replace(coalesce(${itemMeta.displayAuthor}, ${items.authorName}, ''), '\\s+', ' ', 'g')))`;
  return and(sql`${items.removedAt} is null`, sql`(${items.authorUserId} = ${me.id} or ${itemMeta.stewardUserId} = ${me.id} or (${name} <> '' and ${authorName} = ${name} and ${items.status} in ('published', 'retired')))`);
}

/** A resource is due for a look when no one has reviewed it in a year. */
const REVIEW_DUE_DAYS = 365;

/**
 * Everything about the person's resources in one list: where each stands (waiting for review, declined
 * with the staff note, flagged by readers, due for a review), how it is doing (views, helpful votes,
 * bookmarks) and where it sits on the map.
 */
mineRouter.get("/resources", async (req, res) => {
  const me = req.wisdomUser!;
  const name = me.name.trim().toLowerCase();
  const db = getDb();
  const rows = await db
    .select({ ...itemSelect, status: items.status, authorUserId: items.authorUserId, stewardUserId: itemMeta.stewardUserId, declineNote: items.declineNote, sourceKind: items.sourceKind, nativeKind: items.nativeKind, publishedAt: items.publishedAt, reviewedAt: itemMeta.reviewedAt, reviewStatus: itemMeta.reviewStatus, hidden: itemMeta.hidden, clicks30d: itemMeta.wfClicks30d, helpfulYes: itemMeta.wfHelpfulYes, helpfulNo: itemMeta.wfHelpfulNo })
    .from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id))
    .where(ownsWhere(me))
    .orderBy(desc(sql`coalesce(${items.sourceUpdatedAt}, ${items.publishedAt})`)).limit(200);
  const ids = rows.map((r) => r.id);
  const flags = ids.length ? await db.select({ itemId: itemFlags.itemId, note: itemFlags.note, createdAt: itemFlags.createdAt }).from(itemFlags).where(and(inArray(itemFlags.itemId, ids), sql`${itemFlags.resolvedAt} is null`)).orderBy(desc(itemFlags.createdAt)) : [];
  const marks = ids.length ? await db.select({ itemId: bookmarks.itemId, n: sql<number>`count(*)::int` }).from(bookmarks).where(inArray(bookmarks.itemId, ids)).groupBy(bookmarks.itemId) : [];
  const pl = ids.length ? await db.select({ itemId: placements.itemId, key: subjobs.key, name: subjobs.name, jobName: jobs.name, isPrimary: placements.isPrimary }).from(placements).innerJoin(subjobs, eq(subjobs.id, placements.subjobId)).innerJoin(jobs, eq(jobs.id, subjobs.jobId)).where(inArray(placements.itemId, ids)) : [];
  const stewardIds = [...new Set(rows.map((r) => r.stewardUserId).filter((x): x is string => !!x))];
  const stewards = stewardIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, stewardIds)) : [];
  const markOf = new Map(marks.map((m) => [m.itemId, m.n]));
  const due = Date.now() - REVIEW_DUE_DAYS * 86_400_000;
  res.json({
    resources: rows.map((r) => {
      const place = pl.filter((p) => p.itemId === r.id).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))[0];
      const reviewedOrPublished = r.reviewedAt ?? r.publishedAt;
      return {
        ...toSummary(r as unknown as ItemRow),
        status: r.status,
        roles: [
          ...(r.authorUserId === me.id ? [r.status === "published" ? "added" : "submitted"] : []),
          ...(r.authorUserId !== me.id && (r.status === "published" || r.status === "retired") && r.author?.replace(/\s+/g, " ").trim().toLowerCase() === name ? ["wrote"] : []),
          ...(r.stewardUserId === me.id ? ["steward"] : []),
        ],
        ...(r.status === "declined" && r.declineNote ? { staffNote: r.declineNote } : {}),
        // Held in the Library (added here or brought over from Connected), so it can be edited here.
        editable: r.sourceKind === "native",
        nativeKind: r.nativeKind,
        hidden: !!r.hidden,
        markedDated: r.reviewStatus === "dated",
        flags: flags.filter((f) => f.itemId === r.id).map((f) => ({ note: f.note, at: f.createdAt.toISOString() })),
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        reviewDue: r.status === "published" && (!reviewedOrPublished || reviewedOrPublished.getTime() < due),
        clicks30d: r.clicks30d ?? 0,
        helpful: { yes: r.helpfulYes ?? 0, no: r.helpfulNo ?? 0 },
        bookmarks: markOf.get(r.id) ?? 0,
        place: place ? { key: place.key, name: place.name, jobName: place.jobName } : null,
        steward: stewards.find((x) => x.id === r.stewardUserId)?.name ?? null,
      };
    }),
  });
});

/** Only the person a resource belongs to gets past this; anyone else sees it as not there. */
async function ownerGuard(req: any, res: any, next: () => void) {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) { res.status(404).json({ error: "Not found" }); return; }
  const [row] = await getDb().select({ id: items.id, sourceKind: items.sourceKind }).from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id)).where(and(eq(items.id, id.data), ownsWhere(req.wisdomUser!)));
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  if (row.sourceKind !== "native") { res.status(409).json({ error: "This resource is still being brought over from Connected. Once it has moved, you can edit it here." }); return; }
  next();
}
const ownerOnly = async (req: any, res: any, next: () => void) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const [row] = id.success ? await getDb().select({ id: items.id }).from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id)).where(and(eq(items.id, id.data), ownsWhere(req.wisdomUser!))) : [];
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  next();
};
const fail = (res: any, e: unknown) => { if (e instanceof CurationError) { res.status(e.status).json({ error: e.message }); return; } throw e; };

// Editing: the same screens and rules staff use, limited to the person's own resources.
const editRouter = Router();
nativeEditRoutes(editRouter, ownerGuard);
mineRouter.use("/resources", editRouter);

/** "I have checked it and it stands": records the review and closes readers' open flags on it. */
mineRouter.post("/resources/:id/reviewed", ownerOnly, async (req, res) => {
  try { res.json(await markReviewed(String(req.params.id), actor(req), "by its author or steward")); } catch (e) { fail(res, e); }
});
/** Mark it out of date (it stays searchable but leaves Start here and Most used), or take that back. */
mineRouter.post("/resources/:id/dated", ownerOnly, async (req, res) => {
  const b = z.object({ dated: z.boolean() }).parse(req.body ?? {});
  try { await applyMetaPatch(String(req.params.id), { reviewStatus: b.dated ? "dated" : "keep" }, actor(req)); res.json({ ok: true }); } catch (e) { fail(res, e); }
});
/** Take a resource held in the Library off the map, or put it back. Staff can still see and restore it. */
mineRouter.post("/resources/:id/retire", ownerOnly, async (req, res) => {
  const b = z.object({ retired: z.boolean() }).parse(req.body ?? {});
  const db = getDb(); const id = String(req.params.id);
  const [it] = await db.select({ status: items.status, sourceKind: items.sourceKind }).from(items).where(eq(items.id, id));
  if (it?.sourceKind !== "native") { res.status(409).json({ error: "This resource is still being brought over from Connected. Ask staff to retire it." }); return; }
  if (b.retired ? it.status !== "published" : it.status !== "retired") { res.status(400).json({ error: b.retired ? "Only a published resource can be retired." : "Only a retired resource can be put back." }); return; }
  await db.update(items).set({ status: b.retired ? "retired" : "published" }).where(eq(items.id, id));
  if (!b.retired) await publishNative(id);
  res.json({ ok: true });
});
/** Hand the resource to someone else to look after (anyone who has used the Library), or stop stewarding it. */
mineRouter.post("/resources/:id/steward", ownerOnly, async (req, res) => {
  const b = z.object({ userId: z.string().uuid().nullable() }).parse(req.body ?? {});
  try { res.json(await setSteward(String(req.params.id), { userId: b.userId }, actor(req))); } catch (e) { fail(res, e); }
});
/** People who could look after a resource: anyone who has signed in to the Library, by name (no addresses). */
mineRouter.get("/people", async (req, res) => {
  const q = String(req.query.q ?? "").trim().toLowerCase();
  if (q.length < 2) { res.json({ people: [] }); return; }
  const rows = await getDb().select({ id: users.id, name: users.name, role: users.role }).from(users).where(sql`lower(${users.name}) like ${`%${q.replace(/[%_\\]/g, "")}%`}`).orderBy(users.name).limit(10);
  res.json({ people: rows.map((r) => ({ id: r.id, name: r.name, staff: r.role === "staff" })) });
});

const titleOf = sql<string>`coalesce(${itemMeta.displayTitle}, ${items.title})`;

/**
 * Gaps near the person's work: questions asked in the last 90 days that drew on their resources but that
 * the Library could not fully answer. Only the question is shown, never who asked it.
 */
mineRouter.get("/gaps", async (req, res) => {
  const me = req.wisdomUser!;
  const db = getDb();
  const mine = await db.select({ id: items.id, title: titleOf }).from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id)).where(ownsWhere(me)).limit(200);
  if (!mine.length) { res.json({ gaps: [] }); return; }
  const turns = await db.select({ question: chatTurns.question, citations: chatTurns.citations, createdAt: chatTurns.createdAt }).from(chatTurns)
    .where(and(eq(chatTurns.covered, false), sql`${chatTurns.createdAt} > now() - interval '90 days'`, sql`exists (select 1 from jsonb_array_elements(${chatTurns.citations}) c where c->>'itemId' in (${sql.join(mine.map((m) => sql`${m.id}`), sql`, `)}))`))
    .orderBy(desc(chatTurns.createdAt)).limit(20);
  const ids = new Set(mine.map((m) => m.id));
  res.json({ gaps: turns.map((t) => ({ question: t.question, at: t.createdAt.toISOString(), near: t.citations.filter((c) => ids.has(c.itemId)).map((c) => ({ id: c.itemId, title: c.title })) })) });
});
/** This person's bookmarks, newest first (only those they can still see). */
mineRouter.get("/bookmarks", async (req, res) => {
  const me = req.wisdomUser!;
  const rows = await getDb().select({ ...itemSelect, savedAt: bookmarks.createdAt })
    .from(bookmarks).innerJoin(items, eq(items.id, bookmarks.itemId)).leftJoin(itemMeta, eq(itemMeta.itemId, items.id))
    .where(and(eq(bookmarks.userId, me.id), visibleWhere(me.role === "staff")))
    .orderBy(desc(bookmarks.createdAt)).limit(500);
  res.json({ bookmarks: rows.map((r) => ({ ...toSummary(r as unknown as ItemRow), savedAt: r.savedAt.toISOString() })) });
});

const itemId = z.string().uuid();

mineRouter.get("/bookmarks/:itemId", async (req, res) => {
  const id = itemId.parse(req.params.itemId);
  const [row] = await getDb().select({ at: bookmarks.createdAt }).from(bookmarks).where(and(eq(bookmarks.userId, req.wisdomUser!.id), eq(bookmarks.itemId, id)));
  res.json({ bookmarked: Boolean(row) });
});

mineRouter.put("/bookmarks/:itemId", async (req, res) => {
  const id = itemId.parse(req.params.itemId);
  const [visible] = await getDb().select({ id: items.id }).from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id)).where(and(eq(items.id, id), visibleWhere(req.wisdomUser!.role === "staff")));
  if (!visible) { res.status(404).json({ error: "That resource is not in the Library." }); return; }
  await getDb().insert(bookmarks).values({ userId: req.wisdomUser!.id, itemId: id }).onConflictDoNothing();
  res.json({ bookmarked: true });
});

mineRouter.delete("/bookmarks/:itemId", async (req, res) => {
  const id = itemId.parse(req.params.itemId);
  await getDb().delete(bookmarks).where(and(eq(bookmarks.userId, req.wisdomUser!.id), eq(bookmarks.itemId, id)));
  res.json({ bookmarked: false });
});
