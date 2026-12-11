import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

/** Devise stored bcrypt hashes with cost 12 and no pepper, so they verify as they are. */
export const BCRYPT_COST = 12;

export async function verifyPassword(password: string, encrypted: string): Promise<boolean> {
  if (!password || !encrypted) return false;
  // Ruby's bcrypt writes "$2a$"; bcryptjs reads it.
  try {
    return await bcrypt.compare(password, encrypted);
  } catch {
    return false;
  }
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

/** Same shape as Devise.friendly_token: 20 URL-safe characters. */
export function friendlyToken(length = 20): string {
  return randomBytes(Math.ceil((length * 3) / 4))
    .toString("base64url")
    .replace(/[lIO0]/g, (c) => ({ l: "s", I: "x", O: "y", "0": "z" })[c]!)
    .slice(0, length);
}

/** Same shape as the Rails external identifiers: "ab12-cd34". */
export function externalIdentifier(): string {
  return `${randomBytes(2).toString("hex")}-${randomBytes(2).toString("hex")}`;
}
