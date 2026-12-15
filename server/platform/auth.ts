// Sign-in for WildflowerOS. Replaces server/replitAuth.ts and keeps its exports
// (getSession, setupAuth, isAuthenticated) and the req.user shape the existing routes read
// (req.user.dbUserId, req.user.claims.email), so the rest of the app is unchanged.
//
// One sign-in for the whole app. The primary way in is the app's email sign-in (MyWildflower's password
// or emailed link, at EMAIL_LOGIN_PATH), which calls signIn() once it has checked the person. Google
// sign-in is optional: it turns on only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set, with
// https://<domain>/api/auth/google/callback as a redirect URI. Wildflower staff are the people on Field Guide's
// staff list (./staff.ts), by a verified sign-in address (checked in Postgres by wf_is_staff()).
// Needs SESSION_SECRET.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import express from "express";
import { rateLimit } from "express-rate-limit";
import type { Express, NextFunction, Request, RequestHandler, Response } from "express";
import session from "express-session";
import { mayUseStaging, STAGING_SIGN_IN_REFUSED } from "../staging";
import connectPg from "connect-pg-simple";
import passport from "passport";
import { OAuth2Client } from "google-auth-library";
import { storage } from "../storage";
import { asSystem } from "./db";

export interface SessionUser {
  dbUserId: string;
  claims: { sub: string; email: string; first_name?: string; last_name?: string; profile_image_url?: string };
  expires_at: number;
  isStaff: boolean;
}

const SESSION_DAYS = 30;
const isProd = process.env.NODE_ENV === "production";

export function getSession() {
  const ttl = SESSION_DAYS * 86400_000;
  const pgStore = connectPg(session);
  return session({
    secret: process.env.SESSION_SECRET!,
    store: new pgStore({ conString: process.env.DATABASE_URL, createTableIfMissing: false, ttl: ttl / 1000, tableName: "sessions" }),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: true, sameSite: "lax", maxAge: ttl },
  });
}

export function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}
function callbackUrl(req: Request) {
  return `https://${req.hostname}/api/auth/google/callback`;
}
function client(req: Request) {
  return new OAuth2Client({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, redirectUri: callbackUrl(req) });
}
const safeNext = (n: unknown) => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : "/");

export type Provider = "google" | "email" | "dev";
export interface Identity {
  provider: Provider;
  subject: string; // the provider's stable id for the person (Google sub, or the email sign-in's user id)
  email: string;
  emailVerified: boolean; // only true when the sign-in proved the person controls the address
  hostedDomain?: string | null; // Google's signed hd claim; for email sign-in, the verified address's domain
  name?: string; givenName?: string; familyName?: string; picture?: string;
}

/**
 * Find or create the app user for a signed-in identity, and record the identity. Wildflower staff are the
 * people on Field Guide's staff list by a verified address (Postgres checks this in wf_is_staff()); isStaff
 * here is that answer at sign-in, for showing the right screens. Access checks ask Postgres each time.
 */
export async function upsertIdentity(p: Identity): Promise<SessionUser> {
  const email = p.email.toLowerCase();
  const profile = { email, firstName: p.givenName ?? null, lastName: p.familyName ?? null, profileImageUrl: p.picture ?? null } as any;
  // Look up by email, so a person keeps one account however they sign in.
  const existing = await storage.getUserByEmail(email);
  const user = existing
    ? (await storage.updateUser(existing.id, profile), existing)
    : await storage.upsertUser(profile);
  const domain = p.provider === "google" ? (p.hostedDomain ?? null) : p.emailVerified ? email.split("@")[1] ?? null : null;
  const hd = domain ? domain.toLowerCase() : null;
  const isStaff = await asSystem(async (q) => {
    await q(
      `INSERT INTO platform_identities(provider, subject, user_id, email, email_verified, hosted_domain, name, last_login_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (provider, subject) DO UPDATE SET user_id = EXCLUDED.user_id, email = EXCLUDED.email,
         email_verified = EXCLUDED.email_verified, hosted_domain = EXCLUDED.hosted_domain, name = EXCLUDED.name, last_login_at = now()`,
      [p.provider, p.subject, user.id, email, p.emailVerified, hd, p.name ?? null],
    );
    const [s] = await q<{ ok: boolean }>("SELECT wf_is_staff_user($1::uuid) AS ok", [user.id]);
    return s?.ok === true;
  });
  return {
    dbUserId: user.id,
    claims: { sub: `${p.provider}:${p.subject}`, email, first_name: p.givenName, last_name: p.familyName, profile_image_url: p.picture },
    expires_at: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400,
    isStaff,
  };
}

