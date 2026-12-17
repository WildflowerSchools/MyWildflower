// Annual plans (served by the host app at /api/plan): a school's plan for each year, as versions. Drafts are
// its scenarios. Each holds the enrollment plan, tuition and aid, the daily schedule, staffing checked against
// licensing ratios, and the budget all of it adds up to. A plan (or only its tuition) goes to the board to approve.
import { hostRequest } from "./appFeedback";

const req = (path, options) => hostRequest(`/api/plan${path}`, options);
const json = (method, body) => ({ method, body: JSON.stringify(body) });
const q = (school) => `?school=${encodeURIComponent(school)}`;

export const planApi = {
  list: (school) => req(q(school)),
  get: (id) => req(`/${id}`),
  create: (b) => req("", json("POST", b)),
  update: (id, b) => req(`/${id}`, json("PUT", b)),
  remove: (id) => req(`/${id}`, { method: "DELETE" }),
  compare: (ids) => req(`/compare?ids=${ids.map(encodeURIComponent).join(",")}`),
  send: (id, b) => req(`/${id}/send`, json("POST", b)),
  decision: (id, b) => req(`/${id}/decision`, json("POST", b)),
  withdraw: (id) => req(`/${id}/withdraw`, { method: "POST" }),
  testChange: (id, b) => req(`/${id}/test-change`, json("POST", b)),
  saveTestChange: (id, b) => req(`/${id}/test-change/save`, json("POST", b)),
  exercises: (school) => req(`/exercises${q(school)}`),
  saveExercises: (school, b) => req(`/exercises${q(school)}`, json("PUT", b)),
  decideExercises: (school, b) => req(`/exercises/decide${q(school)}`, json("POST", b)),
  foundingSheet: (school, b) => req(`/exercises/sheet${q(school)}`, json("POST", b)),
  adopted: (school) => req(`/adopted${q(school)}`),
  fiscalYear: (school) => req(`/fiscal-year${q(school)}`),
  staffingRules: (state) => req(`/staffing/rules?state=${encodeURIComponent(state)}`),
  schoolPeople: (school) => req(`/staffing/people${q(school)}`),
  staffCheck: (id) => req(`/${id}/staff-check`),
  myQualifications: () => req("/qualifications/mine"),
  addQualification: (b) => req("/qualifications/mine", json("POST", b)),
  editQualification: (qid, b) => req(`/qualifications/mine/${qid}`, json("PATCH", b)),
  archiveQualification: (qid) => req(`/qualifications/mine/${qid}/archive`, { method: "POST" }),
  fundraising: (school, year, version) => req(`/fundraising${q(school)}${year ? `&year=${year}` : ""}${version ? `&version=${version}` : ""}`),
  addGift: (school, b) => req(`/gifts${q(school)}`, json("POST", b)),
  updateGift: (id, b) => req(`/gifts/${id}`, json("PUT", b)),
  removeGift: (id) => req(`/gifts/${id}`, { method: "DELETE" }),
};

/** The licensing roles a position can fill, as the states' staffing rules name them. */
export const LICENSED_ROLES = { director: "Director", lead_teacher: "Lead teacher", assistant_teacher: "Assistant teacher", aide: "Aide" };

export const FUNDER_KINDS = { foundation: "Foundation", corporate: "Business", government: "Government", other: "Other" };
export const FUNDER_STATUS = { prospect: "Not asked yet", applied: "Applied", awarded: "Awarded", declined: "Declined" };
export const CAMPAIGN_KINDS = { appeal: "Appeal", event: "Event", giving_day: "Giving day", other: "Other" };

export const STATUS = {
  draft: { label: "Draft", color: "default" },
  proposed: { label: "With the board", color: "info" },
  approved: { label: "Approved", color: "success" },
  not_approved: { label: "Not approved", color: "error" },
  replaced: { label: "Replaced by a revision", color: "default" },
};

export const AGE_GROUPS = { infant: "Infants", toddler: "Toddlers", twos: "Twos", preschool: "Preschool (3 to 6)", schoolage: "School age (6 and up)" };
export const EXPENSE_GROUPS = { education: "Classroom and program", admin: "Administration and technology", professional: "Professional services", other: "Other" };

export const money = (n) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n || 0)).toLocaleString("en-US")}`;
export const fiscalLabel = (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
export const ratioLabel = (s) => (s === "ok" ? "Meets the ratios" : s === "short" ? "Short on adults" : "Ratios not entered");
export const ratioColor = (s) => (s === "ok" ? "success" : s === "short" ? "warning" : "default");
