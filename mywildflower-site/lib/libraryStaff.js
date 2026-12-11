// Staff calls to the Library's admin API (MyWildflower admins are Library staff; the server checks).
import { libraryRequest } from "@lib/library";

const body = (method, b) => ({ method, body: JSON.stringify(b ?? {}) });
export const staffApi = {
  get: (p) => libraryRequest(`/admin${p}`),
  post: (p, b) => libraryRequest(`/admin${p}`, body("POST", b)),
  put: (p, b) => libraryRequest(`/admin${p}`, body("PUT", b)),
  patch: (p, b) => libraryRequest(`/admin${p}`, body("PATCH", b)),
  del: (p) => libraryRequest(`/admin${p}`, { method: "DELETE" }),
};

/** "3 months ago" style age, or null. */
export function age(iso) {
  if (!iso) return null;
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d < 1 ? "today" : d < 60 ? `${d} days ago` : d < 730 ? `${Math.round(d / 30.4)} months ago` : `${(d / 365).toFixed(1)} years ago`;
}