/**
 * Sign a person in to the whole app (facilities, the Claude connector's consent page, and any other
 * module). The email sign-in calls this once it has checked the password or emailed link.
 */
export async function signIn(req: Request, identity: Identity): Promise<SessionUser> {
  if (!mayUseStaging({ email: identity.email })) throw Object.assign(new Error(STAGING_SIGN_IN_REFUSED), { status: 403 });
  const user = await upsertIdentity(identity);
  await new Promise<void>((ok, fail) => req.session.regenerate((err) => (err ? fail(err) : ok())));
  await new Promise<void>((ok, fail) => req.login(user, (err) => (err ? fail(err) : ok())));
  return user;
}

/**
 * End every session and Claude connection a person has, for when their account is deactivated or
 * deleted. Returns how many were ended.
 */
export async function signOutEverywhere(email: string): Promise<number> {
  const e = email.toLowerCase();
  return asSystem(async (q) => {
    const users = await q<{ id: string }>("SELECT id FROM users WHERE lower(email) = $1", [e]);
    if (!users.length) return 0;
    const ids = users.map((u) => u.id);
    const s = await q("DELETE FROM sessions WHERE sess->'passport'->'user'->>'dbUserId' = ANY($1::text[]) RETURNING sid", [ids]);
    const t = await q("DELETE FROM platform_mcp_tokens WHERE user_id = ANY($1::uuid[]) RETURNING hash", [ids]);
    return s.length + t.length;
  });
}

/**
 * Temporary test sign-in, for trying the app before the real email sign-in exists. On only while both
 * TEST_LOGIN_EMAIL and TEST_LOGIN_PASSWORD are set; delete them to turn it off. The address is not
 * treated as verified, so a test sign-in is never Foundation staff, whatever the address.
 */
const testLogin = () => {
  const email = process.env.TEST_LOGIN_EMAIL?.trim().toLowerCase();
  const password = process.env.TEST_LOGIN_PASSWORD;
  // Never alongside the real sign-in: once EMAIL_LOGIN_PATH (or Google) is set up, the test sign-in is off
  // even if its secrets were left behind.
  if (process.env.EMAIL_LOGIN_PATH || googleConfigured()) return null;
  return email && password ? { email, password } : null;
};
const sameText = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

type SignOutHook = (req: Request, res: Response) => unknown | Promise<unknown>;
const signOutHooks: SignOutHook[] = [];
/** Register something to run when a person signs out at /api/logout, before the session ends (e.g. clear a module's own cookies). */
export function onSignOut(fn: SignOutHook): void { if (!signOutHooks.includes(fn)) signOutHooks.push(fn); }

