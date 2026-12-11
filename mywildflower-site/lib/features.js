// Beta switches. The signed-in user's record lists the switches that are on for them
// (attributes.features); administrators change them on Admin > Beta access.
import axios from "axios";
import { getCookie } from "cookies-next";

/** Whether the beta switch `key` is on for this user (currentUser from useUserContext). */
export function hasFeature(currentUser, key) {
  return Boolean(currentUser?.attributes?.features?.includes(key));
}

const api = axios.create({
  baseURL: `${process.env.API_URL}/v1/features`,
  timeout: 30000,
  headers: { "Content-Type": "application/json" },
});

async function call(method, url, data) {
  try {
    const res = await api.request({ method, url, data, headers: { Authorization: getCookie("auth") } });
    return res.data;
  } catch (error) {
    throw new Error(error.response?.data?.message || "Something went wrong. Please try again.");
  }
}

export const featuresApi = {
  list: () => call("get", "/"),
  setEveryone: (key, enabledForEveryone) => call("patch", `/${key}`, { enabledForEveryone }),
  addMember: (key, email) => call("post", `/${key}/members`, { email }),
  removeMember: (key, userId) => call("delete", `/${key}/members/${userId}`),
};
