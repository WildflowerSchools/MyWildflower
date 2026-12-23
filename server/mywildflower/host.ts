/**
 * Puts MyWildflower into the WildflowerOS app: its API under /mw and its website at the root.
 * This file lives at server/mywildflower/host.ts in the WildflowerOS Repl, next to a copy of
 * ts-api/src (as server/mywildflower/api). See INTEGRATION.md beside this file.
 *
 * Call mountMyWildflower(app) after setupAuth(app) (it needs the shared session) and before the
 * Vite / static catch-all. Nothing here touches /facilities, /fullapp, /api, /mcp, /oauth or
 * /.well-known.
 */
import type { Express, NextFunction, Request, Response } from "express";
import { createHmac, randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { MailService } from "@sendgrid/mail";
import { logSend, recentFor } from "../platform/emaillog/service";
import * as platformAuth from "../platform/auth";
import { signIn, signOutEverywhere } from "../platform/auth";
import { fieldGuide } from "../platform/fieldguide";
import { isStaffEmail } from "../platform/staff";
import { STATES as STATE_NAMES, TOPICS as STATE_CARD_TOPICS } from "../platform/statecards/service";
import { providerCards } from "../platform/providers/service";
import { resolutionCardSource } from "../platform/board/cards";
import { setLibrarySharing } from "../platform/board/share";
import { z } from "zod";
import { connector, connectorActions, createMyWildflowerRouter, createPool, featuresFor, tidyRecipients, userFromCookie, type Mail, type MwOptions } from "./api";

/** Paths that belong to the rest of the app (and to Vite while developing); everything else is MyWildflower's. */
const HOST_PREFIXES = [
  "/facilities", "/board", "/fullapp", "/api", "/mcp", "/oauth", "/.well-known", "/mw", "/library-api",
  "/assets", "/src", "/node_modules", "/@vite", "/@react-refresh", "/@fs", "/@id", "/@replit",
];
const isHostPath = (path: string) => HOST_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Both the host app and the site keep files under /assets. A request there belongs to the site
 * when the site has that very file in its public folder (its logo, placeholder pictures).
 */
const sitePublic = () => resolve(process.env.MW_SITE_DIR || "mywildflower-site", "public");
function isSiteFile(path: string): boolean {
  if (!path.startsWith("/assets/")) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return false;
  }
  const root = sitePublic();
  const file = resolve(root, `.${decoded}`);
  if (!file.startsWith(`${root}/`)) return false;
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function baseUrl(): string {
  const set = process.env.APP_BASE_URL?.replace(/\/+$/, "");
  if (set) return set;
  const domain = (process.env.REPLIT_DOMAINS ?? process.env.REPLIT_DEV_DOMAIN ?? "").split(",")[0].trim();
  return domain ? `https://${domain}` : "http://localhost:5000";
}

// ---- email (SendGrid, the key the app already has) ----

function mailer(): MwOptions["sendMail"] {
  const from = process.env.MW_MAIL_FROM || "My Wildflower <admin@wildflowerschools.org>";
  const key = process.env.SENDGRID_API_KEY;
  if (!key) {
    return async (m: Mail) => console.warn("[mw] SENDGRID_API_KEY is not set; email not sent:", m.subject);
  }
  const service = new MailService();
  service.setApiKey(key);
  return async (mail: Mail) => {
    const m = tidyRecipients(mail);
    // Each email is logged with SendGrid's message id, so its delivery shows on the person's page (platform/emaillog).
    await logSend({ to: m.to, subject: m.subject, kind: m.kind, schoolId: m.schoolId }, (customArgs) =>
      service.send({
        to: m.to, from, subject: m.subject, text: m.text, html: m.html,
        ...(m.cc?.length ? { cc: m.cc } : {}), ...(m.bcc ? { bcc: m.bcc } : {}),
        ...(Object.keys(customArgs).length ? { customArgs } : {}),
      }),
    );
  };
}

// ---- uploaded pictures ----
// New files go to the app's own storage (Replit App Storage). Files uploaded before the move are
// still read from the old S3 bucket (read-only key in Secrets) until they have been copied over.

type Storage = NonNullable<MwOptions["storage"]>;

async function replitStorage(): Promise<Storage | null> {
  // The storage client fails the whole process when no bucket exists, so it is only created
  // once a bucket id has been given (MW_STORAGE_BUCKET_ID, from the App Storage pane).
  const bucketId = process.env.MW_STORAGE_BUCKET_ID;
  if (!bucketId) {
    console.warn("[mw] MW_STORAGE_BUCKET_ID is not set; new uploads are off (existing pictures are still read from the old bucket)");
    return null;
  }
  try {
    const { Client } = (await import("@replit/object-storage")) as any;
    const client = new Client({ bucketId });
    const name = (key: string) => `mywildflower/${key}`;
    return {
      name: "replit",
      read: async (key) => {
        const got = await client.downloadAsBytes(name(key));
        return got.ok ? (Buffer.isBuffer(got.value) ? got.value : got.value[0]) : null;
      },
      write: async (key, body) => {
        const put = await client.uploadFromBytes(name(key), body);
        if (!put.ok) throw new Error(`storage write failed: ${put.error?.message ?? "unknown"}`);
      },
    };
  } catch (err) {
    console.warn("[mw] App Storage is not available; uploads are off:", (err as Error).message);
    return null;
  }
}

async function oldBucketReader(): Promise<((key: string) => Promise<Buffer | null>) | null> {
  const { AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, S3_BUCKET, AWS_REGION } = process.env;
  if (!AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY || !S3_BUCKET) return null;
  try {
    const { S3Client, GetObjectCommand } = (await import("@aws-sdk/client-s3")) as any;
    const s3 = new S3Client({ region: AWS_REGION || "us-east-1" });
    return async (key) => {
      try {
        const out = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }));
        return Buffer.from(await out.Body.transformToByteArray());
      } catch (err: any) {
        if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) return null;
        throw err;
      }
    };
  } catch {
    return null;
  }
}

/**
 * Loading large packages (Next.js, sharp, the AWS client) holds the server for a moment each.
 * Pausing between them lets the rest of the app's startup, such as its database connections, proceed.
 */
const breathe = () => new Promise<void>((done) => setTimeout(done, 25));

