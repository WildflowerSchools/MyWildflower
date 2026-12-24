// The Library: Wildflower Wisdom inside MyWildflower. Wisdom's server code (./api, ./db, ./shared,
// copied from its own repository) runs here as a sub-app at /library-api, on Express 5 as it was
// written, with its tables in the "wisdom" schema of the app's database.
//
// It is behind the "library" beta switch (Admin > Beta access): for anyone the switch is off for,
// every /library-api address answers 404. People sign in with their MyWildflower account.
//
// The nightly refresh starts only after the live Library is ready.
import { startScheduler } from "./api/scheduler.js";
import express from "express5";
import type { Request as Req4, Response as Res4, NextFunction as Next4, Express as Express4 } from "express";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { resolveUser, setIdentify, wisdomUserFor, type MwIdentity } from "./api/auth.js";
import { registerWisdomTools, setToolSite } from "./api/mcp/tools.js";
import type { SessionUser } from "./shared/index.js";
import { libraryLinks, mapRouter } from "./api/routes/map.js";
import { uploadRouter } from "./api/mcp/upload.js";
import { meRouter } from "./api/routes/me.js";
import { mineRouter } from "./api/routes/mine.js";
import { setPersonLookup } from "./api/services/people.js";
import { setPeopleDirectory, type DirectoryPerson } from "./api/services/experts.js";
import { setCards, type CardTopic, type CardSource } from "./api/services/cards.js";
export type { CardTopic, CardSource, CardHit, CardContext } from "./api/services/cards.js";
import { expertsRouter } from "./api/routes/experts.js";
import { flagRouter, reviewRouter } from "./api/routes/stewardship.js";
import { materialsRouter } from "./api/routes/materials.js";
import { myItemsRouter } from "./api/routes/my-items.js";
import { contributionsRouter, nativeAdminRouter } from "./api/routes/native.js";
import { adminRouter } from "./api/routes/admin.js";
import { adminQuestionsRouter } from "./api/routes/questions.js";
import { submissionsRouter } from "./api/routes/submissions.js";
import { DOC_TYPES, REGION_FILTER_OPTIONS, RESOURCE_LANGUAGES, STAGES, regionLabel } from "./shared/index.js";
import { searchRouter } from "./api/routes/search.js";
import { signalsRouter } from "./api/routes/signals.js";
import { filesRouter } from "./api/routes/files.js";
import { nativeFilesRouter, publishBoardDocument, withdrawBoardDocument } from "./api/routes/native.js";
import { typesRouter } from "./api/routes/types.js";
import { OpenAIError } from "./api/lib/openai.js";
import { eq, getDb, getPool, inArray, items, users } from "./db/index.js";
import { migrateWisdom } from "./db/migrate.js";
import { seed } from "./db/seed.js";
import { loadVectors } from "./api/services/vectors.js";
import { afterStart } from "../after-start";

export const LIBRARY_PATH = "/library-api";
export const LIBRARY_FEATURE = "library";
const WHO = Symbol("mywildflower identity");

type Who = MwIdentity & { features: string[] };

export interface MountLibraryOptions {
  /** The signed-in MyWildflower user of a request, or null. */
  identify: (req: Req4) => Promise<Who | null>;
  /** The network profile id of the one person with this (lower-case) name, or null. Left out, authors are not linked. */
  findPersonByName?: (name: string) => Promise<number | null>;
  /** The network's active people (teacher leaders and Foundation staff), for the Experts page. Left out, only Library users show. */
  listPeople?: () => Promise<DirectoryPerson[]>;
  /** Knowledge kept as data by the host (state cards and the like), so search, Questions and the map can point to it. */
  cards?: { topics?: CardTopic[]; sources?: CardSource[]; states?: Record<string, string> };
  /** Puts the Library's tools on the app's Claude connector. Left out, there are none. */
  connector?: {
    /** The app's registerConnectorModule. */
    register: (m: { name: string; instructions?: string; register(server: McpServer, ctx: { subjectFor(p: "email"): Promise<string | null>; user?: { isStaff?: boolean } }): void }) => void;
    /** The site's address, for links, e.g. https://mywildflower.replit.app */
    base: string;
    /** A MyWildflower user by id, or null. */
    identifyById: (mwUserId: number) => Promise<Who | null>;
  };
}

/**
 * Set up the wisdom schema (migrations and the idempotent seed, which only adds what is missing),
 * then mount the Library. Never throws: if anything fails, the Library is left off and the rest of
 * the app carries on.
 */
