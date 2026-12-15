// Transparent Classroom for the schools that use it (served by the host app at /api/tc). MyWildflower reads TC; it
// never writes to it. A sync copies current and incoming children and recent applications into the Families records.
import { hostRequest } from "./appFeedback";

const req = (path, options) => hostRequest(`/api/tc${path}`, options);
const json = (method, body) => ({ method, body: JSON.stringify(body) });
const k = encodeURIComponent;

export const tcApi = {
  status: (school) => req(`/schools/${k(school)}`),
  setUses: (school, usesTc) => req(`/schools/${k(school)}/uses`, json("PUT", { usesTc })),
  // { token } or { email, password }, and tcSchoolId when the token opens several TC schools
  connect: (school, access) => req(`/schools/${k(school)}/token`, json("POST", access)),
  sync: (school) => req(`/schools/${k(school)}/sync`, { method: "POST" }),
  disconnect: (school) => req(`/schools/${k(school)}`, { method: "DELETE" }),
  academics: (childId) => req(`/children/${childId}/academics`),
  admin: () => req("/admin"),
  adminLink: (school, tcSchoolId) => req(`/admin/schools/${k(school)}`, json("PUT", { tcSchoolId })),
};

/** Sync again when the last sync is older than this (the Families page does it when opened). */
export const STALE_MS = 6 * 3600_000;
export const syncedWhen = (d) => (d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");