async function storage(): Promise<Storage | undefined> {
  const own = await replitStorage();
  await breathe();
  const old = await oldBucketReader();
  if (!own && !old) return undefined;
  return {
    name: "replit",
    read: async (key) => (own ? await own.read(key) : null) ?? (old && !key.startsWith("variants/") ? await old(key) : null),
    write: async (key, body, contentType) => {
      if (!own) throw new Error("App Storage is not set up");
      await own.write(key, body, contentType);
    },
  };
}

async function resizer(): Promise<MwOptions["resizeImage"]> {
  try {
    const sharp = ((await import("sharp")) as any).default;
    return (body, width) => sharp(body).rotate().resize({ width }).toBuffer();
  } catch {
    return undefined; // without sharp the original picture is sent
  }
}

// ---- the website (Next.js, in mywildflower-site/) ----

async function siteHandler(): Promise<((req: Request, res: Response) => Promise<void>) | null> {
  const dir = resolve(process.env.MW_SITE_DIR || "mywildflower-site");
  const dev = process.env.MW_SITE_DEV === "1";
  if (!existsSync(resolve(dir, "package.json")) || (!dev && !existsSync(resolve(dir, ".next/BUILD_ID")))) {
    console.warn(`[mw] website not built in ${dir}; only the API is served`);
    return null;
  }
  process.env.MW_SITE_DIR = dir;
  process.env.I18NEXT_DEFAULT_CONFIG_PATH = resolve(dir, "next-i18next.config.js");
  const next = createRequire(resolve(dir, "package.json"))("next");
  await breathe();
  const site = next({ dev, dir });
  await site.prepare();
  return site.getRequestHandler();
}

/**
 * For the host's own sign-out (/api/logout): also ends the MyWildflower sign-in of this browser.
 * Cancels the person's MyWildflower tokens and clears the site's cookies. Safe to call when
 * MyWildflower is not mounted or the browser has no MyWildflower sign-in.
 */
let signOutHere: ((req: Request) => Promise<void>) | null = null;
export async function signOutMyWildflower(req: Request, res: Response): Promise<void> {
  try {
    await signOutHere?.(req);
  } catch (err) {
    console.error("[mw] sign-out failed", err);
  }
  for (const name of ["auth", "workflowId", "phase", "isOg"]) res.clearCookie(name, { path: "/" });
}

/**
 * Wildflower staff: the address is on Field Guide's staff list (server/platform/staff.ts), the one definition used
 * across the app. MyWildflower's sign-in proves the address, so its user's email is checked against the list.
 */
async function isWildflowerStaff(email: string): Promise<boolean> {
  try {
    return await isStaffEmail(email);
  } catch {
    return false; // no staff list on this host yet
  }
}

export async function mountMyWildflower(app: Express): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  const sessionSecret = process.env.SESSION_SECRET;
  if (!databaseUrl || !sessionSecret) {
    console.warn("[mw] DATABASE_URL or SESSION_SECRET missing; MyWildflower is not mounted");
    return;
  }
  const pool = createPool(databaseUrl, "mywildflower");
  // The data arrives by a restore, not by a publish. Until it is there, leave the rest of the app alone.
  // A failed query is not the same as a missing schema: starting is a busy moment, so try again
  // before deciding, or one dropped connection would leave the whole site off until a restart.
  let ready = false;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const r = await pool.query("SELECT to_regclass('mywildflower.users') AS t");
      ready = Boolean(r.rows[0]?.t);
      break;
    } catch (err) {
      console.warn(`[mw] database not reachable yet (try ${attempt} of 6): ${(err as Error).message}`);
      if (attempt === 6) throw err;
      await new Promise((done) => setTimeout(done, 3000));
    }
  }
  if (!ready) {
    console.warn("[mw] schema mywildflower is not in this database yet; MyWildflower is not mounted");
    await pool.end().catch(() => {});
    return;
  }

  const mwStorage = await storage();
  await breathe();
  const mwResize = await resizer();
  await breathe();
  const base = baseUrl();
  // Its own signing key, derived from the session secret so there is no extra secret to keep.
  const jwtSecret = createHmac("sha256", sessionSecret).update("mywildflower-jwt-v1").digest("hex");
  signOutHere = async (req) => {
    const user = await userFromCookie(req, { pool, jwtSecret });
    if (user) await pool.query("UPDATE users SET jti = $2, updated_at = now() AT TIME ZONE 'UTC' WHERE id = $1", [user.id, randomUUID()]);
  };
  // Normally the school year follows the date; MW_SCHOOL_YEAR_START pins it (for example 2025 for 2025-26).
  const fixedSchoolYear = process.env.MW_SCHOOL_YEAR_START
    ? { start: Number(process.env.MW_SCHOOL_YEAR_START), end: Number(process.env.MW_SCHOOL_YEAR_START) + 1 }
    : undefined;
  // A finished Startup Journey milestone that gates a stage is sent on to Field Guide (platform/journey/stage.ts).
  const stage = await import("../platform/journey/stage");
  stage.setStageSchoolResolver(async (workflowId) => (await pool.query(
    "SELECT s.fg_school_id FROM workflow_instance_workflows w JOIN schools s ON s.deleted_at IS NULL AND (s.id = w.school_id OR s.workflow_id = w.id) WHERE w.id = $1 AND s.fg_school_id IS NOT NULL ORDER BY s.id LIMIT 1",
    [workflowId],
  )).rows[0]?.fg_school_id ?? null);
  stage.startStageSync();
  const onStageGateQueued = () => stage.sendStageSoon();
  const mwOptions: MwOptions = {
    pool,
    jwtSecret,
    frontendUrl: base,
    apiUrl: `${base}/mw`,
    appName: process.env.MW_APP_NAME || "My Wildflower",
    sendMail: mailer(),
    // Delivery status of the emails sent to a person (platform/emaillog), for their page.
    emailLog: { recentFor },
    storage: mwStorage,
    resizeImage: mwResize,
    // Your Schools reads support assignments from Field Guide (FIELD_GUIDE_API_URL and its token in Secrets).
    fieldGuide: (method, path, o) => fieldGuide(method, path, o),
    schoolYear: fixedSchoolYear,
    // One sign-in for the whole app: a MyWildflower sign-in opens the shared session too.
    onSignIn: async (req, user, person) => {
      await signIn(req as any, {
        provider: "email", subject: String(user.id), email: user.email, emailVerified: true,
        givenName: person?.first_name ?? undefined, familyName: person?.last_name ?? undefined,
      });
    },
    onSignOut: async (req) => {
      const r = req as any;
      await new Promise<void>((done) => (r.logout ? r.logout(() => done()) : done()));
      await new Promise<void>((done) => (r.session ? r.session.destroy(() => done()) : done()));
      r.res?.clearCookie?.("connect.sid");
    },
    protectedEmailDomains: (process.env.MW_PROTECTED_EMAIL_DOMAINS || "wildflowerschools.org").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean),
    // Staff may act for every school (api/access.ts).
    isStaff: isWildflowerStaff,
    onStageGateQueued,
    onUserRemoved: async (email) => void (await signOutEverywhere(email)),
    // Directory facts Field Guide keeps go there (platform/directory/sync.ts).
    onDirectoryEdited: async (o) => {
      const { directoryEdited } = await import("../platform/directory/sync");
      await directoryEdited(o);
    },
  };
  const api = createMyWildflowerRouter(mwOptions);
  app.use("/mw", api);
  await mountLibraryModule(app, pool, jwtSecret, base);
  // The database rules (server/platform) used to be set up only after the site below was prepared, which added their
  // whole wait to the start. They begin here instead and run alongside; setupPlatform picks the same set-up up later.
  void import("../platform").then((p) => p.startPlatformSetup()).catch(() => {});
  // The connector's tools use the same options, so their changes follow the same rules and hooks as the site's.
  await registerConnectorTools(mwOptions);
  // The host's own sign-out (/api/logout) also ends the MyWildflower sign-in.
  (platformAuth as any).onSignOut?.(signOutMyWildflower);

  await breathe();
  const site = await siteHandler();
  if (site) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (isHostPath(req.path) && !isSiteFile(req.path)) return next();
      site(req, res).catch(next);
    });
  }
  console.log(`[mw] MyWildflower mounted: API at ${base}/mw${site ? ", website at /" : ""}`);
}