export async function mountLibrary(app: Express4, opts: MountLibraryOptions): Promise<boolean> {
  try {
    await migrateWisdom();
    await seed();
  } catch (err) {
    console.error("[wisdom] database setup failed; the Library is not mounted:", (err as Error).message);
    return false;
  }

  // Wisdom's own user lookup reads the person the switch check found (kept on the request).
  setPersonLookup(opts.findPersonByName ?? null);
  setPeopleDirectory(opts.listPeople ?? null);
  setCards(opts.cards ?? null);
  setIdentify(async (req) => (req as unknown as { [WHO]?: MwIdentity })[WHO] ?? null);

  const lib = express();
  lib.disable("x-powered-by");
  // The one-time links request_upload_link gives (api/mcp/upload.ts). The link itself is the permission (one file,
  // half an hour, made for one signed-in person), so this comes before the sign-in check below.
  lib.use("/upload", uploadRouter);
  lib.use(async (req, res, next) => {
    try {
      const who = await opts.identify(req as unknown as Req4);
      if (!who || !who.features.includes(LIBRARY_FEATURE)) { res.status(404).json({ error: "Not found" }); return; }
      (req as unknown as { [WHO]?: MwIdentity })[WHO] = who;
      next();
    } catch (err) { next(err); }
  });
  lib.use((_req, res, next) => { res.setHeader("cache-control", "private, no-store"); next(); });
  lib.use(express.json({ limit: "2mb" }));
  lib.use(resolveUser);
  // schoolStage: the stage of the reader's school, the Library's default; stage: the one they last chose.
  lib.get("/me", async (req, res) => {
    const who = (req as unknown as { [WHO]?: MwIdentity })[WHO];
    const schoolStage = who?.schoolStage && STAGES.some((s) => s.key === who.schoolStage) ? who.schoolStage : null;
    let stage: string | null = null;
    if (req.wisdomUser) {
      const [u] = await getDb().select({ stage: users.stage }).from(users).where(eq(users.id, req.wisdomUser.id));
      stage = u?.stage && STAGES.some((s) => s.key === u.stage) ? u.stage : null;
    }
    res.json({ user: req.wisdomUser ?? null, schoolStage, stage });
  });
  lib.use("/map", mapRouter);
  // The fixed lists the screens need (stages, document types, languages, regions), so the site does not keep its own copies.
  lib.get("/meta", (_req, res) => {
    res.json({ stages: STAGES, docTypes: DOC_TYPES, languages: RESOURCE_LANGUAGES, regions: REGION_FILTER_OPTIONS.map((r) => ({ key: r.key, label: r.label, short: regionLabel(r.key) })) });
  });
  lib.use("/flags", flagRouter);
  lib.use("/mine", mineRouter);
  lib.use("/experts", expertsRouter);
  // Before "/me", which would otherwise answer these first.
  lib.use("/me/materials", materialsRouter);
  lib.use("/me/items", myItemsRouter);
  lib.use("/me", meRouter);
  lib.use("/contributions", contributionsRouter);
  lib.use("/submissions", submissionsRouter);
  // Staff tools (MyWildflower admins are Library staff). The specific paths go before "/admin".
  lib.use("/admin/native", nativeAdminRouter);
  lib.use("/admin/review", reviewRouter);
  lib.use("/admin/questions", adminQuestionsRouter);
  lib.use("/admin", adminRouter);
  lib.use("/search", searchRouter);
  lib.use("/signals", signalsRouter);
  lib.use("/types", typesRouter);
  lib.use("/files/native", nativeFilesRouter);
  lib.use("/files", filesRouter);
  lib.use((_req, res) => { res.status(404).json({ error: "Not found" }); });
  lib.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error && typeof error === "object" && (error as { name?: string }).name === "ZodError") { res.status(400).json({ error: "Invalid request" }); return; }
    if (error instanceof OpenAIError) { res.status(502).json({ error: error.message }); return; }
    console.error("[wisdom] request failed:", error);
    res.status(500).json({ error: "Request failed" });
  });

  if (opts.connector) registerLibraryConnector(opts.connector);
  app.use(LIBRARY_PATH, lib as unknown as (req: Req4, res: Res4, next: Next4) => void);
  // The search index is read once the app is up, not in the middle of getting ready: it is a large read that held
  // every other start-up step back. A search that arrives before it is loaded loads it itself (search.ts).
  afterStart(() => startScheduler());
  afterStart(() => loadVectors().catch((e) => console.warn("[wisdom] search index load failed:", (e as Error).message)));
  console.log(`[wisdom] Library mounted at ${LIBRARY_PATH} (behind the "${LIBRARY_FEATURE}" switch)`);
  return true;
}

