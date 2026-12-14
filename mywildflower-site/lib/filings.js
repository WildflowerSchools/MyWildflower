// Filing hand-offs (served by the host app at /api/filings): incorporation, EIN, tax exemption, state registrations,
// the child care license and public funding. Each gathers what the form asks, links to the government page, and
// records what came back (in Field Guide too).
import { hostRequest } from "./appFeedback";

const s = (school) => `/api/filings/schools/${encodeURIComponent(school)}`;
const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const filingsApi = {
  list: (school) => hostRequest(s(school)),
  setState: (school, state) => hostRequest(`${s(school)}/state`, json("PUT", { state })),
  one: (school, key) => hostRequest(`${s(school)}/${encodeURIComponent(key)}`),
  saveAnswers: (school, key, answers) => hostRequest(`${s(school)}/${encodeURIComponent(key)}/answers`, json("PUT", { answers })),
  record: (school, key, r) => hostRequest(`${s(school)}/${encodeURIComponent(key)}/record`, json("PUT", r)),
  waits: (school, area) => hostRequest(`${s(school)}/waits/${encodeURIComponent(area)}`),
  links: () => hostRequest("/api/filings/links"),
  saveLink: (l) => hostRequest("/api/filings/links", json("POST", l)),
  deleteLink: (id) => hostRequest(`/api/filings/links/${id}`, { method: "DELETE" }),
};

export const STATUS_COLOR = { preparing: "info", filed: "warning", approved: "success", denied: "error", not_needed: "default" };

export const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null);
