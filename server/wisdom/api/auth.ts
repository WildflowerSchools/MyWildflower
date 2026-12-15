import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express5";
import { OAuth2Client } from "google-auth-library";
import { and, eq, getDb, gt, sessions, users } from "../db/index.js";
import { isResourceLanguage, parseRegionFilter, type SessionUser } from "../shared/index.js";
import { env } from "./env.js";
import { getSettings } from "./settings.js";

const COOKIE = "wfw_session";
const STATE_COOKIE = "wfw_oauth_state";
const SESSION_DAYS = 30;


function sign(value: string): string { return `${value}.${createHmac("sha256", env.sessionSecret).update(value).digest("base64url")}`; }
function unsign(signed: string | undefined): string | null {
  if (!signed) return null;
  const i = signed.lastIndexOf("."); if (i < 0) return null;
  const value = signed.slice(0, i), mac = signed.slice(i + 1);
  const expected = createHmac("sha256", env.sessionSecret).update(value).digest("base64url");
  if (mac.length !== expected.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  return value;
}
export function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) { const i = part.indexOf("="); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
function cookieOptions(maxAgeSeconds: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: env.isProd || env.appBaseUrl.startsWith("https"), path: "/", maxAge: maxAgeSeconds * 1000 };
}

// Wisdom's own Google sign-in and sessions are not used inside MyWildflower (one sign-in for the whole
// app). These stay so the copied routes compile; nothing mounts them.
export function callbackUrl(): string { return `${env.appBaseUrl}/library-api/auth/google/callback`; }
export function beginGoogleLogin(_req: Request, res: Response): void { res.status(404).send("Not found"); }
export async function finishGoogleLogin(_req: Request, res: Response): Promise<void> { res.status(404).send("Not found"); }
export async function logout(_req: Request, res: Response): Promise<void> { res.status(404).json({ error: "Sign out of MyWildflower instead" }); }

/**
 * In MyWildflower, people sign in with their MyWildflower account, not Google. The host hands this
 * module a function that reads the signed-in MyWildflower user from the request (see ../mount.ts).
 * Each MyWildflower user gets a Wisdom user row, matched by email so the history of people who used
 * the old Wisdom site (questions, ratings, language choices) carries over. Staff means Wildflower
 * staff (the host decides: program staff and administrators).
 */
/** schoolStage: where the person's school is in the journey (see the host), the Library's default stage. */
export interface MwIdentity { mwUserId: number; email: string; name: string; isAdmin: boolean; isStaff?: boolean; schoolStage?: string | null }
let identify: ((req: Request) => Promise<MwIdentity | null>) | null = null;
export function setIdentify(fn: (req: Request) => Promise<MwIdentity | null>): void { identify = fn; }

/** The Wisdom user row for a MyWildflower person, made or refreshed (matched by email). */
export async function wisdomUserFor(who: MwIdentity): Promise<SessionUser | null> {
  const email = who.email.toLowerCase();
  const role = who.isAdmin || who.isStaff ? "staff" : "teacher_leader";
  const [u] = await getDb().insert(users).values({ googleSub: `mw:${who.mwUserId}`, email, name: who.name || email, role, lastLoginAt: new Date() })
    .onConflictDoUpdate({ target: users.email, set: { name: who.name || email, role, lastLoginAt: new Date() } })
    .returning({ id: users.id, email: users.email, name: users.name, role: users.role, resourceLanguage: users.resourceLanguage, resourceRegions: users.resourceRegions });
  return u ? { id: u.id, email: u.email, name: u.name, role: u.role === "staff" ? "staff" : "teacher_leader", resourceLanguage: isResourceLanguage(u.resourceLanguage) ? u.resourceLanguage : "all", resourceRegions: parseRegionFilter(u.resourceRegions) } : null;
}

export async function resolveUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  req.wisdomUser = null;
  try {
    const who = identify ? await identify(req) : null;
    if (who) req.wisdomUser = await wisdomUserFor(who);
  } catch (e) { console.warn("[wisdom] user lookup failed:", (e as Error).message); }
  next();
}
export function requireUser(req: Request, res: Response, next: NextFunction): void {
  if (!req.wisdomUser) { res.status(401).json({ error: "Sign in required" }); return; }
  next();
}
export function requireStaff(req: Request, res: Response, next: NextFunction): void {
  if (!req.wisdomUser) { res.status(401).json({ error: "Sign in required" }); return; }
  if (req.wisdomUser.role !== "staff") { res.status(403).json({ error: "Staff only" }); return; }
  next();
}
export function actor(req: Request): string { return req.wisdomUser ? `${req.wisdomUser.name} <${req.wisdomUser.email}>` : "anonymous"; }

export async function devLogin(_req: Request, res: Response): Promise<void> { res.status(404).send("Not found"); }
