// A person's own profile, kept in Field Guide (decided Dec 14 2026): people see and change their own demographic answers
// in MyWildflower, and their home address sits on their own profile, shown to no one else. Field Guide checks that the
// signed-in person is the record's owner (their primary email there), so MyWildflower never shows these to anyone else.
//   GET   /api/directory/own-profile   { connected, found, homeAddress?, demographics?: [{ key, label, multiple, options, value }] }
//   PATCH /api/directory/own-profile   { answers?: { [key]: { values: string[] } | { declined: true } }, homeAddress?: string | null }

import { fieldGuide, fieldGuideConfigured, FieldGuideError } from "../fieldguide";

export class OwnProfileError extends Error { constructor(public status: number, message: string) { super(message); } }

/** The person's Field Guide id, found by the email they sign in with; null when Field Guide has no one with it. */
export async function myFieldGuideId(email: string): Promise<string | null> {
  try { return (await fieldGuide<{ id: string }>("POST", "/people/lookup", { body: { email } })).id; }
  catch (e) {
    if (e instanceof FieldGuideError && e.status === 404) return null;
    if (e instanceof FieldGuideError && e.status === 409) throw new OwnProfileError(409, "Field Guide has more than one person with your email. Ask support@ to sort it out.");
    throw e;
  }
}

const plain = (e: unknown): never => {
  if (e instanceof FieldGuideError && e.status === 403) throw new OwnProfileError(403, "Field Guide only shows this to the person themself, from the primary email it has for them. Ask support@ if that isn't the address you sign in with.");
  if (e instanceof FieldGuideError && e.status === 400) throw new OwnProfileError(400, e.message || "Field Guide couldn't take that answer.");
  throw e;
};

export async function ownProfile(email: string) {
  if (!fieldGuideConfigured()) return { connected: false, found: false };
  const id = await myFieldGuideId(email);
  if (!id) return { connected: true, found: false };
  try { return { connected: true, found: true, ...(await fieldGuide("GET", `/people/${id}/own-profile`, { actingFor: email })) }; }
  catch (e) { return plain(e); }
}

const answerOk = (v: unknown) => !!v && typeof v === "object" && (
  (v as any).declined === true || (Array.isArray((v as any).values) && (v as any).values.every((x: unknown) => typeof x === "string")));

export async function saveOwnProfile(email: string, body: any) {
  if (!fieldGuideConfigured()) throw new OwnProfileError(503, "Field Guide isn't connected here.");
  const patch: Record<string, unknown> = {};
  if (body?.answers !== undefined) {
    if (typeof body.answers !== "object" || body.answers === null || !Object.values(body.answers).every(answerOk)) throw new OwnProfileError(400, "Answers aren't in the right shape.");
    patch.answers = body.answers;
  }
  if (body?.homeAddress !== undefined) {
    if (body.homeAddress !== null && (typeof body.homeAddress !== "string" || body.homeAddress.length > 1000)) throw new OwnProfileError(400, "The address is too long.");
    patch.homeAddress = body.homeAddress;
  }
  if (!Object.keys(patch).length) return ownProfile(email);
  const id = await myFieldGuideId(email);
  if (!id) throw new OwnProfileError(404, "Field Guide doesn't have a record for you yet. Ask support@ to add you.");
  try { await fieldGuide("PATCH", `/people/${id}/own-profile`, { body: patch, actingFor: email }); }
  catch (e) { plain(e); }
  return ownProfile(email);
}
