// Sealing the finance sign-ins (QuickBooks, Stripe, Gusto tokens) before they go in the database: AES-256-GCM with a
// key made from the FINANCE_TOKEN_KEY secret. A database copy (staging copies live data) holds nothing usable without
// that secret. Without FINANCE_TOKEN_KEY, connecting is off.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const keyFrom = (secret: string) => createHash("sha256").update(`mywildflower-finance:${secret}`).digest();

export function tokenKeyConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.FINANCE_TOKEN_KEY ?? "").length >= 32;
}

function key(env: NodeJS.ProcessEnv): Buffer {
  if (!tokenKeyConfigured(env)) throw new Error("FINANCE_TOKEN_KEY is not set (32 characters or more)");
  return keyFrom(env.FINANCE_TOKEN_KEY!);
}

export function seal(value: unknown, env: NodeJS.ProcessEnv = process.env): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(env), iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

export function unseal<T = any>(sealed: string, env: NodeJS.ProcessEnv = process.env): T {
  const [iv, tag, body] = sealed.split(".").map((s) => Buffer.from(s, "base64url"));
  if (!iv || !tag || !body) throw new Error("sealed value is malformed");
  const d = createDecipheriv("aes-256-gcm", key(env), iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString("utf8"));
}

/** A random value for an OAuth state. */
export const newState = () => randomBytes(24).toString("base64url");
