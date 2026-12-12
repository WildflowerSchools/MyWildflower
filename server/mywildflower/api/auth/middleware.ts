import type { NextFunction, Request, Response } from "express";
import type { MwOptions, UserRow } from "../types";
import { readJwt } from "./jwt";
import { mayUseStaging } from "../../../staging";

export const UNAUTHENTICATED = { error: "You need to sign in or sign up before continuing." };

/** Reads "Authorization: Bearer <jwt>" and loads the user, or returns null. */
export async function userFromRequest(req: Request, opts: MwOptions, header = req.get("authorization") ?? ""): Promise<UserRow | null> {
  // Any number of "Bearer " prefixes is accepted.
  const match = header.match(/^(?:Bearer\s+)+(.+)$/i);
  if (!match) return null;
  const payload = readJwt(match[1], opts.jwtSecret, opts.now?.());
  if (!payload) return null;
  const { rows } = await opts.pool.query<UserRow>(
    "SELECT * FROM users WHERE external_identifier = $1 AND deleted_at IS NULL",
    [payload.sub],
  );
  const user = rows[0];
  // Signing out replaces users.jti, which cancels every token issued before it.
  if (!user || user.jti !== payload.jti) return null;
  // The staging copy lets only staff in (always true on the live app).
  if (!mayUseStaging({ email: user.email, isAdmin: user.is_admin })) return null;
  return user;
}

export function requireUser(opts: MwOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await userFromRequest(req, opts);
      if (!user) return res.status(401).json(UNAUTHENTICATED);
      req.mwUser = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** The site keeps its token in a cookie named "auth"; read it for the one call the site makes without the header. */
export function authCookie(req: Request): string {
  for (const part of (req.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === "auth") {
      try {
        return decodeURIComponent(part.slice(at + 1).trim());
      } catch {
        return "";
      }
    }
  }
  return "";
}

/** Sign-in by header or, failing that, by the site's own cookie (sent only when the API shares the site's address). */
export function requireUserOrCookie(opts: MwOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (await userFromRequest(req, opts)) ?? (await userFromRequest(req, opts, authCookie(req)));
      if (!user) return res.status(401).json(UNAUTHENTICATED);
      req.mwUser = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.mwUser?.is_admin) return res.status(401).json({ message: "Unauthorized" });
  next();
}
