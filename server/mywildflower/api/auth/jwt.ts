import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import type { UserRow } from "../types";

export const JWT_LIFETIME_SECONDS = 30 * 24 * 60 * 60;

export interface JwtPayload {
  sub: string;
  scp: "user";
  aud: null;
  iat: number;
  exp: number;
  jti: string;
}

/** Same claims devise-jwt issued: sub is the user's external id, jti must match users.jti. */
export function issueJwt(user: Pick<UserRow, "external_identifier" | "jti">, secret: string, now = new Date()): string {
  const iat = Math.floor(now.getTime() / 1000);
  const payload: JwtPayload = {
    sub: user.external_identifier,
    scp: "user",
    aud: null,
    iat,
    exp: iat + JWT_LIFETIME_SECONDS,
    jti: user.jti,
  };
  return jwt.sign(payload, secret, { algorithm: "HS256" });
}

export function readJwt(token: string, secret: string, now = new Date()): JwtPayload | null {
  try {
    const payload = jwt.verify(token, secret, {
      algorithms: ["HS256"],
      clockTimestamp: Math.floor(now.getTime() / 1000),
    }) as unknown as JwtPayload;
    if (payload.scp !== "user" || typeof payload.sub !== "string" || typeof payload.jti !== "string") return null;
    return payload;
  } catch {
    return null;
  }
}

export function newJti(): string {
  return randomUUID();
}
