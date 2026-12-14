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
  "Wisdom is not running on this site yet. An administrator needs to finish setting it up (the MW_LIBRARY setting, a republish, then copying in the Wisdom data). Please check back soon.";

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

/** A multipart request (file uploads): the browser sets the content type with its boundary. */
export async function libraryForm(path, formData, method = "POST") {
  const res = await fetch(`/library-api${path}`, { method, credentials: "same-origin", body: formData, headers: { Accept: "application/json" } });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new LibraryError(res.status, body?.error || "Something went wrong. Please try again.");
  return body;
}

const json = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });

const qs = (params) => {
  const q = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
  ).toString();
  return q ? `?${q}` : "";
};

/** The editing routes for the reader's own resources (the same editor staff use, limited to theirs). */
export const ownerApi = {
  get: (p) => libraryRequest(`/mine/resources${p}`),
  post: (p, b) => libraryRequest(`/mine/resources${p}`, json("POST", b)),
  patch: (p, b) => libraryRequest(`/mine/resources${p}`, json("PATCH", b)),
};

export const libraryApi = {
  meta: () => libraryRequest("/meta"),
  me: () => libraryRequest("/me"),
  map: (f) => libraryRequest(`/map${filterQs(f)}`),
  home: (f) => libraryRequest(`/map/home${filterQs(f, { stage: f?.stage || "all" })}`),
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
  // The owner's tools on one of their own resources: reviewed, dated, retire, steward.
  mine: (id, action, body) => libraryRequest(`/mine/resources/${encodeURIComponent(id)}/${action}`, json("POST", body)),
  people: (q) => libraryRequest(`/mine/people${qs({ q })}`),
  gaps: () => libraryRequest("/mine/gaps"),
  experts: () => libraryRequest("/experts"),
  expert: (key) => libraryRequest(`/experts/people/${encodeURIComponent(key)}`),
  claimTopic: (topic, level, note) => libraryRequest(`/experts/claims/${encodeURIComponent(topic)}`, json("PUT", { level, note })),
  dropTopic: (topic) => libraryRequest(`/experts/claims/${encodeURIComponent(topic)}`, { method: "DELETE" }),
  bookmarks: () => libraryRequest("/mine/bookmarks"),
  isBookmarked: (itemId) => libraryRequest(`/mine/bookmarks/${encodeURIComponent(itemId)}`),
  setBookmark: (itemId, on) =>
    libraryRequest(`/mine/bookmarks/${encodeURIComponent(itemId)}`, { method: on ? "PUT" : "DELETE" }),
  rate: (itemId, helpful) =>
    libraryRequest("/signals", {
      method: "POST",
      body: JSON.stringify({ itemId, kind: helpful ? "helpful_yes" : "helpful_no" }),
    }),
  // Drafts with feedback ("Get feedback on a draft") and the reader's school documents.
  types: () => libraryRequest("/types"),
  type: (key, f) => libraryRequest(`/types/${encodeURIComponent(key)}${filterQs(f)}`),
  typeSuggested: (key, f) => libraryRequest(`/types/${encodeURIComponent(key)}/suggested${filterQs(f)}`),
  schoolMaterials: () => libraryRequest("/me/materials"),
  addSchoolFile: (file) => {
    const fd = new FormData();
    fd.set("file", file);
    return libraryForm("/me/materials", fd);
  },
  addSchoolLink: (url) => libraryRequest("/me/materials", json("POST", { url })),
  removeSchoolMaterial: (id) => libraryRequest(`/me/materials/${encodeURIComponent(id)}`, { method: "DELETE" }),
  drafts: () => libraryRequest("/submissions"),
  draft: (id) => libraryRequest(`/submissions/${encodeURIComponent(id)}`),
  draftForMe: (typeKey, notes) => libraryRequest("/submissions/draft", json("POST", { typeKey, notes })),
  submitDraft: (fd) => libraryForm("/submissions", fd),
  // Sharing: the reader's own shared materials, and new contributions.
  myItems: () => libraryRequest("/me/items"),
  myItemAction: (id, action) => libraryRequest(`/me/items/${encodeURIComponent(id)}/${action}`, json("POST")),
  updateMyItem: (id, body) => libraryRequest(`/me/items/${encodeURIComponent(id)}`, json("PATCH", body)),
  contribute: (fd) => libraryForm("/contributions", fd),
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

/** A Library link from the server (/item/…, /c/…, a full Library address) as a site path. */
export function libraryHref(url) {
  if (!url) return "/library";
  const m = url.match(/\/(item|c)\/(.+)$/);
  if (m && !/^https?:/.test(url.replace(/^https?:\/\/[^/]+/, ""))) return `/library/${m[1]}/${m[2]}`;
  return url;
}

// ---- Links the Library has ----
// Checklist steps link to Connected posts and Google files. When the Library holds the same
// resource, the step opens the Library's page inside the app instead. Lookups made in the same
// moment go out as one request; the answers are kept for the visit. If the Library is not on for
// this person (it answers 404), nothing more is asked and every link stays as it is.
const linkCache = new Map();
let linkQueue = new Map();
let linkTimer = null;
let linksOff = false;
const LIBRARY_LINK = /connected\.wildflowerschools\.org\/(posts|series|questions)\/\d+|docs\.google\.com\/(document|spreadsheets|presentation)\/d\/|drive\.google\.com\//i;

async function sendLinkQueue() {
  const batch = linkQueue;
  linkQueue = new Map();
  linkTimer = null;
  const urls = [...batch.keys()];
  let found = {};
  if (!linksOff) {
    for (let i = 0; i < urls.length; i += 100) {
      try {
        const body = await libraryRequest("/map/links", { method: "POST", body: JSON.stringify({ urls: urls.slice(i, i + 100) }) });
        Object.assign(found, body?.links || {});
      } catch (err) {
        if (err?.status === 404) linksOff = true;
        break;
      }
    }
  }
  for (const [url, waiters] of batch) {
    const hit = found[url] || null;
    linkCache.set(url, hit);
    waiters.forEach((done) => done(hit));
  }
}

/** The Library's resource ({ id, title }) for a link, or null. */
export function libraryLinkFor(url) {
  if (!url || linksOff || !LIBRARY_LINK.test(url)) return Promise.resolve(null);
  if (linkCache.has(url)) return Promise.resolve(linkCache.get(url));
  return new Promise((done) => {
    if (!linkQueue.has(url)) linkQueue.set(url, []);
    linkQueue.get(url).push(done);
    if (!linkTimer) linkTimer = setTimeout(sendLinkQueue, 25);
  });
}
