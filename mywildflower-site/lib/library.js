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
  meta: () => libraryRequest("/meta"),
  me: () => libraryRequest("/me"),
  map: (f) => libraryRequest(`/map${filterQs(f)}`),
  home: (f) => libraryRequest(`/map/home${filterQs(f)}`),
  setStage: (stage) => libraryRequest("/map/stage", { method: "POST", body: JSON.stringify({ stage }) }),
  job: (key, f) => libraryRequest(`/map/job/${encodeURIComponent(key)}${filterQs(f)}`),
  subjob: (key, f) => libraryRequest(`/map/subjob/${encodeURIComponent(key)}${filterQs(f)}`),
  item: (id) => libraryRequest(`/map/item/${encodeURIComponent(id)}`),
  bySource: (kind, sourceId) =>
    libraryRequest(`/map/by-source/${encodeURIComponent(kind)}/${encodeURIComponent(sourceId)}`),
  search: (q, f) => libraryRequest(`/search${filterQs(f, { q })}`),
  ask: (body) => libraryRequest("/search/chat", { method: "POST", body: JSON.stringify(body) }),
  myQuestions: () => libraryRequest("/search/chat/mine"),
  sharedQuestions: () => libraryRequest("/search/chat/examples"),
  flag: (itemId, note) =>
    libraryRequest(`/flags/${encodeURIComponent(itemId)}`, { method: "POST", body: JSON.stringify({ note: note || null }) }),
  setLanguage: (language) => libraryRequest("/me/language", { method: "PUT", body: JSON.stringify({ language }) }),
  setRegions: (regions) => libraryRequest("/me/regions", { method: "PUT", body: JSON.stringify({ regions }) }),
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
  click: (itemId, context) =>
    libraryRequest("/signals", { method: "POST", body: JSON.stringify({ itemId, kind: "click", context: context || {} }) }).catch(
      () => {}
    ),
};

/** The reader's filters as query parameters: language, regions and document types. */
function filterQs(f, extra = {}) {
  return qs({
    ...extra,
    ...(f
      ? {
          lang: f.language,
          regions: f.regions?.length ? f.regions.join(",") : undefined,
          types: f.types?.length ? f.types.join(",") : undefined,
        }
      : {}),
  });
}

/** "Updated Mar 2026" style date, or null. */
export function shortDate(d) {
  if (!d) return null;
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return null;
  return t.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

/** "Mar 3, 2026" style date, or null. */
export function fullDate(d) {
  if (!d) return null;
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return null;
  return t.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** How a resource reads: Series, Resource list, Q&A, or its document type. */
export function kindLabel(item) {
  if (item.contentType === "resource_list") return "Resource list";
  if (item.isSeries || item.kind === "series") return "Series";
  if (item.kind === "question" || item.contentType === "question") return "Q&A";
  if (item.contentType) return item.contentType[0].toUpperCase() + item.contentType.slice(1);
  return "Post";
}

/** "Originally created by A; stewarded by B", or just the author. */
export function creditLine(author, steward) {
  if (author && steward) return `Originally created by ${author}; stewarded by ${steward}`;
  if (steward) return `Stewarded by ${steward}`;
  return author || null;
}
