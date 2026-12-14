// Enrollment for schools that don't use Transparent Classroom (served by the host app at /api/enrollment).
// Same steps as the Transparent Classroom workflow: inquiry, visit, applied, accepted or waitlist, forms, enrolled.
import { hostRequest } from "./appFeedback";

const req = (path, options) => hostRequest(`/api/enrollment${path}`, options);
const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const enrollmentApi = {
  board: (school) => req(`/schools/${encodeURIComponent(school)}`),
  saveSettings: (school, s) => req(`/schools/${encodeURIComponent(school)}/settings`, json("PUT", s)),
  snapshot: (school, body) => req(`/schools/${encodeURIComponent(school)}/snapshot`, json("PUT", body)),
  saveWeights: (school, w) => req(`/schools/${encodeURIComponent(school)}/weights`, json("PUT", w)),
  tuition: (school, year) => req(`/schools/${encodeURIComponent(school)}/tuition?year=${encodeURIComponent(year)}`),
  saveTuition: (id, t) => req(`/children/${id}/tuition`, json("PUT", t)),
  saveBilling: (school, b) => req(`/schools/${encodeURIComponent(school)}/billing`, json("PUT", b)),
  saveFormDocs: (school, f) => req(`/schools/${encodeURIComponent(school)}/form-docs`, json("PUT", f)),
  addChild: (school, c) => req(`/schools/${encodeURIComponent(school)}/children`, json("POST", c)),
  child: (id) => req(`/children/${id}`),
  updateChild: (id, c) => req(`/children/${id}`, json("PATCH", c)),
  setForm: (id, form, status) => req(`/children/${id}/forms/${form}`, json("PUT", { status })),
  addNote: (id, note) => req(`/children/${id}/notes`, json("POST", { note })),
};

// The public application page: no sign-in.
export async function publicRequest(path, options = {}) {
  const res = await fetch(`/api/enrollment/public${path}`, {
    ...options,
    headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}) },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message || "Something went wrong. Please try again.");
  return body;
}

export const STAGES = [
  { key: "inquiry", label: "Inquiry", hint: "A family got in touch" },
  { key: "visit", label: "Visit", hint: "Tour or classroom visit set" },
  { key: "applied", label: "Applied", hint: "Application in" },
  { key: "accepted", label: "Accepted", hint: "Offer made; forms going out" },
  { key: "waitlist", label: "Waitlist", hint: "" },
  { key: "enrolled", label: "Enrolled", hint: "Forms in; starting" },
];
export const CLOSED_STAGES = [
  { key: "declined", label: "Declined" },
  { key: "withdrawn", label: "Withdrawn" },
];
export const FORM_STATUSES = [
  { value: "not_sent", label: "Not sent" },
  { value: "sent", label: "Sent" },
  { value: "received", label: "Received" },
  { value: "not_needed", label: "Not needed" },
];
export const stageLabel = (k) => [...STAGES, ...CLOSED_STAGES].find((s) => s.key === k)?.label ?? k;
export const ageOn = (birthday) => {
  if (!birthday) return "";
  const b = new Date(`${birthday}T12:00:00`), now = new Date();
  let m = (now.getFullYear() - b.getFullYear()) * 12 + now.getMonth() - b.getMonth() - (now.getDate() < b.getDate() ? 1 : 0);
  if (m < 0) return "";
  return m < 36 ? `${m} mo` : `${Math.floor(m / 12)} yr`;
};
export const when = (d) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
