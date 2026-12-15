// Experts: the network's expertise by topic (GET /), one person's evidence (GET /people/:key), and the
// signed-in reader naming or dropping a topic they know (PUT / DELETE /claims/:topic).
import { Router } from "express5";
import { z } from "zod";
import { and, eq, expertiseClaims, getDb, inArray, itemMeta, items, sql } from "../../db/index.js";
import { requireUser } from "../auth.js";
import { expertMap, invalidateExperts, topicExists } from "../services/experts.js";

export const expertsRouter = Router();
expertsRouter.use(requireUser);

/** The whole map: jobs and sub-jobs, everyone with a signal, and which of them is the reader. */
expertsRouter.get("/", async (req, res) => {
  const me = req.wisdomUser!;
  const { map, userKeys } = await expertMap();
  const mine = await getDb().select().from(expertiseClaims).where(eq(expertiseClaims.userId, me.id));
  const meKey = userKeys.get(me.id) ?? `u${me.id}`;
  res.json({ ...map, me: { key: map.people.some((p) => p.key === meKey) ? meKey : null, name: me.name, claims: mine.map((c) => ({ topic: c.topicKey, level: c.level, note: c.note })) } });
});

/** One person: their topics, and the resources and questions behind each count. */
expertsRouter.get("/people/:key", async (req, res) => {
  const key = String(req.params.key);
  const { map, evidence } = await expertMap();
  const person = map.people.find((p) => p.key === key);
  if (!person) { res.status(404).json({ error: "Not found" }); return; }
  const ev = evidence.get(key);
  const ids = new Set<string>();
  for (const kind of ["docs", "answers", "stewarded"] as const) for (const id of ev?.[kind].get("*") ?? []) if (!id.startsWith("turn:")) ids.add(id);
  const rows = ids.size
    ? await getDb().select({ id: items.id, title: sql<string>`coalesce(${itemMeta.displayTitle}, ${items.title})` }).from(items).leftJoin(itemMeta, eq(itemMeta.itemId, items.id)).where(inArray(items.id, [...ids]))
    : [];
  const title = new Map(rows.map((r) => [r.id, r.title]));
  const list = (kind: "docs" | "answers" | "stewarded") => [...(ev?.[kind].get("*") ?? [])]
    .map((id) => (id.startsWith("turn:") ? { id: null, title: "A question asked on the Questions tab" } : { id, title: title.get(id) ?? "Untitled" }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const topicItems = (kind: "docs" | "answers" | "stewarded") => Object.fromEntries([...(ev?.[kind] ?? new Map())].filter(([t]) => t !== "*").map(([t, set]) => [t, [...set].filter((id) => !id.startsWith("turn:"))]));
  res.json({ person, docs: list("docs"), answers: list("answers"), stewarded: list("stewarded"), byTopic: { docs: topicItems("docs"), answers: topicItems("answers"), stewarded: topicItems("stewarded") } });
});

const claimSchema = z.object({ level: z.enum(["done", "teach"]), note: z.string().trim().max(500).optional().nullable() });

expertsRouter.put("/claims/:topic", async (req, res) => {
  const topic = String(req.params.topic);
  const parsed = claimSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: "Say whether you have done this or can teach it." }); return; }
  if (!(await topicExists(topic))) { res.status(404).json({ error: "That topic is not on the map." }); return; }
  const me = req.wisdomUser!;
  const note = parsed.data.note?.trim() || null;
  await getDb().insert(expertiseClaims).values({ userId: me.id, topicKey: topic, level: parsed.data.level, note })
    .onConflictDoUpdate({ target: [expertiseClaims.userId, expertiseClaims.topicKey], set: { level: parsed.data.level, note, updatedAt: new Date() } });
  invalidateExperts();
  res.json({ ok: true });
});

expertsRouter.delete("/claims/:topic", async (req, res) => {
  const me = req.wisdomUser!;
  await getDb().delete(expertiseClaims).where(and(eq(expertiseClaims.userId, me.id), eq(expertiseClaims.topicKey, String(req.params.topic))));
  invalidateExperts();
  res.json({ ok: true });
});
