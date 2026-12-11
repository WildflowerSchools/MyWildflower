// The shared App feedback queue (served by the host app at /api/feedback, used by MyWildflower and
// facilities). It uses the host's shared sign-in session; if that session is missing (for example a
// sign-in from before it existed), open it from the MyWildflower token once and try again.
import { getCookie } from "cookies-next";

async function openSharedSession() {
  const token = getCookie("auth");
  if (!token) return false;
  const res = await fetch(`${process.env.API_URL}/session`, {
    method: "POST",
    credentials: "include",
    headers: { Authorization: token },
  });
  return res.ok;
}

// A request to one of the host app's shared modules (feedback, roadmap), as the signed-in person.
export async function hostRequest(url, options = {}) {
  const go = () =>
    fetch(url, {
      credentials: "same-origin",
      ...options,
      headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
    });
  let res = await go();
  if (res.status === 401 && (await openSharedSession())) res = await go();
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(body?.message || "Something went wrong. Please try again.");
    err.status = res.status;
    throw err;
  }
  return body;
}

export const feedbackRequest = (path, options) => hostRequest(`/api/feedback${path}`, options);

export const feedbackApi = {
  send: (note) => feedbackRequest("", { method: "POST", body: JSON.stringify(note) }),
  list: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));
    return feedbackRequest(`?${q}`);
  },
  get: (id) => feedbackRequest(`/${id}`),
  update: (id, changes) => feedbackRequest(`/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
};

export const FEEDBACK_CATEGORIES = [
  { value: "bug", label: "Bug", hint: "Something is broken or wrong" },
  { value: "question", label: "Question", hint: "How do I…?" },
  { value: "suggestion", label: "Suggestion", hint: "An idea to make it better" },
  { value: "other", label: "Other", hint: "Anything else" },
];
export const FEEDBACK_STATUSES = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
];
export const FEEDBACK_SOURCES = [
  { value: "mywildflower", label: "MyWildflower" },
  { value: "facilities", label: "Facilities" },
  { value: "board", label: "Board" },
];