/**
 * The tools Claude gets for the Library, with the same names the Wisdom connector used, so the
 * wisdom-* skills keep working: finding, reading, ratings, the person's stage, review guidance, logging
 * questions, contributing and flagging. The staff_ tools are LIBRARY_STAFF_TOOLS below.
 */
export const LIBRARY_TOOLS = [
  "search_wisdom", "get_resource", "browse_map", "whats_new", "my_profile", "set_my_stage",
  "rate_resource", "log_question", "list_review_types", "get_review_guide", "find_experts",
  // contributing and flagging: a teacher leader's contribution waits for staff review (staff's are published)
  "create_resource", "share_resource", "request_upload_link", "my_contributions", "flag_resource",
] as const;

/**
 * The Library's staff tools on the connector: the questions queue, the gap report, curating, reviewing and placing
 * resources, stewards, contributions waiting for review, and moving a resource between Wisdom and Google. Only for
 * Wildflower staff, the people on Field Guide's staff list (server/platform/staff.ts): they are listed only when the
 * connector's person is on it, and each call checks the person's MyWildflower address against it again.
 */
export const LIBRARY_STAFF_TOOLS = [
  "staff_questions", "staff_update_question", "staff_gap_report", "staff_update_resource", "staff_review_list", "staff_people",
  "staff_mark_reviewed", "staff_set_steward", "staff_move_resource", "staff_pending_contributions", "staff_review_contribution",
  "staff_convert_to_google_doc", "staff_hold_in_wisdom", "staff_import_from_connected", "staff_import_status",
] as const;

/**
 * The Library's resource for each of these links (a step's documents), for the person, with its page in MyWildflower.
 * Empty when the Library is off for them. The connector's next-steps tool uses it, as the site's checklist does.
 */
export async function libraryLinksFor(who: Who, urls: string[], base: string): Promise<Record<string, { id: string; title: string; link: string }>> {
  if (!who.features.includes(LIBRARY_FEATURE) || !urls.length) return {};
  const found = await libraryLinks(urls, !!(who.isAdmin || who.isStaff));
  const root = base.replace(/\/$/, "");
  return Object.fromEntries(Object.entries(found).map(([url, r]) => [url, { ...r, link: `${root}/library/item/${r.id}` }]));
}

/** Board documents shared with the network (the board tool, server/platform/board/share.ts). Null when the Library is off for the person. */
export async function shareBoardDocument(who: Who, doc: Omit<Parameters<typeof publishBoardDocument>[0], "authorUserId" | "by">): Promise<{ id: string } | null> {
  if (!who.features.includes(LIBRARY_FEATURE)) return null;
  const user = await wisdomUserFor(who);
  return user ? publishBoardDocument({ ...doc, authorUserId: user.id, by: `${user.name} <${user.email}>` }) : null;
}
export const withdrawSharedDocument = withdrawBoardDocument;
/** Where each shared document stands in the Library now: published, retired (its author archived it) or declined (staff took it down). */
export async function sharedDocumentStatus(ids: string[]): Promise<Record<string, { status: string; note: string | null }>> {
  if (!ids.length) return {};
  const rows = await getDb().select({ id: items.id, status: items.status, note: items.declineNote, removedAt: items.removedAt }).from(items).where(inArray(items.id, ids));
  return Object.fromEntries(rows.map((r) => [r.id, { status: r.removedAt ? "retired" : r.status, note: r.note }]));
}

