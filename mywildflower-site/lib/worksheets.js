// Startup Journey worksheets (served by the host app at /api/worksheets): the fixed-structure templates, such as the
// school name proposal and the timeline reflection, as screens with their own data.
import { hostRequest } from "./appFeedback";

const req = (path, options) => hostRequest(`/api/worksheets${path}`, options);

export const worksheetsApi = {
  list: (school) => req(`?school=${encodeURIComponent(school)}`),
  get: (id) => req(`/${id}`),
  start: (d) => req("", { method: "POST", body: JSON.stringify(d) }),
  save: (id, d) => req(`/${id}`, { method: "PUT", body: JSON.stringify(d) }),
  confirmName: (id, d = {}) => req(`/${id}/confirm-name`, { method: "POST", body: JSON.stringify(d) }),
  send: (id, d = {}) => req(`/${id}/send`, { method: "POST", body: JSON.stringify(d) }),
  remove: (id) => req(`/${id}`, { method: "DELETE" }),
};

// Wildflower's old Google Doc templates that MyWildflower now does itself (by Drive file id). A Startup Journey step
// that links to one opens the worksheet, or School documents for the albums (made there with the school's facts).
const REPLACED = [
  { id: "1TWWS8b_WgECzjdBxsbfLvujCY_uvC-m3HSgAICLDiEE", worksheet: "name-proposal", label: "Fill in here" },
  { id: "1eedhKofn9yOu3lbzHAn9CZ-G6jGIFQhaL066ijuTquw", worksheet: "timeline-reflection", label: "Fill in here" },
  { id: "1mfkE-cUFAGwQi-W6ihy0PcXauTNb4aRWu1F4tIm20Cc", documents: true, label: "Make yours here" },
  { id: "1LjxBvpcPT6-om9EpW4RKk5oA4EjVaVZKq2dy6i3Rgvs", documents: true, label: "Make yours here" },
  { id: "1R7Zp3kiBBCul1mKiGVIsLirYoK1CFPwlRrTdnPx5VnM", documents: true, label: "Make yours here" },
];

/** Where in MyWildflower an old template link now goes for this school: { href, label } or null. */
export function worksheetForLink(link, schoolId) {
  if (!link || !schoolId) return null;
  const hit = REPLACED.find((r) => link.includes(r.id));
  if (!hit) return null;
  const base = `/school/${encodeURIComponent(schoolId)}/documents`;
  return { href: hit.documents ? base : `${base}/worksheets/new?kind=${hit.worksheet}`, label: hit.label };
}
