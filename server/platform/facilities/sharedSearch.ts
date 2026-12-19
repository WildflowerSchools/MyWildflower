// One search in Field Guide, private comparisons in MyWildflower. The same
// service handles web and connector requests. No background writes on reads.
import { z } from "zod";
import { applyChanges, normalizeState, type Change } from "@shared/facilities/changes";
import { propertyId, propertyIndex } from "@shared/facilities/property";
import { sharedStatuses, type SharedListing, type SearchCandidate, type SearchChange,
  type SearchPreview, type SearchResult, type SharedSearch } from "@shared/facilities/sharedSearch";
import { asUser, type Q } from "../db";
import { ConfirmationError, fingerprint, issueConfirmation, redeemConfirmation } from "../confirm";
import { fieldGuide, FieldGuideError, fieldGuideConfigured } from "../fieldguide";
import { isStaging } from "../../staging";
import { FacilitiesError, loadRow, logEvent, type Source } from "./service";

const uuid = z.string().uuid();
const version = { expectedVersion: z.number().int().positive(), windowId: uuid.nullable() };
const listing = {
  name: z.string().trim().min(1).max(200), street: z.string().trim().max(300).optional(),
  city: z.string().trim().max(120).optional(), state: z.string().trim().max(40).optional(),
  postalCode: z.string().trim().max(20).optional(),
};
const site = { propertyId: z.string().regex(/^space-\d+-\d+$/).optional() };
const ref = { candidateId: uuid, revision: z.string().min(1).max(120) };
export const searchChangeSchema = z.discriminatedUnion("action", [
  z.object({ ...version, action: z.literal("open") }).strict(),
  z.object({ ...version, action: z.literal("add"), ...site, ...listing,
    sqft: z.number().min(1).max(1000000).optional(), monthlyRent: z.number().min(0).max(1000000).optional() }).strict(),
  z.object({ ...version, action: z.literal("link"), ...site, ...ref }).strict(),
  z.object({ ...version, action: z.literal("edit"), ...ref, ...listing, status: z.enum(sharedStatuses) }).strict(),
  z.object({ ...version, action: z.literal("select"), ...ref }).strict(),
]);

// Strip unknown fields in both directions, including any future staff notes.
const response = z.object({
  window: z.object({ id: uuid, sequence: z.number().int(), openedOn: z.string().nullable(),
    geographies: z.array(z.string()), pursuingLease: z.boolean(), pursuingPurchase: z.boolean() }).nullable(),
  candidates: z.array(z.object({
    id: uuid, name: z.string().min(1), street: z.string().nullable(), city: z.string().nullable(),
    state: z.string().nullable(), postalCode: z.string().nullable(),
    status: z.enum([...sharedStatuses, "Selected"]), revision: ref.revision, selectedLocationId: uuid.nullable(),
  })),
  candidateId: uuid.optional(),
});
type Remote = z.infer<typeof response>;
type Target = { school_id: string; acting_email: string; school_name: string | null };
type Context = { target: Target; links: Record<string, string>; linkedWindowId: string | null; canEdit: boolean };

function stale(message = "This search changed. Refresh Our search and review the change again."): never {
  throw new FacilitiesError(message, 409);
}
async function targetFor(q: Q, key: string): Promise<Target> {
  if (!key || key.length > 100) throw new FacilitiesError("Choose a school connected to Field Guide.", 403);
  const rows = await q<Target>("SELECT * FROM wf_facilities_target($1)", [key]);
  if (rows.length !== 1) throw new FacilitiesError("A current Teacher Leader and a verified school connection are needed for the shared search.", 403);
  return rows[0];
}
async function context(q: Q, projectId: string, lock = false) {
  const row = await loadRow(q, projectId, lock);
  if (row.sample || !row.school_key || row.archived_at) {
    throw new FacilitiesError("Only an active project linked to a school can use its shared search.", 403);
  }
  const target = await targetFor(q, row.school_key);
  if (row.fg_search_school_id && row.fg_search_school_id !== target.school_id) {
    stale("The school connection changed. Ask your guide to check it before reconnecting the search.");
  }
  const ctx: Context = { target, links: row.fg_site_links, linkedWindowId: row.fg_window_id,
    canEdit: row.role === "owner" || row.role === "editor" };
  return { ctx, row };
}

