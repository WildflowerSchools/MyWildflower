// Web and connector mutations go through the same review and Field Guide write.
import { z } from "zod";
import { applyChanges, type Change } from "@shared/facilities/changes";
import { propertyId, propertyIndex } from "@shared/facilities/property";
import { sharedStatuses, type SharedListing, type SearchCandidate, type SearchChange,
  type SearchPreview, type SearchResult, type SharedSearch } from "@shared/facilities/sharedSearch";
import { asUser } from "../db";
import { storedAnalysis } from "./storedAnalysis";
import { ConfirmationError, fingerprint, issueConfirmation, redeemConfirmation } from "../confirm";
import { exchange, snapshot, stale, targetFor } from "./fieldGuideSearch";
import { FacilitiesError, loadRow, logEvent, privateState, readAnalysis, type Source } from "./service";

const uuid = z.string().uuid();
const version = { expectedVersion: z.number().int().positive(), windowId: uuid };
const listing = {
  name: z.string().trim().min(1).max(200), street: z.string().trim().max(300).optional(),
  city: z.string().trim().max(120).optional(), state: z.string().trim().max(40).optional(),
  postalCode: z.string().trim().max(20).optional(),
};
const ref = { candidateId: uuid, revision: z.string().min(1).max(120) };
export const searchChangeSchema = z.discriminatedUnion("action", [
  z.object({ ...version, action: z.literal("add"), ...listing,
    sqft: z.number().min(1).max(1000000).optional(), monthlyRent: z.number().min(0).max(1000000).optional() }).strict(),
  z.object({ ...version, action: z.literal("edit"), ...ref, ...listing, status: z.enum(sharedStatuses) }).strict(),
  z.object({ ...version, action: z.literal("select"), ...ref }).strict(),
]);

export async function getSchoolSearch(userId: string, schoolKey: string): Promise<SharedSearch> {
  const target = await asUser(userId, q => targetFor(q, schoolKey));
  return snapshot(target, await exchange(target));
}
export async function getSharedSearch(userId: string, projectId: string): Promise<SharedSearch> {
  return asUser(userId, async q => (await readAnalysis(q, projectId)).search);
}

function fields(input: SharedListing) {
  const { name, street, city, state, postalCode } = input;
  return { name, street, city, state, postalCode };
}
const address = (input: SharedListing | SearchCandidate) =>
  [input.name, input.street, input.city, input.state, input.postalCode].filter(Boolean).join(", ");
const selected = (c: SearchCandidate) => c.status === "Selected" || !!c.selectedLocationId;
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function checkVersion(row: Awaited<ReturnType<typeof loadRow>>, input: SearchChange) {
  if (row.role !== "owner" && row.role !== "editor") throw new FacilitiesError("A current Teacher Leader must make this change.", 403);
  if (row.version !== input.expectedVersion || row.fg_window_id !== input.windowId) stale();
}

async function prepare(userId: string, projectId: string, input: SearchChange) {
  const { target, row } = await asUser(userId, async q => {
    const row = await readAnalysis(q, projectId);
    return { target: await targetFor(q, row.school_key), row };
  });
  checkVersion(row, input);
  if (target.school_id !== row.fg_search_school_id) stale();
  const { candidates } = row.search;
  const action = input.action;
  const candidate = "candidateId" in input ? candidates.find(c => c.id === input.candidateId) : undefined;
  if ("candidateId" in input && (!candidate || candidate.revision !== input.revision)) stale();
  const state = privateState(row.state);
  let local = candidate && Object.keys(row.fg_site_links).find(k => row.fg_site_links[k] === candidate.id);
  if (input.action === "add") {
    if (input.monthlyRent != null && !input.sqft) throw new FacilitiesError("Enter the size to calculate rent per square foot.");
    if (candidates.some(c => norm(c.name) === norm(input.name) && (!c.street || !input.street || norm(c.street) === norm(input.street)))) {
      stale("This space may already be in Our search. Check the list before adding it again.");
    }
    local = state.spaces.map((_, i) => propertyId(state, i)).find(id => !row.fg_site_links[id]);
    if (!local && input.sqft) throw new FacilitiesError("The comparison is full. Save the listing without estimates.");
  }
  let body: object;
  let review: Omit<SearchPreview, "token">;
  const privacy = "Your support team sees the listing in Field Guide. Costs and notes stay in MyWildflower.";
  switch (input.action) {
    case "add":
      body = { action, windowId: input.windowId, ...fields(input) };
      review = { title: "Add this space to your school’s search?",
        description: address(input) + " · Considering. " + privacy, confirmLabel: "Add space" };
      break;
    case "edit":
      if (selected(candidate!)) stale("Ask your guide to review corrections to a selected location.");
      body = { action, windowId: input.windowId, candidateId: input.candidateId, revision: input.revision, status: input.status, ...fields(input) };
      review = { title: "Update the shared listing?",
        description: "From " + address(candidate!) + " · " + candidate!.status + ". To " + address(input) + " · " + input.status + ". " + privacy, confirmLabel: "Update listing" };
      break;
    case "select":
      if (candidates.some(selected) || candidate!.status === "Dropped") stale("Check the current selection and status before selecting a site.");
      if (!candidate!.street && !(candidate!.city && candidate!.state)) throw new FacilitiesError("Add the street or city and state before selecting a site.");
      body = { action, windowId: input.windowId, candidateId: input.candidateId, revision: input.revision, confirm: true };
      review = { title: "Confirm your school’s planned location?", description: address(candidate!) +
        " will become the planned site in Field Guide. This doesn’t sign a lease or change your budget.", confirmLabel: "Confirm planned location" };
      break;
  }
  const changes: Change[] = [];
  if (input.action === "add" && input.sqft && local) {
    const index = propertyIndex(state, local);
    changes.push({ path: "spaces." + index + ".sqft", value: input.sqft });
    if (input.monthlyRent != null) changes.push({ path: "spaces." + index + ".askingRent", value: input.monthlyRent * 12 / input.sqft });
  }
  const next = changes.length ? applyChanges(state, changes) : null;
  const privateInputs = input.action === "add" && input.sqft
    ? "Private estimates · " + input.sqft.toLocaleString("en-US") + " sq ft" +
      (input.monthlyRent == null ? "" : " · $" + input.monthlyRent.toLocaleString("en-US") + " per month") : "";
  review.description = [target.school_name, review.description, privateInputs].filter(Boolean).join("\n");
  const proof = { action: "facilities." + action, record: projectId, version: String(input.expectedVersion),
    preview: { input, review, target, local, candidate } };
  return { proof, body, review, local, next, target };
}

