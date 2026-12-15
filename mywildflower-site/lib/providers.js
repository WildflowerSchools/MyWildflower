// Provider cards in Wisdom: coaches, consultants, trainers and vendors, read on the host from Field Guide (/api/providers).
import { hostRequest } from "@lib/appFeedback";

export const providersApi = {
  list: (refresh = false) => hostRequest(`/api/providers${refresh ? "?refresh=1" : ""}`),
  one: (id, refresh = false) => hostRequest(`/api/providers/${encodeURIComponent(id)}${refresh ? "?refresh=1" : ""}`),
};