function checkConnection() {
  if (!fieldGuideConfigured()) throw new FacilitiesError("Field Guide isn’t connected. Your local comparisons are still available.", 503);
  if (isStaging()) {
    let host = "";
    try { host = new URL(process.env.FIELD_GUIDE_API_URL!).hostname; } catch { /* refuse */ }
    if (!host.endsWith(".replit.dev") && !["localhost", "127.0.0.1", "[::1]"].includes(host)) {
      throw new FacilitiesError("Connect staging to the Field Guide development workspace before using the shared search.", 503);
    }
  }
}
async function exchange(target: Target, write?: { body: object; key: string }): Promise<Remote> {
  checkConnection();
  try {
    const result = await fieldGuide<unknown>(write ? "POST" : "GET", "/schools/" + target.school_id + "/facilities", {
      actingFor: target.acting_email, body: write?.body, idempotencyKey: write?.key,
    });
    const r = response.safeParse(result);
    if (!r.success || (!r.data.window && r.data.candidates.length)) throw new FacilitiesError("Field Guide returned an incomplete search. Refresh before continuing.", 503);
    return r.data;
  } catch (e) {
    if (!(e instanceof FieldGuideError)) throw e;
    if (e.status === 403) throw new FacilitiesError("Field Guide couldn’t verify you as a current Teacher Leader at this school.", 403);
    if (e.code === "candidate_conflict" && e.message.includes("map pin")) {
      stale("Ask your guide to update this address and its map pin together in Field Guide.");
    }
    if (e.status === 409) stale("This search or listing has changed. Refresh Our search and check for an existing listing.");
    if (e.status === 400 || e.status === 422) throw new FacilitiesError("Check the listing details and review the change again.");
    throw new FacilitiesError(write
      ? "We couldn’t verify the save. Refresh Our search before retrying. If the listing is there, connect it to your comparison."
      : "The shared search is unavailable. You can still work on your local comparisons.", 503);
  }
}
async function read(ctx: Context): Promise<SharedSearch> {
  const { window, candidates } = await exchange(ctx.target);
  return { window, candidates, linkedWindowId: ctx.linkedWindowId, links: ctx.links,
    canEdit: ctx.canEdit && (!ctx.linkedWindowId || ctx.linkedWindowId === window?.id) };
}
export async function getSchoolSearch(userId: string, schoolKey: string): Promise<SharedSearch> {
  const target = await asUser(userId, q => targetFor(q, schoolKey));
  return read({ target, links: {}, linkedWindowId: null, canEdit: false });
}
export async function getSharedSearch(userId: string, projectId: string): Promise<SharedSearch> {
  const { ctx } = await asUser(userId, q => context(q, projectId));
  return read(ctx);
}

function fields(input: SharedListing) {
  const { name, street, city, state, postalCode } = input;
  return { name, street, city, state, postalCode };
}
const address = (input: SharedListing | SearchCandidate) =>
  [input.name, input.street, input.city, input.state, input.postalCode].filter(Boolean).join(", ");
const selected = (c: SearchCandidate) => c.status === "Selected" || !!c.selectedLocationId;
const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function checkVersion(ctx: Context, version: number, input: SearchChange) {
  if (!ctx.canEdit) throw new FacilitiesError("You need permission to edit this project.", 403);
  if (version !== input.expectedVersion) stale("This project has changed. Reload it before continuing.");
  if (ctx.linkedWindowId && ctx.linkedWindowId !== input.windowId) {
    stale("This comparison belongs to an earlier search. Keep it for reference and start a new project for the current search.");
  }
}

