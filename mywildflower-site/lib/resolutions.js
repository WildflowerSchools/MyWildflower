// The board tool's sample resolutions, shown in Wisdom as cards (/api/board/catalog/resolutions on the host).
import { hostRequest } from "@lib/appFeedback";

export const resolutionsApi = {
  list: () => hostRequest("/api/board/catalog/resolutions"),
  card: (key) => hostRequest(`/api/board/catalog/resolutions/${encodeURIComponent(key)}`),
  forPost: (postId) => hostRequest(`/api/board/catalog/resolutions?post=${encodeURIComponent(postId)}`),
};