// The confirmation store keeps only a fingerprint. Carry the reviewed input
// back in the token so the web and connector cannot disagree about omitted
// fields. Treat it as untrusted until redeemConfirmation checks the full proof.
export async function previewSearch(userId: string, projectId: string, change: unknown): Promise<SearchPreview> {
  const parsed = searchChangeSchema.safeParse(change);
  if (!parsed.success) throw new FacilitiesError("Check the property, the listing details and the search status.");
  const { proof, review } = await prepare(userId, projectId, parsed.data);
  const { confirmation_key } = await issueConfirmation(userId, proof);
  return { ...review, token: confirmation_key + "." + Buffer.from(JSON.stringify(parsed.data)).toString("base64url") };
}

function unpack(value: unknown) {
  const data = z.object({ token: z.string().max(16000), confirmed: z.literal(true) }).strict().safeParse(value);
  if (!data.success) throw new FacilitiesError("Review and confirm this change first.");
  try {
    const [key, encoded, extra] = data.data.token.split(".");
    if (extra != null || !/^ck_[\w-]{32}$/.test(key) || !/^[\w-]+$/.test(encoded)) throw new Error();
    const input = searchChangeSchema.parse(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")));
    return { input, key };
  } catch { stale("Review this change again before confirming."); }
}

export async function confirmSearch(userId: string, projectId: string, value: unknown, source: Source): Promise<SearchResult> {
  const { input, key } = unpack(value);
  const { proof, body, local, next, target: reviewed } = await prepare(userId, projectId, input);
  try { await redeemConfirmation(userId, key, proof); }
  catch (e) {
    if (e instanceof ConfirmationError) stale("This review has expired, was already used or has changed. Review it again.");
    throw e;
  }

  // Lock only for the actual write. Recheck the signed-in actor, project and
  // exact school. Field Guide locks its own window and checks the candidate
  // revision. Stable request keys keep a retried remote command idempotent.
  return asUser(userId, async q => {
    const row = await loadRow(q, projectId, true);
    checkVersion(row, input);
    const target = await targetFor(q, row.school_key);
    if (target.school_id !== reviewed.school_id || target.acting_email !== reviewed.acting_email
      || target.school_id !== row.fg_search_school_id) stale();
    const result = await exchange(target, {
      body, key: "mw-facilities-" + fingerprint({ projectId, userId, body, version: row.version, local }),
    });
    const candidateId = result.candidateId;
    const saved = result.candidates.find(c => c.id === candidateId);
    if (result.window?.id !== input.windowId || !candidateId || !saved
      || ("candidateId" in input && input.candidateId !== saved.id)
      || (input.action === "select" && (!saved.selectedLocationId || saved.status !== "Selected"))) {
      stale("The listing couldn’t be verified. Refresh the school’s search before trying again.");
    }
    // Only the ID and any private estimates are durable here. A lost reply is
    // recovered from the new Field Guide snapshot, never from a local listing.
    const links = { ...row.fg_site_links };
    if (local && input.action === "add") links[local] = candidateId;
    await q("SELECT set_config('app.reviewed_facilities_project', $1, true)", [projectId]);
    const [updated] = await q(`UPDATE facilities_projects SET fg_site_links = $2, state = coalesce($3::jsonb, state)
      WHERE id = $1 AND version = $4 RETURNING version`,
      [projectId, JSON.stringify(links), next ? JSON.stringify(storedAnalysis(next)) : null, input.expectedVersion]);
    if (!updated) stale();
    await logEvent(q, userId, projectId, source, "shared search " + input.action, { propertyId: local, candidateId });
    const messages = { add: "Space added to your school’s search.", edit: "Listing updated.", select: "Planned location confirmed in Field Guide." };
    return { propertyId: local, candidateId, message: messages[input.action] };
  });
}
