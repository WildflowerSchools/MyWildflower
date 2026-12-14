// Staff (served by the host app at /api/staff): current and former staff, the classroom schedule, hiring and payroll.
import { hostRequest } from "./appFeedback";

const s = (school) => `/api/staff/schools/${encodeURIComponent(school)}`;
const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const staffApi = {
  list: (school) => hostRequest(s(school)),
  add: (school, p) => hostRequest(`${s(school)}/members`, json("POST", p)),
  one: (school, id) => hostRequest(`${s(school)}/members/${encodeURIComponent(id)}`),
  save: (school, id, p) => hostRequest(`${s(school)}/members/${encodeURIComponent(id)}`, json("PUT", p)),
  remove: (school, id) => hostRequest(`${s(school)}/members/${encodeURIComponent(id)}`, { method: "DELETE" }),
  schedule: (school) => hostRequest(`${s(school)}/schedule`),
  saveSchedule: (school, sch) => hostRequest(`${s(school)}/schedule`, json("PUT", sch)),
  candidates: (school) => hostRequest(`${s(school)}/candidates`),
  addCandidate: (school, c) => hostRequest(`${s(school)}/candidates`, json("POST", c)),
  saveCandidate: (school, id, c) => hostRequest(`${s(school)}/candidates/${id}`, json("PATCH", c)),
  removeCandidate: (school, id) => hostRequest(`${s(school)}/candidates/${id}`, { method: "DELETE" }),
  settings: (school) => hostRequest(`${s(school)}/settings`),
  savePayroll: (school, p) => hostRequest(`${s(school)}/settings/payroll`, json("PUT", p)),
  roles: (school) => hostRequest(`${s(school)}/roles`),
  addRoles: (school, b) => hostRequest(`${s(school)}/roles`, json("POST", b)),
  saveRole: (school, id, b) => hostRequest(`${s(school)}/roles/${id}`, json("PUT", b)),
  removeRole: (school, id) => hostRequest(`${s(school)}/roles/${id}`, { method: "DELETE" }),
  setPref: (school, id, personKey, rating) => hostRequest(`${s(school)}/roles/${id}/pref`, json("PUT", { personKey, rating })),
  suggestRoles: (school, all) => hostRequest(`${s(school)}/roles-suggest`, json("POST", { all })),
  assignRoles: (school, assignments) => hostRequest(`${s(school)}/roles-assign`, json("POST", { assignments })),
  saveRolesSettings: (school, b) => hostRequest(`${s(school)}/roles-settings`, json("PUT", b)),
};

export const FREQ_LABEL = { weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly", annual: "Yearly", ongoing: "All year" };

export const DAY_LABEL = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri" };

/** The link to a person in the payroll system: their own full address, else the system's home page. */
export function payrollLinkFor(person, home) {
  if (person?.payrollLink && /^https:\/\//.test(person.payrollLink)) return person.payrollLink;
  return home?.url || null;
}

export const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null);
