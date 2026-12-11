// The roadmap (served by the host app at /api/roadmap): the big pieces of WildflowerOS, which program
// staff and administrators vote on and discuss. Who sees what is decided by the server.
import useSWR from "swr";
import { getCookie } from "cookies-next";
import { hostRequest } from "@lib/appFeedback";

const req = (path, options) => hostRequest(`/api/roadmap${path}`, options);
const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const roadmapApi = {
  access: () => req("/access"),
  list: () => req(""),
  get: (id) => req(`/${id}`),
  vote: (id, value) => req(`/${id}/vote`, json("PUT", { value })),
  comment: (id, body) => req(`/${id}/comments`, json("POST", { body })),
  deleteComment: (commentId) => req(`/comments/${commentId}`, { method: "DELETE" }),
  create: (fields) => req("", json("POST", fields)),
  update: (id, fields) => req(`/${id}`, json("PATCH", fields)),
};

/** What the signed-in person may do with the roadmap and feedback queue: { canView, canManage, isAdmin, isProgramStaff }. */
export function useRoadmapAccess() {
  const token = getCookie("auth");
  const { data, error } = useSWR(token ? ["roadmap-access", token] : null, () => roadmapApi.access(), {
    revalidateOnFocus: false,
    dedupingInterval: 60000,
  });
  return { access: data ?? null, loading: !!token && !data && !error };
}

export const ROADMAP_PRIORITIES = [
  { value: "now", label: "Now" },
  { value: "next", label: "Next" },
  { value: "later", label: "Later" },
];
export const ROADMAP_STATUSES = [
  { value: "idea", label: "Idea" },
  { value: "planned", label: "Planned" },
  { value: "building", label: "Building" },
  { value: "testing", label: "Testing" },
  { value: "live", label: "Live" },
  { value: "paused", label: "Paused" },
];
