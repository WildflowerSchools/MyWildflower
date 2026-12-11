// The signed-in reader's own corner of the Library: resources they wrote, submitted or look after as
// steward, and the resources they bookmarked. (Bookmarks are the Library's own; Wisdom had none.)
import { Router } from "express5";
import { z } from "zod";
import { and, bookmarks, desc, eq, getDb, itemMeta, items, sql } from "../../db/index.js";
import { requireUser } from "../auth.js";
import { itemSelect, toSummary, visibleWhere, type ItemRow } from "../services/items.js";

export const mineRouter = Router();
mineRouter.use(requireUser);

/**
 * Resources this person wrote (credited to them by name, which is how resources brought over from
 * Connected record their author), submitted through the Library (any status), or stewards.
 */
mineRouter.get("/resources", async (req, res) => {
  const me = req.wisdomUser!;
  const name = me.name.trim().toLowerCase();
  const authorName = sql`lower(btrim(regexp_replace(coalesce(${itemMeta.displayAuthor}, ${items.authorName}, ''), '\\s+', ' ', 'g')))`;
  const rows = await getDb()
    .select({ ...itemSelect, status: items.status, authorUserId: items.authorUserId, stewardUserId: itemMeta.stewardUserId, declineNote: items.declineNote })
    .from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id))
    .where(and(sql`${items.removedAt} is null`, sql`(${items.authorUserId} = ${me.id} or ${itemMeta.stewardUserId} = ${me.id} or (${name} <> '' and ${authorName} = ${name} and ${items.status} = 'published'))`))
    .orderBy(desc(sql`coalesce(${items.sourceUpdatedAt}, ${items.publishedAt})`)).limit(200);
  res.json({
    resources: rows.map((r) => ({
      ...toSummary(r as unknown as ItemRow),
      status: r.status,
      roles: [
        ...(r.authorUserId === me.id ? [r.status === "published" ? "added" : "submitted"] : []),
        ...(r.authorUserId !== me.id && r.status === "published" && r.author?.replace(/\s+/g, " ").trim().toLowerCase() === name ? ["wrote"] : []),
        ...(r.stewardUserId === me.id ? ["steward"] : []),
      ],
      ...(r.status === "declined" && r.declineNote ? { staffNote: r.declineNote } : {}),
    })),
  });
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
