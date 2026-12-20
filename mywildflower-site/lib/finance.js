// Finance connections (served by the host app at /api/finance): the school's own QuickBooks Online (Stripe and Gusto
// next). Once QuickBooks is connected the finance pages and the home cards show its numbers; until then, the sample.
import { useCallback, useEffect, useRef, useState } from "react";
import { hostRequest } from "./appFeedback";

const s = (school) => `/api/finance/schools/${encodeURIComponent(school)}`;

export const financeApi = {
  summary: (school) => hostRequest(s(school)),
  refresh: (school) => hostRequest(`${s(school)}/refresh`, { method: "POST" }),
  connect: (school, provider) => hostRequest(`${s(school)}/connections/${provider}`, { method: "POST" }),
  connectStripeKey: (school, key) => hostRequest(`${s(school)}/connections/stripe`, { method: "POST", body: JSON.stringify({ key }) }),
  disconnect: (school, provider) => hostRequest(`${s(school)}/connections/${provider}`, { method: "DELETE" }),
};

export const PROVIDER_LABEL = { quickbooks: "QuickBooks", stripe: "Stripe", gusto: "Gusto" };

/**
 * The school's finance summary. When the numbers are old, they are shown at once and read again in the background.
 * qb is the QuickBooks snapshot (null until connected and read); budget is the adopted budget for the same year.
 */
export function useFinance(schoolId) {
  const [snapshot, save] = useState(null);
  const summary = snapshot?.schoolId === schoolId ? snapshot?.data : null;
  const setSummary = useCallback(data => save({schoolId, data}), [schoolId]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const asked = useRef(null);

  const refresh = useCallback(async () => {
    if (!schoolId) return;
    setBusy(true);
    setError(null);
    try { setSummary(await financeApi.refresh(schoolId)); } catch (e) { save(null); setError(e.message); } finally { setBusy(false); }
  }, [schoolId, setSummary]);

  useEffect(() => {
    if (!schoolId) return;
    let live = true;
    save(null);
    setError(null);
    setLoading(true);
    financeApi.summary(schoolId).then(
      (r) => {
        if (!live) return;
        setSummary(r);
        setLoading(false);
        if (r.stale && asked.current !== schoolId) { asked.current = schoolId; refresh(); }
      },
      (e) => { if (live) { save(null); setError(e.message); setLoading(false); } },
    );
    return () => { live = false; };
  }, [schoolId, refresh, setSummary]);

  const connect = useCallback(async (provider = "quickbooks") => {
    setError(null);
    try { const { url } = await financeApi.connect(schoolId, provider); window.location.assign(url); } catch (e) { setError(e.message); }
  }, [schoolId, setSummary]);

  const disconnect = useCallback(async (provider = "quickbooks") => {
    setBusy(true);
    setError(null);
    try { await financeApi.disconnect(schoolId, provider); setSummary(await financeApi.summary(schoolId)); } catch (e) { save(null); setError(e.message); } finally { setBusy(false); }
  }, [schoolId, setSummary]);

  /** Stripe with the school's own read-only key. Throws the server's message (shown next to the key box). */
  const connectStripeKey = useCallback(async (key) => {
    setBusy(true);
    try { await financeApi.connectStripeKey(schoolId, key); setSummary(await financeApi.summary(schoolId)); } finally { setBusy(false); }
  }, [schoolId, setSummary]);

  return { summary, qb: summary?.quickbooks ?? null, stripe: summary?.stripe ?? null, budget: summary?.budget ?? null, loading, busy, error, refresh, connect, disconnect, connectStripeKey };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 14" from YYYY-MM-DD. */
export const shortDay = (iso) => {
  if (!iso) return "";
  const [, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};

/** How long ago, in words. */
export const ago = (when) => {
  const min = Math.round((Date.now() - new Date(when).getTime()) / 60000);
  if (min < 2) return "just now";
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return new Date(when).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/** The part of the year's budget that falls in the months of the fiscal year that have started (a 12th a month). */
export const budgetToDate = (annual, qb) => {
  if (annual == null || !qb) return null;
  const started = qb.months.length || 1;
  return Math.round((annual * started) / 12);
};

/**
 * The year's cash outlook from QuickBooks: months so far are actual (money in and out, cash at month end), the rest of
 * the fiscal year is projected at the pace the adopted budget still has to go (or, without one, the pace so far). Same
 * shape as financeSample's cashOutlook, so the home card draws either.
 */
export function cashOutlookFromBooks(qb, budget) {
  const months = qb.months.map((m) => ({
    key: m.key, label: m.label, year: m.year, inflow: m.income, outflow: m.expenses, net: m.net,
    balance: m.cashEnd ?? qb.cash.total, actual: true, nextYear: false,
  }));
  // the month in progress counts as actual so far; the projection starts after it
  const left = Math.max(0, qb.fiscal.end - (months.length ? months[months.length - 1].key : qb.fiscal.start - 1));
  const soFar = (toDate) => (months.length ? toDate / months.length : 0);
  const pace = (annual, toDate) => (annual != null ? Math.max(0, (annual - toDate) / Math.max(1, left)) : soFar(toDate));
  const inPace = pace(budget?.income ?? null, qb.ytd.income);
  // Spending that has already passed the year's budget does not stop: the months left are projected at the pace so
  // far, and the card says the budget needs a look. Before, they were projected at zero, which showed a rosier
  // year end the more a school overspent. (Income past its budget still projects no more: the cautious reading.)
  const overBudget = budget?.expenses != null && left > 0 && qb.ytd.expenses >= budget.expenses;
  const outPace = overBudget ? soFar(qb.ytd.expenses) : pace(budget?.expenses ?? null, qb.ytd.expenses);
  let balance = qb.cash.total;
  const last = months.length ? months[months.length - 1].key : qb.fiscal.start - 1;
  for (let i = 1; i <= left; i++) {
    const key = last + i;
    const inflow = Math.round(inPace), outflow = Math.round(outPace);
    balance += inflow - outflow;
    months.push({ key, label: MONTHS[key % 12], year: Math.floor(key / 12), inflow, outflow, net: inflow - outflow, balance, actual: false, nextYear: false });
  }
  const sum = (k) => months.reduce((n, x) => n + x[k], 0);
  const low = months.reduce((a, b) => (b.balance < a.balance ? b : a), months[0] || { balance: 0, label: "", year: "" });
  return {
    year: qb.fiscal.label, endLabel: `${MONTHS[qb.fiscal.end % 12]} ${Math.floor(qb.fiscal.end / 12)}`, months, low,
    income: { budget: budget?.income ?? null, projected: Math.round(sum("inflow")), toDate: qb.ytd.income },
    expenses: { budget: budget?.expenses ?? null, projected: Math.round(sum("outflow")), toDate: qb.ytd.expenses },
    // set when the projection could not follow the budget, with the reason in words
    needsReview: overBudget
      ? `Spending so far (${Math.round(qb.ytd.expenses).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}) has passed the year's budget with ${left} month${left === 1 ? "" : "s"} to go, so the months left are projected at the pace so far. The budget needs a review.`
      : null,
  };
}
