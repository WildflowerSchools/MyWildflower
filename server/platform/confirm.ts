// Two-step changes through the Claude connector (Matt, Dec 15 2026). Anything a connector tool would do that emails
// other people (invitations, a new school's welcome, a checklist announcement, a letter sent to facilities support)
// happens in two calls:
//   1. preview: the tool answers exactly who gets what, and a confirmation_key;
//   2. send: the same tool again with that key. The server works out the preview again and refuses unless the key
//      was made for this person, for this action on this record, is unused and not expired, and the record's version
//      and the preview's hash are the same as when it was made. Then the key is used up and the change goes ahead.
// Keys live in sql/039_connector_confirmations.sql (only a hash of each). The web app's own buttons don't use keys.

import { createHash, randomBytes } from "node:crypto";
import { asSystem } from "./db";

export const CONFIRM_MINUTES = 10;

export class ConfirmationError extends Error {}

/** What one preview is about: the action, the record it acts on, that record's version now, and what is shown. */
export interface PreviewOf { action: string; record: string; version: string; preview: unknown }

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** JSON with keys in order, so the same preview always hashes the same. */
export function stableJson(v: unknown): string {
  if (v === undefined) return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(",")}}`;
}

/** A short fingerprint of anything (a record's columns, the inputs of a new record). */
export const fingerprint = (v: unknown) => sha(stableJson(v)).slice(0, 32);

/** Step 1: a key for this preview, for this person. */
export async function issueConfirmation(userId: string, p: PreviewOf, minutes = CONFIRM_MINUTES): Promise<{ confirmation_key: string; expires_at: string; good_for_minutes: number }> {
  const key = `ck_${randomBytes(24).toString("base64url")}`;
  const [r] = await asSystem(async (q) => {
    await q("DELETE FROM connector_confirmations WHERE expires_at < now() - interval '1 day'");
    return q<{ expires_at: Date }>(
      `INSERT INTO connector_confirmations (key_hash, user_id, action, record, version, preview_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7::int)) RETURNING expires_at`,
      [sha(key), userId, p.action, p.record.slice(0, 300), p.version.slice(0, 200), sha(stableJson(p.preview)), minutes]);
  });
  return { confirmation_key: key, expires_at: new Date(r.expires_at).toISOString(), good_for_minutes: minutes };
}

/**
 * Step 2: check the key against the preview as it stands now, and use it up. Throws ConfirmationError (and nothing is
 * used up) when the key is missing, unknown, used, expired, someone else's, for another action or record, or when the
 * record or what the preview shows has changed since.
 */
export async function redeemConfirmation(userId: string, key: unknown, now: PreviewOf): Promise<void> {
  if (typeof key !== "string" || !key.trim()) throw new ConfirmationError("This needs the confirmation_key from the preview. Call the tool without confirmation_key to preview, show the person exactly what will be sent, and call again with the key once they say yes.");
  await asSystem(async (q) => {
    const [r] = await q("SELECT * FROM connector_confirmations WHERE key_hash = $1 FOR UPDATE", [sha(key.trim())]);
    if (!r) throw new ConfirmationError("That confirmation key isn't one MyWildflower gave. Preview again.");
    if (r.user_id !== userId) throw new ConfirmationError("That confirmation key was made for someone else. Preview again as yourself.");
    if (r.used_at) throw new ConfirmationError("That confirmation key has already been used. Preview again if something more should be sent.");
    if (new Date(r.expires_at).getTime() <= Date.now()) throw new ConfirmationError(`That confirmation key has expired (keys last ${CONFIRM_MINUTES} minutes). Preview again and confirm with the person.`);
    if (r.action !== now.action || r.record !== now.record.slice(0, 300)) throw new ConfirmationError("That confirmation key is for something else. Preview this one first.");
    if (r.version !== now.version.slice(0, 200) || r.preview_hash !== sha(stableJson(now.preview))) {
      throw new ConfirmationError("Something changed since the preview, so it no longer shows what would be sent. Nothing was sent: preview again and confirm with the person.");
    }
    await q("UPDATE connector_confirmations SET used_at = now() WHERE key_hash = $1", [r.key_hash]);
  });
}

/**
 * The two steps as one call: without a key, answer the preview with a new key; with one, check it and run send().
 * preview is worked out fresh each time, from the record as it stands.
 */
export async function previewThenSend<T>(userId: string, key: unknown, now: PreviewOf, send: () => Promise<T>) {
  if (key === undefined || key === null || key === "") {
    return {
      step: "preview" as const,
      nothingSentYet: true,
      ...(now.preview as Record<string, unknown>),
      ...(await issueConfirmation(userId, now)),
      next: "Show the person exactly who gets what, as above. Only after a clear yes, call this tool again with the same arguments and this confirmation_key.",
    };
  }
  await redeemConfirmation(userId, key, now);
  return { step: "sent" as const, ...(await send() as object) };
}
