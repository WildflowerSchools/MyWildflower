// The Library's state cards, built on the host from Field Guide's State policy data (/api/state-cards).
import { hostRequest } from "@lib/appFeedback";

export const stateCardsApi = {
  meta: () => hostRequest("/api/state-cards"),
  card: (topic, state, refresh = false) =>
    hostRequest(`/api/state-cards/${encodeURIComponent(topic)}/${encodeURIComponent(state)}${refresh ? "?refresh=1" : ""}`),
};

const KEY = "mwCardState";
export const rememberedState = () => {
  try { return window.localStorage.getItem(KEY) || null; } catch { return null; }
};
export const rememberState = (s) => {
  try { window.localStorage.setItem(KEY, s); } catch { /* private mode */ }
};