const LIBRARY_INSTRUCTIONS = `The Library (Wildflower Wisdom, inside MyWildflower): guides, templates, examples and policies for teacher leaders starting or running a school. It is in beta, so only people it has been turned on for can use these tools.
- To answer a question, call search_wisdom first with the person's question in their own words as "question". Answer only from what the Library returns, read a resource with get_resource before relying on details the passages do not show, and link each resource you relied on. Never state a Wildflower policy, number or requirement the Library did not give you. If it does not cover the question, say so plainly.
- When you have answered, or found you cannot, call log_question once, with whether the Library answered it and which resources you cited.
- To find a person who knows a topic (who has done it, written about it or answered questions on it), call find_experts with the topic in plain words. Link their Experts page.
- Also: browse_map (the jobs a school does, and what the Library has for each), whats_new, list_review_types and get_review_guide (to review a draft against Wildflower's guidance), rate_resource, my_profile and set_my_stage.
- Adding a resource: create_resource (text written in this conversation, as Markdown), share_resource (a Google Doc, Sheet, Slides or Drive file, by its link) or request_upload_link (a file on the person's device: give them the one-time link). Show the title and text, or the link, and get a yes before adding. A teacher leader's contribution goes to Foundation staff for review before it appears; my_contributions shows where each stands.
- flag_resource tells Foundation staff a resource looks out of date, wrong or unclear. Call it only when the person says so, with what they said.
- Tools whose names start with staff_ appear only for Wildflower staff (people on Field Guide's staff list): the questions queue (staff_questions, staff_update_question), what the Library lacked (staff_gap_report), curating and reviewing resources (staff_update_resource, staff_review_list, staff_mark_reviewed, staff_set_steward, staff_people, staff_move_resource), contributions waiting for review (staff_pending_contributions, staff_review_contribution) moving a resource between Wisdom and Google (staff_convert_to_google_doc, staff_hold_in_wisdom) and bringing chosen resources over from Connected for good (staff_import_from_connected, always with dry_run first, then staff_import_status). They change what teacher leaders see: say what you are about to change and get a yes before calling one. The wisdom-curation skill covers this work.
- Not every "how do I" question is for the Library. Using MyWildflower itself: mywildflower_app_help. What a state requires: mywildflower_state_rules, with its sources; beyond what it covers, Wildflower staff and the person's Operations Guide can help. Who can help: the school's support team (mywildflower_my_schools), then find_experts. If nothing answers it, say so plainly and offer log_question with send_to_staff (Foundation staff see it), or feedback_send if the app itself is wrong; there is no automatic reply.`;

type Captured = { config: Record<string, unknown>; handler: (args: unknown, extra: unknown) => Promise<unknown> };

/** Wisdom's tools for one person, caught instead of put on a server, so each can be called directly. */
function toolsFor(user: SessionUser): Map<string, Captured> {
  const found = new Map<string, Captured>();
  const catcher = { registerTool: (name: string, config: Record<string, unknown>, handler: Captured["handler"]) => { found.set(name, { config, handler }); } };
  registerWisdomTools(catcher as unknown as Pick<McpServer, "registerTool">, user);
  return found;
}

/** Exported for the connector tests. */
export function registerLibraryConnector(c: NonNullable<MountLibraryOptions["connector"]>): void {
  setToolSite(c.base);
  // The tools' descriptions and input schemas are the same for everyone, so read them once.
  const shapes = toolsFor({ id: "00000000-0000-0000-0000-000000000000", email: "", name: "", role: "teacher_leader", resourceLanguage: "all", resourceRegions: [] } as unknown as SessionUser);
  const staffTools = toolsFor({ id: "00000000-0000-0000-0000-000000000000", email: "", name: "", role: "staff", resourceLanguage: "all", resourceRegions: [] } as unknown as SessionUser);
  const fail = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });
  c.register({
    name: "library",
    instructions: LIBRARY_INSTRUCTIONS,
    register(server, ctx) {
      // Staff tools are listed only for someone on the staff list (the connector's own check of the person's verified
      // sign-in addresses); each call checks the MyWildflower account's address against the same list again.
      const staffHere = ctx.user?.isStaff === true;
      for (const name of [...LIBRARY_TOOLS, ...(staffHere ? LIBRARY_STAFF_TOOLS : [])]) {
        const staffOnly = name.startsWith("staff_");
        const shape = staffOnly ? staffTools.get(name) : shapes.get(name);
        if (!shape) continue;
        (server.registerTool as unknown as (n: string, cfg: unknown, h: (a: unknown, e: unknown) => Promise<unknown>) => void)(name, shape.config, async (args, extra) => {
          try {
            const subject = await ctx.subjectFor("email");
            const who = subject == null ? null : await c.identifyById(Number(subject));
            if (!who) return fail(`No MyWildflower account is tied to this sign-in. Sign in at ${c.base}/login with the email address MyWildflower knows, then connect again.`);
            if (!who.features.includes(LIBRARY_FEATURE)) return fail("The Library is in beta and is not turned on for this person yet. A MyWildflower administrator can turn it on under Admin > Beta access.");
            if (staffOnly && who.isStaff !== true) return fail("This is a tool for Wildflower staff (people on Field Guide's staff list). It is not available to this account.");
            const user = await wisdomUserFor(who);
            if (!user) return fail("The Library could not find this person's account just now. Try again in a moment.");
            const tool = toolsFor(user).get(name);
            if (!tool) return fail("That tool is not available.");
            return await tool.handler(args, extra);
          } catch (err) {
            console.error(`[wisdom] connector tool ${name} failed:`, err);
            return fail("The Library could not answer just now. Try again in a moment.");
          }
        });
      }
    },
  });
}

export const closeLibrary = () => getPool().end();