/** What Claude is told about MyWildflower's tools: what they are, the rules for changing things, and where to send a question. */
const MW_INSTRUCTIONS = [
  "MyWildflower: the Wildflower network directory, each school's checklists and startup journey, the person's own profile, and their school's profile and staff team.",
  "Reading: mywildflower_find_person and mywildflower_find_school search the directory. For anything about the person's own school, call mywildflower_my_schools first: it lists their schools, the ids of their open school checklist and school startup journey, and their startup team's Operations Guide and Regional Growth Lead. mywildflower_next_steps says what to work on now (only milestones nothing is waiting on, with what each unlocks, its open steps and their documents). mywildflower_open_checklist_items lists what is not done; mywildflower_get_workflow gives a whole checklist or journey with step and option ids. Milestone statuses: done; in progress; to do (can be started now); up next (waits on earlier milestones). Link the pages you relied on.",
  "Changing things: mywildflower_complete_step, mywildflower_reopen_step, mywildflower_choose_option, mywildflower_assign_step, mywildflower_unassign_step and mywildflower_add_step change checklist steps; mywildflower_update_my_profile, mywildflower_update_my_demographics and the my_qualification tools change the person's own records; mywildflower_update_school_profile, mywildflower_add_school_staff and mywildflower_change_school_staff change their school's. Rules for every change:",
  "- Read back exactly what you will change (which step, school or record, and the new values) and get a clear yes before calling the tool. One yes covers only what you read back.",
  "- Never mark a step done, or make a decision, that the person did not tell you is done or decided. Never guess values the person did not give.",
  "- MyWildflower checks every change itself. If it refuses (another school's record, a milestone waiting on earlier ones, a rule in Field Guide), tell the person plainly what it said and what would let it go through. Do not try another way around it.",
  "- Each result has the changed record and a link to its page; give the link.",
  "School facts, staffing, state rules and providers: mywildflower_get_school_facts reads what Field Guide holds about the person's school (with each fact's status and source); mywildflower_save_school_facts records new values and mywildflower_decide_school_facts marks them decided (read back first, as for any change). Adopting a fact as the board's resolution happens only in a board meeting in the app. mywildflower_staffing_check checks a classroom's staff against the state's child care staffing rules. mywildflower_state_rules gives what a state requires (licensing, quality rating, nonprofit filings, child care staffing), with the sources. mywildflower_find_providers finds service providers Wildflower schools have used. Each works only for the person's own schools.",
  "Starting a board: board_create sets up the board for the person's school. Members are added with board_member_add and invited with board_member_invite.",
  "Anything that emails other people (inviting a school or a board member, sharing a letter of intent) works in two steps: call the tool without a confirmation_key to get a preview (who gets what), show the person exactly that, and only after their yes call it again with the confirmation_key from the preview. The key is good for 10 minutes, for this person and this preview only; if anything changed, preview again.",
  "Administrators only (MyWildflower administrators; everyone else is refused): mywildflower_admin_set_feature turns a beta feature on or off for one person, mywildflower_admin_invite_school invites a new school's teacher leader, mywildflower_admin_start_checklist starts a checklist or journey for a school, mywildflower_admin_directory_sync checks or runs the directory sync with Field Guide. Checklist and journey definitions are changed only in the web app.",
  "Approving minutes, adopting a resolution and voting happen only in a board meeting in the app (/board), never through Claude. No tool does them; say so and give the link.",
  "Help router: when someone asks how to do something, sort the question first.",
  "- Doing the work of a school (budgets, enrollment, hiring, licensing, governance): the Library, search_wisdom (when the Library is on for them).",
  "- Using MyWildflower itself (where something is, what a status means, inviting a partner, the board tool, the facilities toolkit, connecting Claude, what Claude can do): mywildflower_app_help.",
  "- What a state requires (licensing, quality rating, nonprofit filings, child care staffing): mywildflower_state_rules, and quote its sources. For anything it does not cover (subsidies, charter law), Wildflower staff and the person's Operations Guide can help; say so rather than answering from general knowledge.",
  "- Who can help: the school's support team from mywildflower_my_schools (Operations Guide, Regional Growth Lead), then find_experts for people who know the topic.",
  "- Something broken, or a question nothing here answers: say plainly that you could not answer it, then offer feedback_send (about the app; MyWildflower's administrators read it) or log_question (about school work; Foundation staff read it). Say who will see it, and that there is no automatic reply.",
].join("\n");

let libraryLinksOf: ((mwUserId: number) => Promise<connectorActions.LibraryLinks | undefined>) | null = null;