/** Where the app's email sign-in page is (EMAIL_LOGIN_PATH, e.g. /login), if it is set up. */
export const emailLoginPath = () => process.env.EMAIL_LOGIN_PATH || null;

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());
  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  const login = (req: Request, res: Response, next: NextFunction, identity: Identity, to: string) =>
    signIn(req, identity).then(() => res.redirect(to), next);

  // Start Google sign-in. ?next=/path returns there afterwards.
  app.get("/api/login", (req, res) => {
    if (!googleConfigured()) {
      const path = emailLoginPath();
      if (path) { res.redirect(`${path}?next=${encodeURIComponent(safeNext(req.query.next))}`); return; }
      res.status(503).send("Sign-in is not set up yet."); return;
    }
    const state = randomBytes(16).toString("base64url");
    (req.session as any).oauthState = { state, next: safeNext(req.query.next) };
    req.session.save(() => {
      res.redirect(client(req).generateAuthUrl({ scope: ["openid", "email", "profile"], state, prompt: "select_account", access_type: "online" }));
    });
  });

  app.get("/api/auth/google/callback", async (req, res, next) => {
    try {
      const saved = (req.session as any).oauthState as { state: string; next: string } | undefined;
      delete (req.session as any).oauthState;
      const { code, state, error } = req.query as Record<string, string | undefined>;
      if (error) { res.redirect(`/facilities?auth_error=${encodeURIComponent(error)}`); return; }
      if (!code || !state || !saved || state !== saved.state) { res.status(400).send("Sign-in expired or did not match. Please try again."); return; }
      const c = client(req);
      const { tokens } = await c.getToken(code);
      if (!tokens.id_token) { res.status(400).send("Google did not return an identity token."); return; }
      const ticket = await c.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID });
      const p = ticket.getPayload();
      if (!p?.sub || !p.email || !p.email_verified) { res.status(400).send("That Google account's email could not be verified."); return; }
      login(req, res, next, { provider: "google", subject: p.sub, email: p.email, emailVerified: true, hostedDomain: p.hd, name: p.name, givenName: p.given_name, familyName: p.family_name, picture: p.picture }, saved.next);
    } catch (e) { next(e); }
  });

  // Development only, for testing without Google: /api/auth/dev?email=someone@school.org
  app.get("/api/auth/dev", async (req, res, next) => {
    if (isProd || process.env.DEV_LOGIN_ENABLED !== "1") { res.status(404).send("Not found"); return; }
    try {
      const email = String(req.query.email ?? "dev.tl@example-school.org").toLowerCase();
      login(req, res, next, { provider: "dev", subject: email, email, emailVerified: true, givenName: email.split("@")[0] }, safeNext(req.query.next));
    } catch (e) { next(e); }
  });

  // Temporary test sign-in (see testLogin above). Ten tries per 15 minutes per address.
  const testLimit = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false, message: "Too many tries. Wait 15 minutes and try again." });
  app.post("/api/auth/test", testLimit, express.urlencoded({ extended: false, limit: "2kb" }), async (req, res, next) => {
    const t = testLogin();
    if (!t) { res.status(404).send("Not found"); return; }
    const to = safeNext(req.body?.next);
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const okEmail = sameText(email, t.email);
    const okPassword = sameText(String(req.body?.password ?? ""), t.password);
    if (!okEmail || !okPassword) { res.redirect(`/facilities?auth_error=${encodeURIComponent("wrong email or password")}&next=${encodeURIComponent(to)}`); return; }
    login(req, res, next, { provider: "dev", subject: `test:${t.email}`, email: t.email, emailVerified: false, givenName: t.email.split("@")[0] }, to);
  });

  const logout = async (req: Request, res: Response) => {
    // Let other modules end their own sign-in too (one sign-out for the whole app). A failing hook never blocks sign-out.
    for (const fn of signOutHooks) { try { await fn(req, res); } catch (e) { console.error("[platform] sign-out hook failed:", e); } }
    req.logout(() => req.session.destroy(() => { res.clearCookie("connect.sid"); res.redirect("/facilities"); }));
  };
  app.get("/api/logout", logout);
  app.post("/api/logout", logout);

  app.get("/api/auth/config", (_req, res) => res.json({ google: googleConfigured(), emailLogin: emailLoginPath(), devLogin: !isProd && process.env.DEV_LOGIN_ENABLED === "1", testLogin: Boolean(testLogin()) }));
}

export const isAuthenticated: RequestHandler = (req, res, next) => {
  const user = req.user as SessionUser | undefined;
  if (!req.isAuthenticated() || !user?.dbUserId) { res.status(401).json({ message: "Unauthorized" }); return; }
  next();
};

export function currentUser(req: Request): SessionUser | null {
  const u = req.user as SessionUser | undefined;
  return req.isAuthenticated?.() && u?.dbUserId ? u : null;
}
