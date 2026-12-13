// School documents (served by the host app at /api/school-docs): a school's own Google Docs, Sheets and
// Slides, made from Wildflower templates and edited inside MyWildflower.
import { hostRequest } from "./appFeedback";

const req = (path, options) => hostRequest(`/api/school-docs${path}`, options);

export const docsApi = {
  templates: () => req("/templates"),
  saveTemplate: (key, t) => req(`/templates/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify(t) }),
  deleteTemplate: (key) => req(`/templates/${encodeURIComponent(key)}`, { method: "DELETE" }),
  list: (school) => req(`?school=${encodeURIComponent(school)}`),
  get: (id) => req(`/${id}`),
  add: (d) => req("", { method: "POST", body: JSON.stringify(d) }),
  share: (id) => req(`/${id}/share`, { method: "POST" }),
  remove: (id) => req(`/${id}`, { method: "DELETE" }),
};

export const DOC_STAGES = [
  { value: "visioning", label: "Visioning" },
  { value: "planning", label: "Planning" },
  { value: "startup", label: "Startup" },
  { value: "open", label: "Open school" },
];
export const kindLabel = (k) => ({ document: "Doc", spreadsheets: "Sheet", presentation: "Slides", file: "File" })[k] ?? "File";
export const when = (d) =>
  d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