/**
 * MyWildflower's tools on the host's Claude connector. The host hands each call the signed-in person; their
 * MyWildflower account is the "email" sign-in's subject (the user id passed to signIn above). Does nothing on a host
 * without the connector hook. Every change goes through the same function as the site's REST route
 * (api/connector-actions.ts, platform/directory), so the server's rules hold whatever Claude asks.
 *
 * Exported for the tests (server/platform/tests/mywildflower-tools.test.ts); mountMyWildflower calls it.
 */
export async function registerConnectorTools(opts: MwOptions) {
  let platform: any;
  try {
    platform = await import("../platform");
  } catch (err) {
    console.warn("[mw] connector tools not registered:", (err as Error).message);
    return;
  }
  if (typeof platform.registerConnectorModule !== "function") return;
  const own = await import("../platform/directory/own");
  const quals = await import("../platform/directory/qualifications");
  const team = await import("../platform/directory/team");
  const { FieldGuideError } = await import("../platform/fieldguide");
  const { ConfirmationError } = await import("../platform/confirm");
  const { FeatureError } = await import("./api/features");
  const { registerMoreTools } = await import("./connector-tools");
  const { searchHelp } = await import("./help");

  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  // Changes that add or alter a record but never delete one. A retry of these does not double anything (see each tool).
  const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const site = (path: string) => `${opts.frontendUrl.replace(/\/$/, "")}${path}`;
  const myPage = async (me: connector.Me) => {
    if (me.personId == null) return site("/settings");
    const r = await opts.pool.query("SELECT external_identifier FROM people WHERE id = $1", [me.personId]);
    return r.rows[0] ? site(`/network/people/${r.rows[0].external_identifier}`) : site("/settings");
  };

  platform.registerConnectorModule({
    name: "mywildflower",
    instructions: MW_INSTRUCTIONS,
    register(server: any, ctx: any) {
      const tool = <A>(
        name: string,
        title: string,
        description: string,
        inputSchema: Record<string, z.ZodTypeAny>,
        run: (me: connector.Me, args: A) => Promise<unknown>,
        annotations: Record<string, boolean> = readOnly,
      ) =>
        server.registerTool(name, { title, description, inputSchema, annotations }, async (args: A) => {
          const fail = (text: string) => ({ isError: true, content: [{ type: "text", text }] });
          try {
            const subject = await ctx.subjectFor("email");
            const me = subject == null ? null : await connector.connectorUser(opts, Number(subject));
            if (!me) return fail(`No MyWildflower account is tied to this sign-in. Sign in at ${opts.frontendUrl}/login with the email address MyWildflower knows, then connect again.`);
            return { content: [{ type: "text", text: JSON.stringify(await run(me, args)) }] };
          } catch (err) {
            if (err instanceof connector.ConnectorError) return fail(err.message);
            if (err instanceof own.OwnProfileError || err instanceof team.TeamError) return fail(`Field Guide refused this: ${err.message}`);
            if (err instanceof ConfirmationError || err instanceof FeatureError) return fail(err.message);
            if (err instanceof FieldGuideError && !err.retryable) return fail(`Field Guide refused this: ${err.message}${err.code && err.code !== "error" ? ` (${err.code})` : ""}. Nothing was changed.`);
            if (err instanceof FieldGuideError) return fail(`Field Guide could not do this just now (${err.message}). Nothing was changed; try again later.`);
            console.error(`[mw] ${name} failed:`, err);
            return fail("MyWildflower could not answer just now. Try again in a moment.");
          }
        });
      const libraryFor = async (me: connector.Me) => (libraryLinksOf ? libraryLinksOf(me.userId) : undefined);
      const email = () => String(ctx.user.email ?? "");

      // ---- reading

      tool<{ query: string; limit?: number }>(
        "mywildflower_find_person",
        "Find a person",
        "Search the Wildflower network directory for people by name, email, school, city, state or role (for example Teacher Leader). Answers name, email, location, roles, schools and a link to the person's page.",
        { query: z.string().describe("Words to look for; every word must match"), limit: z.number().int().min(1).max(25).optional().describe("How many to return (default 10)") },
        (me, args) => connector.findPeople(opts, me, args),
      );
      tool<{ query: string; limit?: number }>(
        "mywildflower_find_school",
        "Find a school",
        "Search the Wildflower network directory for schools by name, former name, city, state, charter or governance type. Answers location, ages served, opening date, contact details, the school's people and a link to the school's page.",
        { query: z.string().describe("Words to look for; every word must match"), limit: z.number().int().min(1).max(25).optional().describe("How many to return (default 10)") },
        (me, args) => connector.findSchools(opts, me, args),
      );
      tool<Record<string, never>>(
        "mywildflower_my_schools",
        "My schools and checklists",
        "The signed-in person's schools and the checklists they can open (open school checklist, school startup journey), each with its id, a count of milestones by status, the startup team's Operations Guide and Regional Growth Lead, and a link. Call this first for any question about the person's own school.",
        {},
        (me) => connector.mySchools(opts, me),
      );
      tool<{ workflow_id?: string; school_id?: string; limit?: number }>(
        "mywildflower_open_checklist_items",
        "Open checklist items",
        "Milestones that are not done yet on the signed-in person's school checklists and startup journey, most pressing first (in progress, then ready to start, then waiting; earliest due date first), with due dates and step counts. With no arguments it covers all of the person's schools.",
        {
          workflow_id: z.string().optional().describe("Only this checklist or journey (id from mywildflower_my_schools)"),
          school_id: z.string().optional().describe("Only this school (id from mywildflower_my_schools)"),
          limit: z.number().int().min(1).max(200).optional().describe("Most items per checklist (default 40)"),
        },
        (me, args) => connector.openChecklistItems(opts, me, args),
      );
      tool<{ workflow_id: string; phase?: string; status?: string; include_steps?: boolean }>(
        "mywildflower_get_workflow",
        "Whole checklist or journey",
        "Every milestone of one open school checklist or school startup journey, in order, with its status, phase, categories, dates, the unfinished milestones it waits on, and its steps (id, done or not, a decision's options with their ids, who is on it). Use it to say what is complete, what comes next and what comes later, and for the ids the step tools need. Only for the person's own schools and teams (admins and staff: any).",
        {
          workflow_id: z.string().describe("Id of the checklist or journey, from mywildflower_my_schools"),
          phase: z.string().optional().describe("Only this phase: visioning, planning, startup or open"),
          status: z.enum(["done", "in progress", "to do", "up next"]).optional().describe("Only milestones with this status"),
          include_steps: z.boolean().optional().describe("Whether to list each milestone's steps. By default steps are listed when 60 or fewer milestones are shown"),
        },
        (me, args) => connector.getWorkflow(opts, me, args),
      );
      tool<{ school_id?: string; workflow_id?: string; limit?: number }>(
        "mywildflower_next_steps",
        "What to do next",
        "The few best things to work on now at the person's school(s): milestones in progress, then ones ready to start, earliest due first, and only ones nothing is waiting on (MyWildflower would accept completing their steps). Each with why (due date, and the milestones finishing it lets start), its open steps with ids, each step's documents, and the Library's copy of a document when the Library has it.",
        {
          school_id: z.string().optional().describe("Only this school (id from mywildflower_my_schools)"),
          workflow_id: z.string().optional().describe("Only this checklist or journey"),
          limit: z.number().int().min(1).max(15).optional().describe("How many milestones (default 5)"),
        },
        async (me, args) => connectorActions.nextSteps(opts, me, args, await libraryFor(me)),
      );
      tool<{ question?: string }>(
        "mywildflower_app_help",
        "Help using MyWildflower",
        "Short help articles about using MyWildflower itself: where things are, what checklist statuses mean, working on steps and decisions, inviting a partner, profiles and qualifications, the school's team, the Library, the facilities toolkit, the board tool, connecting Claude and what Claude can and cannot do. Also says what this person may do (their schools and roles, whether they are Wildflower staff or an administrator, whether the Library is on). Not for how to run a school: that is the Library.",
        { question: z.string().max(500).optional().describe("The person's question in their own words. Leave out to list the articles.") },
        async (me, args) => {
          const found = searchHelp(args.question);
          const schools = await connector.mySchools(opts, me);
          const features = await featuresFor(opts.pool, me.userId).catch(() => [] as string[]);
          return {
            articles: found.matches.map((a) => ({ title: a.title, text: a.body })),
            otherArticles: found.titles.filter((t) => !found.matches.some((m) => m.title === t)),
            note: found.matches.length || !args.question ? undefined : "No help article matches. If this is about running a school, try the Library (search_wisdom); if the app seems wrong, offer feedback_send.",
            you: {
              name: me.name,
              schools: schools.schools.map((s) => ({ name: s.name, yourRoles: s.yourRoles, link: s.link })),
              supportTeam: schools.workflows.flatMap((w) => w.supportTeam),
              wildflowerStaff: me.isStaff === true || undefined,
              administrator: me.isAdmin || undefined,
              library: features.includes("library") ? "on" : "off (a MyWildflower administrator can turn it on under Admin > Beta access)",
              boardTool: features.includes("board") ? "on" : "off",
              canChange: me.isAdmin || me.isStaff
                ? "Every school's checklists and profiles (as Wildflower staff or an administrator)."
                : "Only the schools listed here where they are a teacher leader or on the startup team, and their own profile.",
            },
          };
        },
      );

      // ---- checklist and journey steps

      const stepTool = (
        name: string,
        title: string,
        description: string,
        which: connectorActions.StepChange,
        schema: Record<string, z.ZodTypeAny>,
      ) =>
        tool<{ step_id: string; option_id?: string; person_id?: string }>(
          name, title, description, { step_id: z.string().describe("The step's id, from mywildflower_get_workflow or mywildflower_next_steps"), ...schema },
          async (me, args) => connectorActions.changeStep(opts, me, which, args, await libraryFor(me)),
          change,
        );
      stepTool(
        "mywildflower_complete_step",
        "Mark a step done",
        "Mark one checklist or startup-journey step complete for the signed-in person, as \"Mark task complete\" does. Only when the person has told you it is done, after reading the step back and getting a yes. Refused while the step's milestone waits on earlier milestones (the error names them), and for another school's steps. Completing a step already done changes nothing.",
        "complete",
        {},
      );
      stepTool(
        "mywildflower_reopen_step",
        "Mark a step not done",
        "Take back the signed-in person's completion of a step (\"Mark incomplete\"). Refused once the whole milestone is finished.",
        "uncomplete",
        {},
      );
      stepTool(
        "mywildflower_choose_option",
        "Make a decision",
        "Record the person's choice on a decision step (\"Make final decision\"): it completes the step. Read back the question and the option, and get a yes; a decision is not easily changed afterwards. Choosing the option already chosen changes nothing; a different option once decided is refused (Wildflower support changes decisions).",
        "select_option",
        { option_id: z.string().describe("The option's id, from the step's options") },
      );
      stepTool(
        "mywildflower_assign_step",
        "Put someone on a step",
        "Put a person on a step (\"Add to my to do list\" or \"Assign to\"). Without person_id it is the signed-in person. The person must be someone who may act for the school (its teacher leaders or startup team); others are refused. Doing it twice changes nothing.",
        "assign",
        { person_id: z.string().optional().describe("The person's id from the school's people (mywildflower_find_school) or the step's assignees") },
      );
      stepTool(
        "mywildflower_unassign_step",
        "Take someone off a step",
        "Take a person off a step (\"Remove from to do list\").",
        "unassign",
        { person_id: z.string().describe("The assignee's id, from the step's assignees") },
      );
      tool<{ milestone_id: string; title: string; description?: string; each_person?: boolean }>(
        "mywildflower_add_step",
        "Add the team's own step",
        "Add a step of the team's own to one of its milestones, after the milestone's other steps. Read back the title and milestone and get a yes. If a step with the same title is already on the milestone, it is answered instead of adding a second.",
        {
          milestone_id: z.string().describe("The milestone's id, from mywildflower_get_workflow"),
          title: z.string().trim().min(1).max(250),
          description: z.string().max(5000).optional(),
          each_person: z.boolean().optional().describe("true when each person on the team must do it themselves (default: one person finishing it finishes it)"),
        },
        (me, args) => connectorActions.addStep(opts, me, args),
        change,
      );

      // ---- the person's own records

      const profileShape: Record<string, z.ZodTypeAny> = {
        first_name: z.string().max(100).optional(), last_name: z.string().max(100).optional(),
        email: z.string().email().optional().describe("Only an administrator may change an address to a Wildflower staff address"),
        phone: z.string().max(50).optional(), pronouns: z.string().max(50).optional(), pronouns_other: z.string().max(100).optional(),
        primary_language: z.string().max(100).optional(), primary_language_other: z.string().max(100).optional(), preferred_language: z.string().max(100).optional(),
        about: z.string().max(5000).optional(), montessori_certified: z.boolean().optional(), montessori_certified_year: z.number().int().min(1900).max(2100).optional(),
        city: z.string().max(100).optional(), state: z.string().max(100).optional(),
      };
      tool<Record<string, unknown>>(
        "mywildflower_update_my_profile",
        "Change my directory profile",
        "Change the signed-in person's own directory profile (as on their profile page): name, email, phone, pronouns, languages, About text, Montessori certification, city and state. Only the fields given change. Read the new values back and get a yes. Name and phone go on to Field Guide (a name change waits for Wildflower staff there).",
        profileShape,
        async (me, args) => connectorActions.updateMyProfile(opts, me, args as any),
        change,
      );
      tool<Record<string, never>>(
        "mywildflower_get_my_demographics",
        "My demographics and home address",
        "The signed-in person's own demographic answers (each with its key, label, options and current answer) and home address, kept in Field Guide and shown only to them. Read before changing, for the keys and options.",
        {},
        async (me) => ({ ...(await own.ownProfile(email())), link: await myPage(me) }),
      );
      tool<{ answers?: Record<string, unknown>; homeAddress?: string | null }>(
        "mywildflower_update_my_demographics",
        "Change my demographics or home address",
        "Change the signed-in person's own demographic answers or home address in Field Guide (the \"About you\" card). answers is keyed by the keys mywildflower_get_my_demographics gives: { values: [...] } from the options, or { declined: true }. homeAddress null clears it. These are sensitive: change only what the person asked, read it back and get a yes. Only ever the person's own record.",
        {
          answers: z.record(z.string(), z.union([z.object({ values: z.array(z.string().max(200)).max(20) }), z.object({ declined: z.literal(true) })])).optional(),
          homeAddress: z.string().max(1000).nullable().optional(),
        },
        async (me, args) => ({ ...(await own.saveOwnProfile(email(), args)), link: await myPage(me) }),
        change,
      );
      tool<Record<string, never>>(
        "mywildflower_list_my_qualifications",
        "My qualifications",
        "The signed-in person's own qualifications from Field Guide: Montessori credentials (read only) and the others they reported (each with its id and updatedAt).",
        {},
        async (me) => ({ ...(await quals.listMyQualifications(email())), link: await myPage(me) }),
      );
      const qualShape: Record<string, z.ZodTypeAny> = {
        kind: z.string().max(80).optional().describe("The kind of qualification, as Field Guide names it (for example degree, certificate, training, first_aid_cpr)"),
        title: z.string().max(300).optional(), code: z.string().max(80).optional(), stateCode: z.string().max(10).optional(),
        fieldOfStudy: z.string().max(200).optional(), issuer: z.string().max(300).optional(),
        credits: z.number().optional(), creditUnit: z.enum(["semester", "quarter"]).optional(), hours: z.number().optional(),
        status: z.string().max(50).optional(), issuedOn: z.string().max(10).optional().describe("YYYY-MM-DD"), expiresOn: z.string().max(10).optional().describe("YYYY-MM-DD"),
        note: z.string().max(2000).optional(),
      };
      tool<Record<string, unknown>>(
        "mywildflower_add_my_qualification",
        "Add a qualification of mine",
        "Report one of the signed-in person's own qualifications to Field Guide (kept as self-reported; staff may check it). Needs kind and title. Read it back and get a yes. Pass a new request_key for each new qualification; the same key again returns the same row instead of adding a second.",
        { ...qualShape, request_key: z.string().min(1).max(200).describe("Any id for this qualification, so a retry does not add it twice") },
        async (me, args) => {
          const { request_key, ...body } = args as Record<string, unknown>;
          return { ...(await quals.addMyQualification(email(), { ...body, requestKey: request_key })), link: await myPage(me) };
        },
        change,
      );
      tool<Record<string, unknown>>(
        "mywildflower_update_my_qualification",
        "Correct a qualification of mine",
        "Correct one of the signed-in person's own qualifications. expected_updated_at is the updatedAt from mywildflower_list_my_qualifications; if someone saved it since, Field Guide refuses and you read again. Montessori credentials cannot be changed here.",
        { qualification_id: z.string().max(80), expected_updated_at: z.string().max(40), ...qualShape },
        async (me, args) => {
          const { qualification_id, expected_updated_at, ...body } = args as Record<string, unknown>;
          return { ...(await quals.updateMyQualification(email(), String(qualification_id), { ...body, expectedUpdatedAt: expected_updated_at })), link: await myPage(me) };
        },
        change,
      );
      tool<{ qualification_id: string }>(
        "mywildflower_archive_my_qualification",
        "Put away a qualification of mine",
        "Put away one of the signed-in person's own qualifications (Field Guide keeps it; nothing is deleted). Read back which one and get a yes.",
        { qualification_id: z.string().max(80) },
        async (me, args) => ({ ...(await quals.archiveMyQualification(email(), args.qualification_id)), link: await myPage(me) }),
        change,
      );

      // ---- the school

      tool<Record<string, unknown>>(
        "mywildflower_update_school_profile",
        "Change my school's profile",
        "Change a school's profile for someone who may act for it (its teacher leaders and startup team; Wildflower staff): About text (English, Spanish), website, phone, email, Facebook, Instagram, anticipated open date, opened on, enrollment, classrooms, ages served (the whole list) and city and state. Only the fields given change. Contact details and About text go on to Field Guide. Name, status and affiliation are kept by Wildflower staff and are not changed here. Read the new values back and get a yes.",
        {
          school_id: z.string().describe("The school's id, from mywildflower_my_schools"),
          about: z.string().max(10000).optional(), about_es: z.string().max(10000).optional(),
          website: z.string().max(500).optional(), phone: z.string().max(50).optional(), email: z.string().email().optional(),
          facebook: z.string().max(500).optional(), instagram: z.string().max(500).optional(),
          expected_start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Anticipated open date, YYYY-MM-DD"),
          opened_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          max_enrollment: z.number().int().min(0).max(10000).optional(), num_classrooms: z.number().int().min(0).max(100).optional(),
          ages_served: z.array(z.string().max(60)).max(20).optional().describe("Replaces the whole list"),
          city: z.string().max(100).optional(), state: z.string().max(100).optional(),
        },
        (me, args) => connectorActions.updateSchoolProfile(opts, me, args as any),
        change,
      );
      tool<{ school_id: string }>(
        "mywildflower_get_school_team",
        "My school's staff team",
        "The school's staff team from Field Guide: everyone with a school role, current first, each with roleId, personId, name, email, role, startedOn, endedOn. Field Guide shows it to the school's current teacher leaders only.",
        { school_id: z.string().describe("The school's id, from mywildflower_my_schools") },
        async (me, args) => {
          const s = await connectorActions.schoolInFieldGuide(opts, me, args.school_id);
          return { ...(await team.schoolTeam(s.fgSchoolId, s.email)), school: { id: s.ext, name: s.name }, link: site(`/school/${s.ext}`) };
        },
      );
      tool<{ school_id: string; person_id?: string; first_name?: string; last_name?: string; email?: string; phone?: string; role: string; started_on?: string; request_key?: string }>(
        "mywildflower_add_school_staff",
        "Add someone to my school's staff",
        "Add a staff member to the school's team in Field Guide: classroom staff, a fellow or other. Give person_id for someone already tied to the school, or their name (and email if known). If they already hold the role, the current row is answered instead of a second. Teacher leader roles cannot be added or changed here: Field Guide refuses them and Wildflower records them. The school's current teacher leaders only. Read back and get a yes.",
        {
          school_id: z.string(),
          person_id: z.string().max(80).optional().describe("Field Guide person id from mywildflower_get_school_team"),
          first_name: z.string().max(100).optional(), last_name: z.string().max(100).optional(), email: z.string().email().optional(), phone: z.string().max(50).optional(),
          role: z.enum(team.STAFF_ROLES),
          started_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          request_key: z.string().max(100).optional().describe("Any id for this addition, so a retry does not add it twice"),
        },
        async (me, args) => {
          const s = await connectorActions.schoolInFieldGuide(opts, me, args.school_id);
          const body = args.person_id
            ? { personId: args.person_id, role: args.role, startedOn: args.started_on }
            : { person: { firstName: String(args.first_name ?? ""), lastName: args.last_name, email: args.email, phone: args.phone }, role: args.role, startedOn: args.started_on };
          return { staff: await team.addSchoolStaff(s.fgSchoolId, s.email, body, args.request_key), school: { id: s.ext, name: s.name }, link: site(`/school/${s.ext}`) };
        },
        change,
      );
      tool<{ school_id: string; role_id: string; role?: string; started_on?: string; ended_on?: string | null }>(
        "mywildflower_change_school_staff",
        "Change or end a staff role",
        "Change a staff member's role or dates on the school's team in Field Guide, or end the role when they leave (ended_on; nothing is deleted). The role must be on this school's team. Teacher leader roles are refused (Wildflower records them). The school's current teacher leaders only. Read back and get a yes.",
        {
          school_id: z.string(),
          role_id: z.string().max(80).describe("roleId from mywildflower_get_school_team"),
          role: z.enum(team.STAFF_ROLES).optional(),
          started_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          ended_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().describe("The last day in the role; null reopens it"),
        },
        async (me, args) => {
          const s = await connectorActions.schoolInFieldGuide(opts, me, args.school_id);
          const body: Record<string, unknown> = {};
          if (args.role !== undefined) body.role = args.role;
          if (args.started_on !== undefined) body.startedOn = args.started_on;
          if (args.ended_on !== undefined) body.endedOn = args.ended_on;
          if (!Object.keys(body).length) throw new connector.ConnectorError("Nothing to change: give role, started_on or ended_on.");
          return { staff: await team.changeSchoolStaff(s.fgSchoolId, s.email, args.role_id, body), school: { id: s.ext, name: s.name }, link: site(`/school/${s.ext}`) };
        },
        change,
      );

      // ---- administrators, school facts, staffing, state rules, providers and the school's board (connector-tools.ts)
      registerMoreTools({ tool, readOnly, change, opts, ctx, site });
    },
  });
  console.log("[mw] connector tools registered");
}

