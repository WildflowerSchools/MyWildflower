// In-app forms (served by the host app at /api/forms): the Startup Journey's surveys and request forms, which used to be
// Typeforms and Google Forms.
import { hostRequest } from "./appFeedback";

const json = (method, body) => ({ method, body: JSON.stringify(body) });
const at = (school, form) => `/api/forms/schools/${encodeURIComponent(school)}/${encodeURIComponent(form)}`;

export const formsApi = {
  catalog: () => hostRequest("/api/forms"),
  get: (school, form) => hostRequest(at(school, form)),
  saveDraft: (school, form, body) => hostRequest(`${at(school, form)}/draft`, json("PUT", body)),
  submit: (school, form, body) => hostRequest(`${at(school, form)}/submit`, json("POST", body)),
  response: (id) => hostRequest(`/api/forms/responses/${encodeURIComponent(id)}`),
  team: (form) => hostRequest(`/api/forms/team${form ? `?form=${encodeURIComponent(form)}` : ""}`),
};

let catalog = null;
/** The in-app form that an old Typeform or Google Form link now opens: { key, title } or null. */
export async function formForLink(link) {
  if (!link || !/typeform\.com|forms\.gle|docs\.google\.com\/forms/.test(link)) return null;
  try {
    catalog = catalog || formsApi.catalog().then((r) => r.forms);
    const forms = await catalog;
    return forms.find((f) => f.replaces.some((r) => link.includes(r))) || null;
  } catch { catalog = null; return null; }
}
