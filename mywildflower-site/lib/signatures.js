// Signatures (served by the host app at /api/signatures): agreements sent for e-signature through
// SignWell from inside MyWildflower, such as the membership agreement.
import { hostRequest } from "./appFeedback";

const req = (path, options) => hostRequest(`/api/signatures${path}`, options);

export const signApi = {
  templates: () => req("/templates"),
  saveTemplate: (key, t) => req(`/templates/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify(t) }),
  deleteTemplate: (key) => req(`/templates/${encodeURIComponent(key)}`, { method: "DELETE" }),
  list: (school) => req(`?school=${encodeURIComponent(school)}`),
  send: (b) => req("", { method: "POST", body: JSON.stringify(b) }),
  refresh: (id) => req(`/${id}/refresh`, { method: "POST" }),
  remind: (id) => req(`/${id}/remind`, { method: "POST" }),
  cancel: (id) => req(`/${id}/cancel`, { method: "POST" }),
  pdf: (id) => req(`/${id}/pdf`),
};

export const STATUS = {
  sent: { label: "Waiting for signatures", color: "info" },
  viewed: { label: "Opened", color: "info" },
  signed: { label: "Partly signed", color: "warning" },
  completed: { label: "Signed", color: "success" },
  declined: { label: "Declined", color: "error" },
  canceled: { label: "Canceled", color: "default" },
  expired: { label: "Expired", color: "default" },
  failed: { label: "Not sent", color: "error" },
};
export const signerStatus = (r) => (r.signedAt || r.status === "signed" ? "signed" : r.viewedAt || r.status === "viewed" ? "opened it" : "not yet");