// Resolve by immutable IDs. Matching text is a reason to ask, never permission
// to connect a private analysis to somebody else's candidate.
async function prepare(userId: string, projectId: string, input: SearchChange) {
  const { ctx, row } = await asUser(userId, q => context(q, projectId));
  checkVersion(ctx, row.version, input);
  const remote = await exchange(ctx.target);
  const { window, candidates } = remote;
  if ((window?.id ?? null) !== input.windowId) stale();
  const action = input.action;
  const candidate = "candidateId" in input ? candidates.find(c => c.id === input.candidateId) : undefined;
  if ("candidateId" in input && (!candidate || candidate.revision !== input.revision)) stale();
  const state = normalizeState(row.state);
  const connected = candidate && Object.keys(ctx.links).find(k => ctx.links[k] === candidate.id);
  let local = "propertyId" in input ? input.propertyId : undefined;
  if (local && ctx.links[local] && ctx.links[local] !== candidate?.id) stale("That comparison already belongs to a different listing.");
  if (local && connected && local !== connected) stale("That listing already has a comparison.");
  local ??= connected;
  let index = local ? propertyIndex(state, local) : -1;
  if (local && (index < 0 || !state.spaces[index].address.trim())) stale("Choose an existing space in this project.");
  const prior = index >= 0 ? state.spaces[index].address : "";
  if (!local && (action === "add" || action === "link")) {
    index = state.spaces.findIndex(sp => !sp.address.trim());
    if (index < 0) throw new FacilitiesError("There’s no empty comparison row in this project. The shared listings remain available.");
    local = propertyId(state, index);
  }
  if (input.action === "add") {
    if (input.monthlyRent != null && !input.sqft) throw new FacilitiesError("Enter the size to calculate rent per square foot.");
    if (prior && (input.sqft != null || input.monthlyRent != null)) throw new FacilitiesError("Edit the size or rent in the existing comparison.");
    if (candidates.some(c => norm(c.name) === norm(input.name))) stale("A listing with that name already exists. Connect it to your comparison instead.");
  }
  const name = "name" in input ? input.name : candidate?.name;
  if (index >= 0 && name && state.spaces.some((sp, i) => i !== index && norm(sp.address) === norm(name))) {
    stale("This space is already in the project. Choose the existing comparison to connect it.");
  }
  let body: object | undefined;
  let review: Omit<SearchPreview, "token">;
  const privacy = "Only the listing and status go to Field Guide. Costs and notes stay in this project.";
  switch (input.action) {
    case "open":
      if (window) stale("A search is already open. Refresh to see its listings.");
      body = { action };
      review = { title: "Start a shared search?", description: "Open a lease search starting today for your school in Field Guide. Existing comparisons stay private.", confirmLabel: "Start shared search" };
      break;
    case "add":
      body = { action, windowId: input.windowId, ...fields(input) };
      review = { title: "Add to the school’s search?",
        description: (window ? "" : "Open a lease search starting today. ") + address(input) + " · Considering. " +
          (prior && prior !== input.name ? "This replaces the comparison name “" + prior + "”. " : "") + privacy, confirmLabel: "Add and share listing" };
      break;
    case "link":
      review = { title: prior ? "Connect this comparison?" : "Add to your comparisons?",
        description: address(candidate!) + (prior ? " will be linked to “" + prior + "” and update its name." : " will appear in this project.") +
          " People with project access will see the name. No costs or notes are shared with Field Guide.", confirmLabel: prior ? "Connect listing" : "Add to comparisons" };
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
  if (index >= 0 && name && input.action !== "select") changes.push({ path: "spaces." + index + ".address", value: name });
  if (input.action === "add" && input.sqft) {
    changes.push({ path: "spaces." + index + ".sqft", value: input.sqft });
    if (input.monthlyRent != null) changes.push({ path: "spaces." + index + ".askingRent", value: input.monthlyRent * 12 / input.sqft });
  }
  const next = changes.length ? applyChanges(state, changes) : null;
  const privateInputs = input.action === "add" && input.sqft
    ? "Project only · " + input.sqft.toLocaleString("en-US") + " sq ft" +
      (input.monthlyRent == null ? "" : " · $" + input.monthlyRent.toLocaleString("en-US") + " per month") : "";
  review.description = [ctx.target.school_name, review.description, privateInputs].filter(Boolean).join("\n");
  const proof = { action: "facilities." + action, record: projectId, version: String(input.expectedVersion),
    preview: { input, review, target: ctx.target, local, candidate } };
  return { proof, body, review, local, remote, next, ctx };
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
  const { proof, body, local, remote, next, ctx: reviewed } = await prepare(userId, projectId, input);
  try { await redeemConfirmation(userId, key, proof); }
  catch (e) {
    if (e instanceof ConfirmationError) stale("This review has expired, was already used or has changed. Review it again.");
    throw e;
  }

  // Lock only for the actual write. Recheck the signed-in actor, project and
  // exact school. Field Guide locks its own window and checks the candidate
  // revision. Stable request keys keep a retried remote command idempotent.
  return asUser(userId, async q => {
    const { ctx, row } = await context(q, projectId, true);
    checkVersion(ctx, row.version, input);
    if (ctx.target.school_id !== reviewed.target.school_id || ctx.target.acting_email !== reviewed.target.acting_email) stale();
    const result = body ? await exchange(ctx.target, {
      body, key: "mw-facilities-" + fingerprint({ projectId, userId, body, version: row.version, local }),
    }) : remote;
    const windowId = result.window?.id;
    if (!windowId || (input.windowId && input.windowId !== windowId)) stale();
    const candidateId = input.action === "link" ? input.candidateId : result.candidateId;
    if (input.action !== "open") {
      const saved = result.candidates.find(c => c.id === candidateId);
      if (!saved || ("candidateId" in input && input.candidateId !== saved.id)
        || (input.action === "select" && (!saved.selectedLocationId || saved.status !== "Selected"))) {
        stale("The listing couldn’t be verified. Refresh the school’s search before trying again.");
      }
    }
    const links = { ...ctx.links };
    if (local && candidateId) links[local] = candidateId;
    await q("SELECT set_config('app.reviewed_facilities_project', $1, true)", [projectId]);
    const [saved] = await q(`UPDATE facilities_projects SET fg_search_school_id = $2, fg_window_id = $3,
      fg_site_links = $4, state = coalesce($5::jsonb, state)
      WHERE id = $1 AND version = $6 RETURNING version`,
      [projectId, ctx.target.school_id, windowId, JSON.stringify(links), next ? JSON.stringify(next) : null, input.expectedVersion]);
    if (!saved) stale();
    await logEvent(q, userId, projectId, source, "shared search " + input.action, { propertyId: local });
    const messages = { open: "The school’s shared search is open.", link: "Comparison connected to the shared listing.",
      add: "Listing added to the shared search.", edit: "Shared listing updated.", select: "Planned location confirmed in Field Guide." };
    return { propertyId: local, candidateId, message: messages[input.action] };
  });
}
