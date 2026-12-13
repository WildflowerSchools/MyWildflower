// Fundraising, plan against actual: the gifts a school has received in a year (a short list; schools get about 10 to
// 20 a year), set against the fundraising part of that year's plan: by source, by campaign, and ask by ask.

import { asUser, type Q } from "../db";
import { BudgetError, currentFiscalYear, type Person } from "./service";
import { cleanInputs, expectedFromFunder, expectedFromPerson, fundraisingPlan } from "./model";

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const run = <T>(userId: string, fn: (q: Q) => Promise<T>) => asUser(userId, fn);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const pad = (n: number) => String(n).padStart(2, "0");
const day = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : String(v ?? "").slice(0, 10));
/** The fiscal year (by the calendar year it starts in, July to June) a date falls in. */
export const fiscalYearOf = (d: string) => { const [y, m] = d.split("-").map(Number); return m >= 7 ? y : y - 1; };

async function mustSee(q: Q, schoolKey: string) {
  const [r] = await q<{ ok: boolean }>("SELECT wf_plan_school_ok($1) AS ok", [schoolKey]);
  if (!r?.ok) throw new BudgetError(403, "You can only see your own school's plans.");
}
const shape = (g: any) => ({
  id: g.id, fiscalYear: g.fiscal_year, receivedOn: day(g.received_on), fromName: g.from_name, source: g.source,
  campaign: g.campaign, amount: Number(g.amount), note: g.note, restricted: g.restricted, restriction: g.restriction,
});

function cleanGift(b: any) {
  const receivedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.receivedOn ?? "")) ? String(b.receivedOn) : "";
  if (!receivedOn) throw new BudgetError(400, "When did the gift come in?");
  const fromName = String(b?.fromName ?? "").trim().slice(0, 200);
  if (!fromName) throw new BudgetError(400, "Who is the gift from?");
  const amount = Math.round(Number(String(b?.amount ?? "").replace(/[$,\s]/g, "")) * 100) / 100;
  if (!(amount > 0) || amount >= 1e8) throw new BudgetError(400, "How much was the gift?");
  return {
    receivedOn, fromName, amount, source: b?.source === "institution" ? "institution" : "individual",
    campaign: String(b?.campaign ?? "").trim().slice(0, 200), note: String(b?.note ?? "").trim().slice(0, 1000),
    restricted: b?.restricted === true, restriction: b?.restricted === true ? String(b?.restriction ?? "").trim().slice(0, 500) : "",
    fiscalYear: Number.isInteger(b?.fiscalYear) && b.fiscalYear >= 2000 && b.fiscalYear <= 2100 ? b.fiscalYear : fiscalYearOf(receivedOn),
  };
}

export async function addGift(who: Person, schoolKey: string, b: any) {
  const g = cleanGift(b);
  return run(who.userId, async (q) => {
    await mustSee(q, schoolKey);
    const [row] = await q(`INSERT INTO plan_gifts (school_key, fiscal_year, received_on, from_name, source, campaign, amount, note, restricted, restriction, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`, [schoolKey, g.fiscalYear, g.receivedOn, g.fromName, g.source, g.campaign, g.amount, g.note, g.restricted, g.restriction, who.userId]);
    return shape(row);
  });
}
export async function updateGift(userId: string, id: string, b: any) {
  if (!isId(id)) throw new BudgetError(404, "No such gift.");
  const g = cleanGift(b);
  const [row] = await run(userId, (q) => q(`UPDATE plan_gifts SET fiscal_year = $2, received_on = $3, from_name = $4, source = $5, campaign = $6, amount = $7, note = $8,
    restricted = $9, restriction = $10, updated_at = now() WHERE id = $1 RETURNING *`, [id, g.fiscalYear, g.receivedOn, g.fromName, g.source, g.campaign, g.amount, g.note, g.restricted, g.restriction]));
  if (!row) throw new BudgetError(404, "No such gift.");
  return shape(row);
}
export async function deleteGift(userId: string, id: string) {
  if (!isId(id)) throw new BudgetError(404, "No such gift.");
  const rows = await run(userId, (q) => q("DELETE FROM plan_gifts WHERE id = $1 RETURNING id", [id]));
  if (!rows.length) throw new BudgetError(404, "No such gift.");
  return { deleted: true };
}

/**
 * The year's gifts against its plan. The plan is the version asked for, else the year's approved budget, else its
 * most recently changed draft.
 */
export async function fundraising(userId: string, schoolKey: string, year?: unknown, versionId?: unknown) {
  const fy = Number.isInteger(Number(year)) && Number(year) >= 2000 && Number(year) <= 2100 ? Number(year) : currentFiscalYear();
  return run(userId, async (q) => {
    await mustSee(q, schoolKey);
    const gifts = (await q("SELECT * FROM plan_gifts WHERE school_key = $1 AND fiscal_year = $2 ORDER BY received_on, created_at", [schoolKey, fy])).map(shape);
    const versions = await q(`SELECT id, name, status, inputs FROM plan_versions WHERE school_key = $1 AND fiscal_year = $2
      ORDER BY (id::text = $3) DESC, (status = 'approved') DESC, (status = 'draft') DESC, updated_at DESC LIMIT 1`, [schoolKey, fy, isId(versionId) ? versionId : ""]);
    const v = versions[0];
    const received = (pred: (g: (typeof gifts)[number]) => boolean) => gifts.filter(pred).reduce((n, g) => n + g.amount, 0);
    const total = received(() => true);
    const restricted = received((g) => g.restricted);
    if (!v) return { fiscalYear: fy, plan: null, gifts, received: { total, restricted, individuals: received((g) => g.source === "individual"), institutions: received((g) => g.source === "institution") } };
    const inputs = cleanInputs(v.inputs);
    const p = fundraisingPlan(inputs);
    const matched = new Set<string>();
    const ask = (name: string, campaign: string, planned: number, asked: number, source: "individual" | "institution", status?: string) => {
      const mine = gifts.filter((g) => g.source === source && same(g.fromName, name));
      mine.forEach((g) => matched.add(g.id));
      return { name, campaign, asked, planned: Math.round(planned), received: mine.reduce((n, g) => n + g.amount, 0), status: status ?? null };
    };
    const people = inputs.fundraising.people.map((x) => ask(x.name, x.campaign, expectedFromPerson(x), x.ask, "individual"));
    const institutions = inputs.fundraising.institutions.map((x) => ask(x.name, x.campaign, expectedFromFunder(x), x.ask, "institution", x.status));
    const campaigns = p.campaigns.map((c) => ({ ...c, received: received((g) => same(g.campaign, c.name)) }));
    return {
      fiscalYear: fy,
      plan: { versionId: v.id, versionName: v.name, status: v.status, total: p.total, individuals: p.people + p.otherGifts, institutions: p.institutions },
      received: { total, restricted, individuals: received((g) => g.source === "individual"), institutions: received((g) => g.source === "institution") },
      campaigns, people, institutions,
      // gifts from someone the plan didn't name: welcome, and worth adding to next year's plan
      unplanned: gifts.filter((g) => !matched.has(g.id)),
      gifts,
    };
  });
}
