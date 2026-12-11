// The Library (Wildflower Wisdom inside MyWildflower). Its API is served by the host app at
// /library-api, on the site's own address, so the browser sends the MyWildflower sign-in cookie.
// It answers 404 to anyone the "library" beta switch is off for.

export class LibraryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** What to show when the Library answers 404 from its home or search: it is not running on this site yet. */
export const NOT_RUNNING =
  "The Library is not running on this site yet. An administrator needs to finish setting it up (the MW_LIBRARY setting, a republish, then copying in the Wisdom data). Please check back soon.";

export async function libraryRequest(path, options = {}) {
  const res = await fetch(`/library-api${path}`, {
    credentials: "same-origin",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new LibraryError(res.status, body?.error || "Something went wrong. Please try again.");
  }
  return body;
}

const qs = (params) => {
  const q = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
  ).toString();
  return q ? `?${q}` : "";
};

export const libraryApi = {
  map: () => libraryRequest("/map"),
  home: () => libraryRequest("/map/home"),
  subjob: (key) => libraryRequest(`/map/subjob/${encodeURIComponent(key)}`),
  item: (id) => libraryRequest(`/map/item/${encodeURIComponent(id)}`),
  bySource: (kind, sourceId) =>
    libraryRequest(`/map/by-source/${encodeURIComponent(kind)}/${encodeURIComponent(sourceId)}`),
  search: (q) => libraryRequest(`/search${qs({ q })}`),
  myResources: () => libraryRequest("/mine/resources"),
  bookmarks: () => libraryRequest("/mine/bookmarks"),
  isBookmarked: (itemId) => libraryRequest(`/mine/bookmarks/${encodeURIComponent(itemId)}`),
  setBookmark: (itemId, on) =>
    libraryRequest(`/mine/bookmarks/${encodeURIComponent(itemId)}`, { method: on ? "PUT" : "DELETE" }),
  rate: (itemId, helpful) =>
    libraryRequest("/signals", {
      method: "POST",
      body: JSON.stringify({ itemId, kind: helpful ? "helpful_yes" : "helpful_no" }),
    }),
};

/** "Updated Mar 2026" style date, or null. */
export function shortDate(d) {
  if (!d) return null;
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return null;
  return t.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}
