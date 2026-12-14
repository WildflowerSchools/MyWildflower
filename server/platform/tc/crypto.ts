// A school's own Transparent Classroom token is kept encrypted (AES-256-GCM). The key comes from TC_TOKEN_KEY, or
// else from SESSION_SECRET. If that secret changes, saved tokens can't be read and the school pastes its token again.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

function key(): Buffer {
  const secret = process.env.TC_TOKEN_KEY?.trim() || process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 16) throw new Error("TC_TOKEN_KEY or SESSION_SECRET must be set to keep Transparent Classroom tokens");
  return Buffer.from(hkdfSync("sha256", secret, "mywildflower", "transparent-classroom-token", 32));
}
export const canKeepTokens = () => { try { key(); return true; } catch { return false; } };

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`;
}

export function open(sealed: string): string | null {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}