/**
 * The Library (Wildflower Wisdom), at /library-api, behind the "library" beta switch. It is off unless
 * MW_LIBRARY is "1", so the code can be released before the data has been copied in. A failure here
 * leaves the Library off and the rest of the app running.
 */
async function mountLibraryModule(app: Express, pool: import("pg").Pool, jwtSecret: string, base: string) {
  // When the Library is off or could not start, its addresses still answer 404, not the site's page.
  const notFound = () => app.use("/library-api", (_req, res) => { res.status(404).json({ error: "Not found" }); });
  if (process.env.MW_LIBRARY !== "1") { notFound(); return; }
  // Where the person's current school is in the journey, in the Library's words: "open" for an open
  // school, else the startup journey's phase (visioning, planning or startup). Null when there is none.
  const schoolStage = async (personId: number | null): Promise<string | null> => {
    if (personId == null) return null;
    const { rows } = await pool.query<{ status: string | null; current_phase: string | null }>(
      `SELECT s.status, w.current_phase FROM school_relationships sr
         JOIN schools s ON s.id = sr.school_id AND s.deleted_at IS NULL
         LEFT JOIN LATERAL (
           SELECT current_phase FROM workflow_instance_workflows
            WHERE school_id = s.id AND deleted_at IS NULL ORDER BY id LIMIT 1
         ) w ON true
        WHERE sr.person_id = $1 AND sr.deleted_at IS NULL AND (sr.end_date IS NULL OR sr.end_date >= CURRENT_DATE)
          AND s.status IN ('Open', 'Emerging')
        ORDER BY sr.id DESC LIMIT 1`,
      [personId],
    );
    const r = rows[0];
    if (!r) return null;
    if (r.status === "Open") return "open";
    return r.current_phase && ["visioning", "planning", "startup"].includes(r.current_phase) ? r.current_phase : null;
  };
  // Wildflower staff (Wisdom's Staff tab): someone on Field Guide's staff list (isWildflowerStaff above).
  // Administrators are staff too (see Wisdom's auth).
  const person = async (u: { id: number; email: string; is_admin: boolean | null; person_id: number | null }) => {
    const { rows } = await pool.query<{ first_name: string | null; last_name: string | null }>(
      "SELECT first_name, last_name FROM people WHERE id = $1",
      [u.person_id],
    );
    const name = [rows[0]?.first_name, rows[0]?.last_name].filter(Boolean).join(" ") || u.email;
    return { mwUserId: u.id, email: u.email, name, isAdmin: u.is_admin === true, isStaff: await isWildflowerStaff(u.email), features: await featuresFor(pool, u.id), schoolStage: await schoolStage(u.person_id) };
  };
  let connectorHook: ((m: any) => void) | null = null;
  try {
    const platform: any = await import("../platform");
    if (typeof platform.registerConnectorModule === "function") connectorHook = platform.registerConnectorModule;
  } catch { /* no connector on this host */ }
  try {
    const { mountLibrary } = await import("../wisdom/mount");
    const mounted = await mountLibrary(app, {
      identify: async (req) => {
        const user = await userFromCookie(req, { pool, jwtSecret });
        return user ? person(user) : null;
      },
      findPersonByName: async (name) => {
        const { rows } = await pool.query<{ id: number }>(
          `SELECT id FROM people
            WHERE deleted_at IS NULL AND active IS TRUE
              AND lower(regexp_replace(trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '\\s+', ' ', 'g')) = $1
            LIMIT 2`,
          [name],
        );
        return rows.length === 1 ? rows[0].id : null;
      },
      // The network's active people for the Experts page: who they are (teacher leader, Foundation staff or
      // other, from their roles and address), their current school and place, and their photo when it is a
      // plain address.
      // Knowledge kept as data (the state cards), so Wisdom's search, Questions and map point to it.
      cards: {
        topics: Object.entries(STATE_CARD_TOPICS).map(([key, t]) => ({ key, title: t.title, description: t.description, subjobKeys: t.subjobKeys, keywords: t.keywords })),
        states: STATE_NAMES,
        // coaches, consultants, trainers and vendors (Field Guide providers), and the board tool's sample resolutions
        sources: [providerCards, resolutionCardSource],
      },
      listPeople: async () => {
        const tags = (type: string, id: string) =>
          `(SELECT coalesce(array_agg(t.name ORDER BY tg.id), '{}') FROM taggings tg JOIN tags t ON t.id = tg.tag_id
             WHERE tg.taggable_type = '${type}' AND tg.taggable_id = ${id} AND tg.context = 'roles')`;
        const { rows } = await pool.query<{ id: number; first_name: string | null; last_name: string | null; email: string | null; image_url: string | null; roles: string[]; school: string | null; school_roles: string[] | null; city: string | null; state: string | null }>(
          `SELECT p.id, p.first_name, p.last_name, p.email, p.image_url, ${tags("Person", "p.id")} AS roles,
                  sc.name AS school, sc.roles AS school_roles, a.city, a.state
             FROM people p
             LEFT JOIN LATERAL (
               SELECT s.name, ${tags("SchoolRelationship", "sr.id")} AS roles FROM school_relationships sr
                 JOIN schools s ON s.id = sr.school_id AND s.deleted_at IS NULL
                WHERE sr.person_id = p.id AND sr.deleted_at IS NULL AND (sr.end_date IS NULL OR sr.end_date >= CURRENT_DATE)
                ORDER BY sr.id DESC LIMIT 1
             ) sc ON true
             LEFT JOIN LATERAL (SELECT city, state FROM addresses WHERE addressable_type = 'Person' AND addressable_id = p.id AND deleted_at IS NULL ORDER BY id LIMIT 1) a ON true
            WHERE p.deleted_at IS NULL AND p.active IS TRUE`,
        );
        return rows.map((r) => {
          const roles = [...new Set([...(r.roles ?? []), ...(r.school_roles ?? [])])];
          const all = roles.join(" ").toLowerCase();
          // A Foundation role wins over a teacher leader one: staff often also hold a teacher leader role
          // (a demo school, or a school they started before joining), and should show as staff.
          const staffRole = /foundation|ops guide|operations guide|growth lead|wildflower support|wildflower staff/.test(all);
          const kind = staffRole ? "staff" as const
            : /teacher leader/.test(all) ? "tl" as const
            : /partner|guide|staff/.test(all) || /@wildflowerschools\.org$/i.test(r.email ?? "") ? "staff" as const
            : "other" as const;
          return {
            id: r.id,
            name: [r.first_name, r.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim() || "Someone",
            email: r.email,
            kind,
            roles,
            school: r.school,
            place: [r.city, r.state].filter(Boolean).join(", ") || null,
            image: r.image_url && /^https:\/\//.test(r.image_url) ? r.image_url : null,
          };
        });
      },
      connector: connectorHook ? {
        register: connectorHook,
        base,
        identifyById: async (id) => {
          if (!Number.isInteger(id)) return null;
          const { rows } = await pool.query(
            "SELECT id, email, is_admin, person_id FROM users WHERE id = $1 AND deleted_at IS NULL",
            [id],
          );
          return rows[0] ? person(rows[0]) : null;
        },
      } : undefined,
    });
    if (!mounted) notFound();
    else {
      // The Library's copy of a step's documents, for the connector's next-steps tool (when the Library is on for the person).
      const { libraryLinksFor, shareBoardDocument, sharedDocumentStatus, withdrawSharedDocument } = await import("../wisdom/mount");
      // Board documents shared with the network go into the Library as the person who shared them.
      const byEmail = async (email: string) => {
        const { rows } = await pool.query("SELECT id, email, is_admin, person_id FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL", [email]);
        return rows.length === 1 ? person(rows[0]) : null;
      };
      setLibrarySharing({
        available: async (email) => !!(await byEmail(email))?.features.includes("library"),
        publish: async (email, doc) => { const who = await byEmail(email); return who ? shareBoardDocument(who, doc) : null; },
        withdraw: withdrawSharedDocument,
        status: sharedDocumentStatus,
      });
      libraryLinksOf = async (mwUserId) => {
        const { rows } = await pool.query("SELECT id, email, is_admin, person_id FROM users WHERE id = $1 AND deleted_at IS NULL", [mwUserId]);
        if (!rows[0]) return undefined;
        const who = await person(rows[0]);
        if (!who.features.includes("library")) return undefined;
        return (urls: string[]) => libraryLinksFor(who, urls, base);
      };
    }
  } catch (err) {
    console.error("[wisdom] the Library could not be mounted:", (err as Error).message);
    notFound();
  }
}
