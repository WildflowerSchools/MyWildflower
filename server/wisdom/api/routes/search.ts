import { Router } from "express5";
import { z } from "zod";
import { getDb, searchLog } from "../../db/index.js";
import { isResourceLanguage, parseRegionFilter, type ResourceLanguage } from "../../shared/index.js";
import { requireUser } from "../auth.js";
import { search } from "../services/search.js";
import { labelParts, parseTypes, RESOURCE_LIST } from "../services/items.js";
import { answer } from "../services/chat.js";
import { cardsFor } from "../services/cards.js";
import { listMyQuestions, listSharedExamples } from "../services/questions.js";
import { readerLanguage, readerRegions } from "../services/language-pref.js";
import { checkChatAllowed, LimitError } from "../services/limits.js";

export const chatSchema = z.object({
  conversationId: z.string().uuid(),
  question: z.string().min(2).max(1500),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(12).default([]),
  // Both boxes on the Ask page are unchecked by default, so both default to false here.
  staffReview: z.boolean().default(false),
  share: z.boolean().default(false),
  shareAttribution: z.enum(["anonymous", "name"]).default("anonymous"),
});

export const searchRouter = Router();
searchRouter.use(requireUser);
searchRouter.get("/", async (req, res) => {
  const q = String(req.query.q ?? "").trim().slice(0, 300);
  const language: ResourceLanguage = isResourceLanguage(req.query.lang) ? req.query.lang : await readerLanguage(req.wisdomUser!.id);
  const regions: string[] = req.query.regions !== undefined ? parseRegionFilter(req.query.regions) : await readerRegions(req.wisdomUser!.id);
  if (q.length < 2) { res.json({ query: q, rewritten: null, mode: "keyword", results: [], cards: [], language, regions }); return; }
  const types = parseTypes(req.query.types);
  const r = await search(q, { staff: req.wisdomUser!.role === "staff", limit: types.length ? 30 : 12, userId: req.wisdomUser!.id, language, regions });
  // Mirrors typeWhere: a resource list answers to its own filter rather than to "Series".
  if (types.length) { const ct = new Set(types); r.results = r.results.filter((it) => (it.contentType === RESOURCE_LIST ? ct.has(RESOURCE_LIST) : it.isSeries ? ct.has("series") : it.kind === "question" ? ct.has("question") : ct.has(it.contentType ?? "other"))).slice(0, 12); }
  // A part found by the search stands for its series: the series card is left out, the part says where it belongs.
  r.results = await labelParts(r.results, req.wisdomUser!.role === "staff", { dropSeriesWithParts: true });
  await getDb().insert(searchLog).values({ userId: req.wisdomUser!.id, query: q, rewritten: r.rewritten, mode: r.mode, resultCount: r.results.length });
  res.json({ ...r, cards: await cardsFor(q, regions), language, regions });
});
searchRouter.post("/chat", async (req, res) => {
  const body = chatSchema.parse(req.body);
  try { await checkChatAllowed(req.wisdomUser!.id); } catch (e) { if (e instanceof LimitError) { res.status(429).json({ error: e.message, code: e.code }); return; } throw e; }
  const r = await answer(req.wisdomUser!.id, body.conversationId, body.question, body.history, req.wisdomUser!.role === "staff", { staffReview: body.staffReview, share: body.share, shareAttribution: body.shareAttribution });
  res.json({ ...r, cards: await cardsFor(body.question, await readerRegions(req.wisdomUser!.id)) });
});
/** The signed-in user's own earlier questions, newest first. */
searchRouter.get("/chat/mine", async (req, res) => {
  res.json({ questions: await listMyQuestions(req.wisdomUser!.id, 25) });
});
/** Questions staff approved for sharing, shown as examples on Ask. */
searchRouter.get("/chat/examples", async (_req, res) => {
  res.json({ examples: await listSharedExamples(6) });
});
