import { createHmac, timingSafeEqual } from "node:crypto";

/** Short-lived signed value for image links, standing in for Rails signed ids. */
export function sign(value: string, purpose: string, secret: string, expiresInSeconds: number, now = new Date()): string {
  const exp = Math.floor(now.getTime() / 1000) + expiresInSeconds;
  const body = Buffer.from(JSON.stringify({ v: value, p: purpose, e: exp })).toString("base64url");
  return `${body}--${mac(body, secret)}`;
}

export function unsign(signed: string, purpose: string, secret: string, now = new Date()): string | null {
  const [body, given] = String(signed).split("--");
  if (!body || !given) return null;
  const expected = mac(body, secret);
  if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  try {
    const { v, p, e } = JSON.parse(Buffer.from(body, "base64url").toString());
    if (p !== purpose || typeof e !== "number" || e < now.getTime() / 1000) return null;
    return String(v);
  } catch {
    return null;
  }
}

function mac(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}
