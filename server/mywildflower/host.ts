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
import * as platformAuth from "../platform/auth";
import { signIn, signOutEverywhere } from "../platform/auth";
import { STATES as STATE_NAMES, TOPICS as STATE_CARD_TOPICS } from "../platform/statecards/service";
import { providerCards } from "../platform/providers/service";
import { resolutionCardSource } from "../platform/board/cards";
import { z } from "zod";
import { connector, createMyWildflowerRouter, createPool, featuresFor, startSchoolYearRollOver, userFromCookie, type Mail, type MwOptions } from "./api";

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
  return async (m: Mail) => {
    await service.send({ to: m.to, from, subject: m.subject, text: m.text, html: m.html, ...(m.cc?.length ? { cc: m.cc } : {}), ...(m.bcc ? { bcc: m.bcc } : {}) });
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
  const api = createMyWildflowerRouter({
    pool,
    jwtSecret,
    frontendUrl: base,
    apiUrl: `${base}/mw`,
    appName: process.env.MW_APP_NAME || "My Wildflower",
    sendMail: mailer(),
    storage: mwStorage,
    resizeImage: mwResize,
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
    onUserRemoved: async (email) => void (await signOutEverywhere(email)),
    // Directory facts Field Guide keeps go there (platform/directory/sync.ts).
    onDirectoryEdited: async (o) => {
      const { directoryEdited } = await import("../platform/directory/sync");
      await directoryEdited(o);
    },
  });
  app.use("/mw", api);
  await mountLibraryModule(app, pool, jwtSecret, base);
  await registerConnectorTools({ pool, frontendUrl: base } as MwOptions);
  // Each school's Open School Checklist gets the new school year's items by itself (off with MW_SCHOOL_YEAR_ROLLOVER=off).
  if ((process.env.MW_SCHOOL_YEAR_ROLLOVER || "").toLowerCase() !== "off") {
    startSchoolYearRollOver({ pool, schoolYear: fixedSchoolYear } as MwOptions);
  }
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

/**
 * Read-only MyWildflower tools on the host's Claude connector. The host hands each call the
 * signed-in person; their MyWildflower account is the "email" sign-in's subject (the user id
 * passed to signIn above). Does nothing on a host without the connector hook.
 */
async function registerConnectorTools(opts: MwOptions) {
  let platform: any;
  try {
    platform = await import("../platform");
  } catch (err) {
    console.warn("[mw] connector tools not registered:", (err as Error).message);
    return;
  }
  if (typeof platform.registerConnectorModule !== "function") return;

  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  platform.registerConnectorModule({
    name: "mywildflower",
    instructions:
      "MyWildflower (read-only): the Wildflower network directory and each school's checklists. " +
      "mywildflower_find_person and mywildflower_find_school search the directory. " +
      "For questions about a person's own school, call mywildflower_my_schools first: it lists their schools and the ids of their " +
      "open school checklist and school startup journey. mywildflower_open_checklist_items lists what is not done yet; " +
      "mywildflower_get_workflow gives a whole checklist or journey, with what is done, what can be started now and what comes later. " +
      "Milestone statuses: done; in progress; to do (can be started now); up next (waits on earlier milestones). " +
      "Nothing can be changed through these tools: to mark work done, give the link to the page. Link the pages you relied on.",
    register(server: any, ctx: any) {
      const tool = <A>(
        name: string,
        title: string,
        description: string,
        inputSchema: Record<string, z.ZodTypeAny>,
        run: (me: connector.Me, args: A) => Promise<unknown>,
      ) =>
        server.registerTool(name, { title, description, inputSchema, annotations: readOnly }, async (args: A) => {
          const fail = (text: string) => ({ isError: true, content: [{ type: "text", text }] });
          try {
            const subject = await ctx.subjectFor("email");
            const me = subject == null ? null : await connector.connectorUser(opts, Number(subject));
            if (!me) return fail(`No MyWildflower account is tied to this sign-in. Sign in at ${opts.frontendUrl}/login with the email address MyWildflower knows, then connect again.`);
            return { content: [{ type: "text", text: JSON.stringify(await run(me, args)) }] };
          } catch (err) {
            if (err instanceof connector.ConnectorError) return fail(err.message);
            console.error(`[mw] ${name} failed:`, err);
            return fail("MyWildflower could not answer just now. Try again in a moment.");
          }
        });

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
        "The signed-in person's schools and the checklists they can open (open school checklist, school startup journey), each with its id, a count of milestones by status and a link. Call this first for any question about the person's own school.",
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
        "Every milestone of one open school checklist or school startup journey, in order, with its status, phase, categories, dates, the unfinished milestones it waits on, and its steps (done or not, who is assigned). Use it to say what is complete, what comes next and what comes later. Only for the person's own schools and teams (admins: any).",
        {
          workflow_id: z.string().describe("Id of the checklist or journey, from mywildflower_my_schools"),
          phase: z.string().optional().describe("Only this phase: visioning, planning, startup or open"),
          status: z.enum(["done", "in progress", "to do", "up next"]).optional().describe("Only milestones with this status"),
          include_steps: z.boolean().optional().describe("Whether to list each milestone's steps. By default steps are listed when 60 or fewer milestones are shown"),
        },
        (me, args) => connector.getWorkflow(opts, me, args),
      );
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
  // Wildflower staff (Wisdom's Staff tab): a wildflowerschools.org address (only administrators can set
  // one) or someone on Field Guide's program staff list. Administrators are staff too (see Wisdom's auth).
  const isWildflowerStaff = async (email: string): Promise<boolean> => {
    if (/@wildflowerschools\.org$/i.test(email)) return true;
    try {
      const { rows } = await pool.query("SELECT 1 FROM platform.program_staff WHERE lower(email) = lower($1) LIMIT 1", [email]);
      return rows.length > 0;
    } catch { return false; } // no roadmap tables on this host
  };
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
  } catch (err) {
    console.error("[wisdom] the Library could not be mounted:", (err as Error).message);
    notFound();
  }
}
