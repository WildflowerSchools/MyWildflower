// A person's own qualifications, kept in Field Guide: Montessori credentials (read only here) and the others they report
// themselves (degrees, certificates, training hours, first aid). Field Guide accepts a change only from the person
// themself: X-Acting-For must be their primary email there, else 403 not_own_record. MyWildflower always looks the
// person up by the email they sign in with and acts for that same email, so these functions only ever reach one's own
// record. The REST routes (directory/index.ts) and Claude's tools (mywildflower/host.ts) both call these.
//   GET   /api/directory/own-qualifications
//   POST  /api/directory/own-qualifications              { requestKey, kind, title, ... }
//   PATCH /api/directory/own-qualifications/:qid         { expectedUpdatedAt, ...fields }
//   POST  /api/directory/own-qualifications/:qid/archive

import { fieldGuide, fieldGuideConfigured, FieldGuideError } from "../fieldguide";
import { myFieldGuideId, OwnProfileError } from "./own";

/** The fields Field Guide takes for a qualification (docs/mywildflower-board-api.md in Field Guide). */
export const QUALIFICATION_FIELDS = [
  "kind", "title", "code", "stateCode", "fieldOfStudy", "issuer", "credits", "creditUnit", "hours", "status", "issuedOn", "expiresOn", "note",
] as const;

const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-zA-Z_-]{1,80}$/.test(v);

function plain(e: unknown): never {
  if (e instanceof FieldGuideError) {
    if (e.status === 403) throw new OwnProfileError(403, "Field Guide only lets a person change their own qualifications, from the primary email it has for them. Ask support@ if that isn't the address you sign in with.");
    if (e.status === 409 && e.code === "changed_meanwhile") throw new OwnProfileError(409, "Someone saved this qualification in the meantime. Read it again, then make the change.");
    if (e.status === 404) throw new OwnProfileError(404, "Field Guide has no such qualification for you.");
    if (e.status === 400) throw new OwnProfileError(400, e.message || "Field Guide couldn't take that.");
  }
  throw e;
}

async function me(email: string): Promise<string> {
  if (!fieldGuideConfigured()) throw new OwnProfileError(503, "Field Guide isn't connected here.");
  const id = await myFieldGuideId(email);
  if (!id) throw new OwnProfileError(404, "Field Guide doesn't have a record for you yet. Ask support@ to add you.");
  return id;
}

function fields(body: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of QUALIFICATION_FIELDS) if (body?.[k] !== undefined) out[k] = body[k];
  return out;
}

export async function listMyQualifications(email: string) {
  const id = await me(email);
  try { return await fieldGuide("GET", `/people/${id}/qualifications`, { actingFor: email }); } catch (e) { return plain(e); }
}

/** requestKey: the same key twice gives back the same row (created: false), so a retry never adds a second. */
export async function addMyQualification(email: string, body: any) {
  const requestKey = typeof body?.requestKey === "string" ? body.requestKey.trim() : "";
  if (!requestKey || requestKey.length > 200) throw new OwnProfileError(400, "A requestKey is needed, so a retry doesn't add the qualification twice.");
  const f = fields(body);
  if (!f.kind || !f.title) throw new OwnProfileError(400, "Give the kind and title of the qualification.");
  const id = await me(email);
  try { return await fieldGuide("POST", `/people/${id}/qualifications`, { body: { requestKey, ...f }, actingFor: email, idempotencyKey: `mw-qualification:${requestKey}` }); }
  catch (e) { return plain(e); }
}

/** expectedUpdatedAt: the updatedAt last read; Field Guide refuses the change if someone saved in between. */
export async function updateMyQualification(email: string, qid: string, body: any) {
  if (!isId(qid)) throw new OwnProfileError(404, "Field Guide has no such qualification for you.");
  if (typeof body?.expectedUpdatedAt !== "string" || !body.expectedUpdatedAt) throw new OwnProfileError(400, "Give expectedUpdatedAt: the updatedAt of the qualification as last read.");
  const f = fields(body);
  if (!Object.keys(f).length) throw new OwnProfileError(400, "Nothing to change.");
  const id = await me(email);
  try { return await fieldGuide("PATCH", `/people/${id}/qualifications/${qid}`, { body: { ...f, expectedUpdatedAt: body.expectedUpdatedAt }, actingFor: email }); }
  catch (e) { return plain(e); }
}

/** Put one away: Field Guide keeps it, nothing is deleted. Doing it twice is harmless. */
export async function archiveMyQualification(email: string, qid: string) {
  if (!isId(qid)) throw new OwnProfileError(404, "Field Guide has no such qualification for you.");
  const id = await me(email);
  try { return await fieldGuide("POST", `/people/${id}/qualifications/${qid}/archive`, { actingFor: email }); }
  catch (e) { return plain(e); }
}
