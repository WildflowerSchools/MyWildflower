// Support@ (served by the host app at /api/support): a school asks Wildflower for help and follows
// its requests; the support team works the queue at /admin/support.
import { useEffect, useState } from "react";
import { hostRequest } from "./appFeedback";

const req = (path, options) => hostRequest(`/api/support${path}`, options);
const qs = (params) => {
  const p = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const supportApi = {
  me: () => req("/me"),
  ask: (r) => req("/requests", { method: "POST", body: JSON.stringify(r) }),
  list: (params = {}) => req(`/requests${qs(params)}`),
  get: (id) => req(`/requests/${id}`),
  reply: (id, body, internal = false) => req(`/requests/${id}/messages`, { method: "POST", body: JSON.stringify({ body, internal }) }),
  update: (id, changes) => req(`/requests/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
  owners: () => req("/owners"),
  setOwner: (topic, email, name) => req(`/owners/${topic}`, { method: "PUT", body: JSON.stringify({ email, name }) }),
};

export const SUPPORT_STATUSES = [
  { value: "new", label: "New", color: "warning" },
  { value: "in_progress", label: "In progress", color: "info" },
  { value: "waiting_on_school", label: "Waiting on the school", color: "secondary" },
  { value: "done", label: "Done", color: "success" },
];
export const statusLabel = (v) => SUPPORT_STATUSES.find((s) => s.value === v)?.label ?? v;
export const statusColor = (v) => SUPPORT_STATUSES.find((s) => s.value === v)?.color ?? "default";

export const when = (d) =>
  d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** What the signed-in person can do with Support@ (null until known, or if it isn't reachable). */
export function useSupportMe() {
  const [me, setMe] = useState(null);
  useEffect(() => {
    let live = true;
    supportApi.me().then((m) => live && setMe(m)).catch(() => live && setMe(null));
    return () => {
      live = false;
    };
  }, []);
  return me;
}
