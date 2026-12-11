/**
 * Uploaded images (profile photos, school logos and banners). Stands in for Rails ActiveStorage:
 * the same tables (active_storage_blobs, active_storage_attachments) and the same upload steps
 * the site already performs, with the bytes kept by whatever `storage` the host app passes in.
 */
import express, { Router, type Request, type Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import { requireUserOrCookie } from "../auth/middleware";
import { ts } from "../db";
import type { Row } from "../jsonapi";
import { nowOf, type Db } from "../records";
import { sign, unsign } from "../signed";
import type { MwOptions } from "../types";
import { wrap } from "./util";

const MAX_BYTES = 25 * 1024 * 1024;
const ATTACH = "blob_attach";
const UPLOAD = "blob_upload";
const blobJson = (b: Row) => ({
  id: b.id, key: b.key, filename: b.filename, content_type: b.content_type, metadata: {}, service_name: b.service_name,
  byte_size: b.byte_size, checksum: b.checksum, created_at: b.created_at,
});

/**
 * Attaches an uploaded file to a record (has_one_attached): `signedId` is what the upload
 * step handed the browser. Unknown or expired ids are ignored, as an empty value is.
 */
export async function attach(db: Db, opts: MwOptions, type: "Person" | "School", id: number, name: string, signedId: unknown) {
  if (typeof signedId !== "string" || !signedId) return;
  const blobId = unsign(signedId, ATTACH, opts.jwtSecret, opts.now?.());
  if (!blobId) return;
  const blob = (await db.query("SELECT id FROM active_storage_blobs WHERE id = $1", [Number(blobId)])).rows[0];
  if (!blob) return;
  await db.query("DELETE FROM active_storage_attachments WHERE record_type = $1 AND record_id = $2 AND name = $3", [type, id, name]);
  await db.query(
    "INSERT INTO active_storage_attachments (name, record_type, record_id, blob_id, created_at) VALUES ($1, $2, $3, $4, $5)",
    [name, type, id, blob.id, ts(nowOf(opts))],
  );
}

export function fileRoutes(opts: MwOptions): { uploads: Router; downloads: Router } {
  const uploads = Router();
  const downloads = Router();
  const unavailable = (res: Response) => res.status(501).json({ error: "File storage is not set up" });

  // Step 1 of an upload: the browser describes the file and learns where to send it.
  uploads.post(
    "/rails/active_storage/direct_uploads",
    express.json(),
    // The site starts an upload without its usual header, so its sign-in cookie counts here.
    requireUserOrCookie(opts),
    wrap(async (req, res) => {
      if (!opts.storage) return unavailable(res);
      const b = (req.body?.blob ?? {}) as Row;
      const size = Number(b.byte_size);
      if (!b.filename || !Number.isFinite(size) || size <= 0) return res.status(422).json({ error: "filename and byte_size are required" });
      if (size > MAX_BYTES) return res.status(413).json({ error: "File is too large" });
      const { rows } = await opts.pool.query(
        `INSERT INTO active_storage_blobs (key, filename, content_type, metadata, service_name, byte_size, checksum, created_at)
         VALUES ($1, $2, $3, '{}', $4, $5, $6, $7) RETURNING *`,
        [randomBytes(21).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "0"), String(b.filename), b.content_type ?? null,
          opts.storage.name ?? "replit", size, b.checksum ?? null, ts(nowOf(opts))],
      );
      const blob = rows[0];
      res.json({
        ...blobJson(blob),
        signed_id: sign(String(blob.id), ATTACH, opts.jwtSecret, 86400, opts.now?.()),
        direct_upload: {
          url: `${opts.apiUrl}/rails/active_storage/disk/${encodeURIComponent(sign(String(blob.id), UPLOAD, opts.jwtSecret, 600, opts.now?.()))}`,
          headers: { "Content-Type": blob.content_type ?? "application/octet-stream" },
        },
      });
    }),
  );

  // Step 2: the bytes. The signed address from step 1 is the permission; size and checksum must match.
  uploads.put(
    "/rails/active_storage/disk/:token",
    express.raw({ type: () => true, limit: MAX_BYTES }),
    wrap(async (req, res) => {
      if (!opts.storage) return unavailable(res);
      const blobId = unsign(String(req.params.token), UPLOAD, opts.jwtSecret, opts.now?.());
      const blob = blobId ? (await opts.pool.query("SELECT * FROM active_storage_blobs WHERE id = $1", [Number(blobId)])).rows[0] : null;
      if (!blob) return res.status(404).end();
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const checksum = createHash("md5").update(body).digest("base64");
      if (body.length !== blob.byte_size || (blob.checksum && blob.checksum !== checksum)) return res.status(422).end();
      await opts.storage.write(blob.key, body, blob.content_type ?? "application/octet-stream");
      res.status(204).end();
    }),
  );

  const send = async (req: Request, res: Response, blob: Row | undefined) => {
    if (!opts.storage) return unavailable(res);
    if (!blob) return res.status(404).json({ error: "Profile image not found" });
    const width = Math.min(Math.max(parseInt(String(req.query.width ?? ""), 10) || 0, 0), 2000);
    let body: Buffer | null = null;
    // A resized copy is made once and kept next to the original.
    if (width && opts.resizeImage && (blob.content_type ?? "").startsWith("image/")) {
      const variantKey = `variants/${blob.key}/w${width}`;
      body = await opts.storage.read(variantKey);
      if (!body) {
        const original = await opts.storage.read(blob.key);
        if (original) {
          body = await opts.resizeImage(original, width).catch(() => original);
          if (body !== original) await opts.storage.write(variantKey, body, blob.content_type).catch(() => {});
        }
      }
    }
    body ??= await opts.storage.read(blob.key);
    if (!body) return res.status(404).json({ error: "File not found" });
    res.set("Content-Type", blob.content_type ?? "application/octet-stream");
    res.set("Cache-Control", "private, max-age=3600");
    res.set("X-Content-Type-Options", "nosniff");
    res.send(body);
  };

  // A person's profile photo. The signed id in the link (handed out with the person's data) is the permission.
  downloads.get(
    "/v1/people/:person_id/profile_image",
    wrap(async (req, res) => {
      const personId = unsign(String(req.query.signed_id ?? ""), "person_profile_image", opts.jwtSecret, opts.now?.());
      if (!personId) return res.status(401).json({ error: "Unauthorized" });
      const { rows } = await opts.pool.query(
        `SELECT b.* FROM active_storage_attachments a JOIN active_storage_blobs b ON b.id = a.blob_id
           JOIN people p ON p.id = a.record_id AND p.deleted_at IS NULL
          WHERE a.record_type = 'Person' AND a.name = 'profile_image' AND p.id = $1 AND p.external_identifier = $2
          ORDER BY a.id DESC LIMIT 1`,
        [Number(personId), String(req.params.person_id)],
      );
      await send(req, res, rows[0]);
    }),
  );

  // School logos and banners.
  downloads.get(
    "/blobs/:signed_id/:filename",
    wrap(async (req, res) => {
      const blobId = unsign(String(req.params.signed_id), "blob", opts.jwtSecret, opts.now?.());
      if (!blobId) return res.status(404).json({ error: "File not found" });
      await send(req, res, (await opts.pool.query("SELECT * FROM active_storage_blobs WHERE id = $1", [Number(blobId)])).rows[0]);
    }),
  );

  return { uploads, downloads };
}
