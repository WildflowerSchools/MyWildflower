// The only location store is Field Guide. Local rows carry foreign IDs and
// private analysis. Never use a cached listing if the school cannot be verified.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sharedStatuses, type SharedSearch } from "@shared/facilities/sharedSearch";
import { propertyId } from "@shared/facilities/property";
import type { FacilitiesState } from "@shared/facilities/model";
import type { Q } from "../db";
import { fingerprint } from "../confirm";
import { fieldGuide, FieldGuideError, fieldGuideConfigured } from "../fieldguide";
import { isStaging } from "../../staging";
import { FacilitiesError } from "./error";

const uuid = z.string().uuid();
const ref = { revision: z.string().min(1).max(120) };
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
export type Remote = z.infer<typeof response>;
export type Target = { school_id: string; acting_email: string; school_name: string | null };

export function stale(message = "This search changed. Refresh Our search and review the change again."): never {
  throw new FacilitiesError(message, 409);
}
export async function targetFor(q: Q, key: string): Promise<Target> {
  if (!key || key.length > 100) throw new FacilitiesError("Choose a school connected to Field Guide.", 403);
  const rows = await q<Target>("SELECT * FROM wf_facilities_target($1)", [key]);
  if (rows.length !== 1) throw new FacilitiesError("A current Teacher Leader and a verified school connection are needed for the shared search.", 403);
  return rows[0];
}

function checkConnection() {
  if (!fieldGuideConfigured()) throw new FacilitiesError("Connect Field Guide to see the school’s spaces.", 503);
  if (isStaging()) {
    let host = "";
    try { host = new URL(process.env.FIELD_GUIDE_API_URL!).hostname; } catch { /* refuse */ }
    if (!host.endsWith(".replit.dev") && !["localhost", "127.0.0.1", "[::1]"].includes(host)) {
      throw new FacilitiesError("Connect staging to the Field Guide development workspace before using the shared search.", 503);
    }
  }
}
export async function exchange(target: Target, write?: { body: object; key: string }): Promise<Remote> {
  checkConnection();
  try {
    const result = await fieldGuide<unknown>(write ? "POST" : "GET", "/schools/" + target.school_id + "/facilities", {
      actingFor: target.acting_email, body: write?.body, idempotencyKey: write?.key,
    });
    const r = response.safeParse(result);
    if (!r.success || (!r.data.window && r.data.candidates.length) || new Set(r.data.candidates.map(c => c.id)).size !== r.data.candidates.length) throw new FacilitiesError("Field Guide returned an incomplete search. Refresh before continuing.", 503);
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
      ? "We couldn’t verify the save. Refresh Our search before trying again."
      : "Field Guide is unavailable. Try again to see the school’s spaces.", 503);
  }
}

export const schoolRef = (t: Target) => fingerprint({ school: t.school_id, actor: t.acting_email });

export async function enterWindow(target: Target, expected?: string | null, expectedSchoolRef?: string) {
  if (expectedSchoolRef !== undefined && expectedSchoolRef !== schoolRef(target)) stale();
  const current = await exchange(target);
  if (expected !== undefined && expected !== (current.window?.id ?? null)) stale();
  // Field Guide serializes an open against other teachers and staff. A later
  // search must have a fresh key even if this school opened one in the past.
  if (current.window) return current;
  const opened = await exchange(target, { body: { action: "open" }, key: "mw-facilities-" + randomUUID() });
  if (!opened.window) stale();
  return opened;
}

// An analysis slot is never reassigned. A withdrawn candidate may be restored,
// and a late edit must never land on a different space. A missing candidate
// has no address in the response and cannot receive new analysis.
export function allocateSlots(state: FacilitiesState, existing: Record<string, string>, remote: Remote) {
  const links = { ...existing };
  const assigned = new Set(Object.values(links));
  const free = state.spaces.map((_,i) => propertyId(state, i)).filter(id => !links[id]);
  for (const c of remote.candidates) {
    if (assigned.has(c.id)) continue;
    const id = free.shift();
    if (!id) break;
    links[id] = c.id;
  }
  return links;
}

export function snapshot(target: Target, remote: Remote, links: Record<string, string> = {}, canEdit = false): SharedSearch {
  const current = new Set(remote.candidates.map(c => c.id));
  return {
    window: remote.window, candidates: remote.candidates, schoolRef: schoolRef(target),
    linkedWindowId: canEdit ? remote.window?.id ?? null : null,
    links: Object.fromEntries(Object.entries(links).filter(([,id]) => current.has(id))), canEdit,
  };
}
