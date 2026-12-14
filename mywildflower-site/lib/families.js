// Families and tuition, worked out from the enrollment board and the adopted tuition plan. Pure functions.
// A family is the children who share a main parent or guardian (same email, else same name). A family's id in
// links is its first child's id, so nothing personal goes in the address.
import { reenrollment, schoolYears } from "./enrollmentOutlook";

export const LEVELS = [
  { key: "full", label: "Full" },
  { key: "moderate", label: "Moderately reduced" },
  { key: "reduced", label: "Significantly reduced" },
  { key: "custom", label: "Set amount" },
];
export const levelLabel = (k) => LEVELS.find((l) => l.key === k)?.label ?? k;
export const money = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : `$${Math.round(Number(n)).toLocaleString("en-US")}`);

const keyOf = (c) => (c.guardianEmail || c.guardianName || `child:${c.id}`).trim().toLowerCase();

/** Children grouped into families, each with its status: current, incoming, applying, alumni or closed. */
export function familiesFrom(kids, today = new Date()) {
  const yrs = schoolYears(today);
  const groups = new Map();
  for (const c of [...kids].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const k = keyOf(c);
    const g = groups.get(k) ?? { id: c.id, name: c.guardianName || `${c.childName}'s family`, guardianName: c.guardianName, guardian2Name: c.guardian2Name, children: [] };
    g.children.push(c);
    groups.set(k, g);
  }
  const statusOf = (c) => {
    if (c.stage === "enrolled") return !c.session || c.session === yrs.now ? "current" : c.session > yrs.now ? "incoming" : "alumni";
    if (["declined", "withdrawn"].includes(c.stage)) return "closed";
    return "applying";
  };
  const order = ["current", "incoming", "applying", "alumni", "closed"];
  return [...groups.values()].map((g) => {
    const statuses = g.children.map(statusOf);
    return { ...g, status: order.find((s) => statuses.includes(s)) ?? "applying" };
  }).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.name.localeCompare(b.name));
}
export const FAMILY_STATUS = {
  current: { label: "Enrolled now", color: "success" },
  incoming: { label: "Starting next year", color: "primary" },
  applying: { label: "In admissions", color: "default" },
  alumni: { label: "Alumni", color: "default" },
  closed: { label: "Declined or withdrew", color: "default" },
};

/** The adopted tuition plan for a school year (by its first calendar year), else the latest adopted one. */
export function tuitionPlanFor(adopted, startYear) {
  const years = (adopted?.years || []).filter((y) => y.tuition?.rates?.length);
  const y = years.find((x) => x.fiscalYear === startYear) || years[0];
  return y ? { ...y.tuition, from: y.fiscalLabel, exact: y.fiscalYear === startYear } : null;
}

export const rateKey = (r) => `${r.program} · ${r.option}`;

/** The plan's rate for a child: the rate named, else the first rate for the child's program, else the only rate. */
export function rateFor(plan, child, named) {
  if (!plan) return null;
  if (named) { const r = plan.rates.find((x) => rateKey(x) === named); if (r) return r; }
  const p = (child.program || "").toLowerCase();
  return plan.rates.find((r) => p && (p.includes(r.program.toLowerCase()) || r.program.toLowerCase().includes(p.split(":")[0].trim())))
    ?? (plan.rates.length === 1 ? plan.rates[0] : null);
}

/** What a child pays a year: the rate less the level's discount, or the set amount. */
export function amountFor(plan, rate, level, custom) {
  if (level === "custom") return custom == null ? null : Number(custom);
  if (!rate) return null;
  const off = level === "moderate" ? plan?.moderateDiscount ?? 0 : level === "reduced" ? plan?.reducedDiscount ?? 0 : 0;
  return Math.round(rate.annual * (1 - off / 100));
}

/** The children who pay tuition in a school year: enrolled now, or (next year) likely returners plus new families. */
export function payingChildren(kids, which, today = new Date()) {
  const yrs = schoolYears(today);
  if (which === "now") return kids.filter((c) => c.stage === "enrolled" && (!c.session || c.session === yrs.now));
  const re = reenrollment(kids, today);
  const back = re.rows.filter((r) => !r.agingOut && r.pct !== 0);
  const incoming = kids.filter((c) => ["enrolled", "accepted"].includes(c.stage) && c.session === yrs.next);
  return [...back, ...incoming];
}
