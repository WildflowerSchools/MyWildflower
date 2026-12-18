// A dated aggregate view. Never extrapolate missing months, annualize actuals,
// infer available cash from net income, or send raw source objects to a board.
import type { FinancialInputs, MonthFields } from "@shared/board/financialInputs";
import type { BoardMonth, BoardReport, BoardYear, BoardSupport, EnrollmentGroup } from "@shared/board/financialUpdate";
import type { BoardPlan, BoardSources } from "./boardSources";
import type { QboBoardMonth } from "./quickbooks";
import { fiscalYear } from "./quickbooks";

type Amount = number | null;
type Period = ReturnType<typeof fiscalYear>;
const round = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const sum = (ns: Amount[]) => ns.length && ns.every((n): n is number => n !== null) ? round(ns.reduce((a,b) => a+b, 0)) : null;
const pct = (value: Amount, total: Amount) => value != null && total != null && total > 0 ? round(value * 100 / total) : null;
export const endDate = (index: number) => new Date(Date.UTC(Math.floor(index / 12), index % 12 + 1, 0)).toISOString().slice(0,10);
const labels = { young: "Under 3", primary: "3–5", older: "6 and up" };
type Band = keyof typeof labels;
const bands = Object.keys(labels) as Band[];
function combine(entries: EnrollmentGroup[]): EnrollmentGroup[] {
  const totals = new Map<string,number>();
  for (const g of entries) totals.set(g.label, (totals.get(g.label) ?? 0) + g.students);
  return [...totals].map(([label, students]) => ({ label, students }));
}
function year(p: BoardPlan | null): BoardYear | null {
  if (!p) return null;
  const groups = combine(p.programs.map(g => ({
    label: g.ageGroup === "preschool" ? labels.primary : g.ageGroup === "schoolage" ? labels.older : labels.young,
    students: g.students,
  })));
  return { students: p.students, groups, studentEarnings: p.studentEarnings, income: p.income, expenses: p.expenses,
    net: p.net, facilities: p.lines.facilities, fundraising: p.fundraising, fte: p.fte, supportPct: p.supportPct };
}
interface Data {
  schoolName: string;
  fy: Period;
  defaultYear: boolean;
  today: string;
  sources: BoardSources;
  previous: {period: string; forecast: BoardYear} | null;
  history: QboBoardMonth[];
  refreshedAt: string | null;
  refreshFailed: boolean;
}

export function projectUpdate(input: FinancialInputs, data: Data) {
  const { schoolName, fy, sources, refreshedAt } = data;
  const { period, booksThrough = null } = input;
  const through = endDate(fy.now);
  const original = year(sources.original);
  const ratified = year(sources.ratified);
  const forecast = year(sources.forecast);
  const highlights: string[] = [], caveats: string[] = [], reported: string[] = [], blockers: string[] = [];
  const narrative = input.narrative ?? { context: "", actions: "", request: "", purpose: "update" as const };
  if (!booksThrough || booksThrough < through || booksThrough > data.today) blockers.push("Confirm the date the books were reconciled through.");
  if (!input.categoriesChecked) blockers.push("Check the figures and categories with your records.");
  if (narrative.purpose !== "update" && !narrative.request) blockers.push("Tell the board what you’re asking for.");
  if (input.forecastId && !forecast) blockers.push("Select an available forecast or leave it out.");
  if (Object.keys(input.months ?? {}).some(m => m > period || m < fy.startDate.slice(0,7))) blockers.push("Enter figures only for this fiscal year through the selected month.");
  if ((input.nextPayment == null) !== !input.nextDue || (input.nextDue && input.nextDue <= through)) blockers.push("Include both the next payment and a due date after month end.");
  if ((input.lowAmount == null) !== !input.lowDate || (input.lowDate && input.lowDate <= through)) blockers.push("Include both the expected cash low and its date after month end.");
  const history = new Map(data.history.filter(m => m.endDate.slice(0,7) === m.month).map(m => [m.endDate, m]));
  const actual = history.get(through);
  const balance = actual?.balanceBasis === "Accrual" ? actual : null;
  const monthlyLabels: Record<keyof MonthFields, string> = {
    students: "students", ...labels, studentEarnings: "student earnings", income: "income", expenses: "expenses", cashEnd: "cash",
  };
  const months: BoardMonth[] = Array.from({ length: 12 }, (_, i) => {
    const date = endDate(fy.start + i);
    const month = date.slice(0, 7);
    if (month > period) return { month, state: "future", groups: [], students: null, income: null, expenses: null,
      net: null, cashEnd: null, studentEarnings: null };
    const hist = history.get(date);
    const pl = hist?.basis === "Accrual" ? hist : null;
    const roster = sources.enrollment.find(r => r.month === month);
    const manual = input.months?.[month] ?? {};
    const entered = (Object.keys(manual) as (keyof MonthFields)[]).filter(k => manual[k] != null);
    if (entered.length) reported.push(`${month} · ${entered.map(k => monthlyLabels[k]).join(", ")}`);
    const split = bands.some(k => manual[k] != null);
    if (split && (bands.some(k => manual[k] == null) || manual.students != null)) {
      blockers.push(`For ${month}, enter one total or all three age counts, including zeros.`);
    }
    const groups = split ? bands.flatMap(k => manual[k] == null ? [] : [{ label: labels[k], students: manual[k]! }])
      : manual.students != null || roster?.students == null ? [] : combine(roster.ages.map(g => ({
        students: g.students, label: ["Under 1", "1–2"].includes(g.label) ? labels.young : g.label === "3–5" ? labels.primary :
          ["6–8", "9–11", "12 and older"].includes(g.label) ? labels.older : "Age unknown",
      })));
    const students = split ? sum(bands.map(k => manual[k] ?? null)) : manual.students ?? roster?.students ?? null;
    const income = manual.income ?? pl?.income ?? null;
    const expenses = manual.expenses ?? pl?.expenses ?? null;
    const net = income != null && expenses != null ? round(income - expenses) : null;
    if (pl?.net != null && net != null && Math.abs(net - pl.net) > 0.02) blockers.push(`${month} income less expenses differs from QuickBooks. Check the statement totals.`);
    return {
      month, students, groups, income, expenses, net, studentEarnings: manual.studentEarnings ?? pl?.studentEarnings ?? null,
      state: booksThrough && booksThrough >= date && booksThrough <= data.today && input.categoriesChecked ? "actual" : "provisional",
      cashEnd: manual.cashEnd ?? (hist?.balanceBasis === "Accrual" ? hist.cashEnd : null),
    };
  });
  const closed = months.filter(m => m.state !== "future");
  const last = closed[closed.length - 1];
  const currentManual = input.months?.[period];
  const overridden = currentManual?.students != null || bands.some(k => currentManual?.[k] != null);
  const roster = sources.enrollment.find(e => e.month === period);
  const totalCategory = (key: "fundraising" | "facilities") => sum(closed.map((_, i) => {
    const p = history.get(endDate(fy.start + i));
    return p?.basis === "Accrual" ? p[key] : null;
  }));
  const ytd: BoardYear = {
    students: last.students, groups: last.groups, supportPct: input.supportPct ?? (overridden ? null : roster?.supportPct ?? null),
    studentEarnings: sum(closed.map(m => m.studentEarnings)), income: sum(closed.map(m => m.income)),
    expenses: sum(closed.map(m => m.expenses)), net: sum(closed.map(m => m.net)),
    fte: input.fte ?? sources.actualFte, facilities: input.facilities ?? totalCategory("facilities"),
    fundraising: input.fundraising ?? totalCategory("fundraising"),
  };
  const cash = last.cashEnd;
  const restricted = input.restricted ?? null;
  const available = cash != null && restricted != null ? round(cash - restricted) : null;
  const daily = original?.expenses && original.expenses > 0 ? original.expenses / 365 : null;
  const days = (value: Amount) => daily != null && value != null ? round(value / daily) : null;
  const accountsPayable = input.accountsPayable ?? balance?.accountsPayable ?? null;
  const creditCards = input.creditCards ?? balance?.creditCards ?? null;
  const position = {
    cash, restricted, available, dailyCost: daily == null ? null : round(daily), days: days(cash), availableDays: days(available),
    receivables: input.receivables ?? balance?.receivables ?? null, accountsPayable, creditCards,
    payables: input.accountsPayable != null || input.creditCards != null ? sum([accountsPayable,creditCards]) : balance?.payables ?? null,
    loans: input.loans ?? balance?.loans ?? null, nextDue: input.nextDue ?? null, nextPayment: input.nextPayment ?? null,
    assets: balance?.assets ?? null, liabilities: balance?.liabilities ?? null, equity: balance?.equity ?? null,
  };
  const lowPoint = input.lowDate && input.lowAmount != null ? { date: input.lowDate, amount: input.lowAmount } : null;
  for (const [key, label] of Object.entries({
    restricted: "Restricted cash", loans: "Loan balance", nextPayment: "Next payment", lowAmount: "Expected cash low",
    accountsPayable: "Unpaid bills", creditCards: "Credit cards", receivables: "Uncollected invoices",
    fte: "Staffing", supportPct: "Tuition support", facilities: "Facilities", fundraising: "Fundraising",
  })) if (input[key as keyof FinancialInputs] != null) reported.push(label);

  if (cash == null || last.income == null || last.expenses == null) blockers.push("Add the closing bank balance, income and expenses for the selected month.");
  if (data.refreshFailed) caveats.push("The last QuickBooks read failed. Check the date on these figures.");
  if (data.defaultYear) caveats.push("The fiscal year uses a June end because the school’s year end is unavailable.");
  if (!daily) caveats.push("Days of cash need a positive original ratified expense budget for this year.");
  if (input.categoriesChecked && accountsPayable != null && creditCards == null && input.accountsPayable != null)
    caveats.push("Confirm the credit card balance to calculate total unpaid bills and cards.");
  if (restricted == null) caveats.push("Available cash is unknown until the team confirms how much is restricted.");
  if (ytd.net == null || ytd.studentEarnings == null || last.students == null) caveats.push("Some monthly figures are missing. Totals with gaps stay blank.");
  if (lowPoint && lowPoint.amount < 0) highlights.push(`The team projects a cash shortfall of ${money(-lowPoint.amount)} on ${lowPoint.date}. Check receipt and payment dates.`);
  if (available != null && available < 0) highlights.push(`Closing cash is ${money(-available)} below the amount reserved for restricted purposes.`);
  if (last.students != null && original?.students != null && last.students !== original.students) {
    const delta = last.students - original.students;
    highlights.push(`Enrollment is ${Math.abs(delta)} ${Math.abs(delta) === 1 ? "student" : "students"} ${delta < 0 ? "below" : "above"} the original plan.${delta < 0 && forecast?.students !== last.students ? " Does the forecast reflect the latest starts?" : ""}`);
  }
  const prior = closed.at(-2);
  if (prior && last.students != null && last.students === prior.students && last.studentEarnings != null &&
      prior.studentEarnings != null && last.studentEarnings < prior.studentEarnings) {
    highlights.push(`With enrollment unchanged, student earnings fell ${money(prior.studentEarnings - last.studentEarnings)} from last month. Check the calendar, tuition mix and funding timing.`);
  }
  if (forecast?.net != null && original?.net != null && forecast.net !== original.net) {
    highlights.push(`The forecast for full-year income less expenses is ${money(Math.abs(forecast.net - original.net))} ${forecast.net < original.net ? "below" : "above"} the original budget.`);
  }
  const summary: BoardReport = {
    schoolName, period, through, fiscalStart: fy.startDate, fiscalEnd: endDate(fy.end), booksThrough, refreshedAt,
    basis: closed.some(m => m.income != null || m.expenses != null || m.studentEarnings != null) ? "Accrual" : null, months, original, ratified, forecast,
    revised: !!(sources.ratified && sources.original && sources.ratified.id !== sources.original.id),
    previous: data.previous?.forecast ?? null, previousPeriod: data.previous?.period ?? null,
    ytd, position, lowPoint, coveragePct: pct(ytd.studentEarnings, ytd.expenses), highlights, caveats, reported, narrative,
  };
  const supporting: BoardSupport = {
    overrides: input,
    originalId: sources.original?.id ?? null, ratifiedId: sources.ratified?.id ?? null, forecastId: sources.forecast?.id ?? null,
    checks: [
      ...(booksThrough ? [`Team confirmed reconciliation through ${booksThrough}.`] : []),
      ...(input.categoriesChecked ? ["Team checked the enrollment and accrual figures, including student income categories."] : []),
    ],
    sourceNotes: [
      refreshedAt ? `QuickBooks read on ${refreshedAt.slice(0,10)}. Verify statement dates and account groupings.` : "No connected QuickBooks snapshot. Check figures against the bookkeeper’s statements.",
      "Compare bank and card statements, the payment register and payroll records for this period.",
      "Check the tuition mix, enrollment dates and per-pupil funding. Family details stay in the school’s tools.",
      ...(sources.forecast ? [`Forecast from the Planning draft updated ${sources.forecast.updatedAt.slice(0,10)}.`] : []),
    ],
  };
  return { summary, supporting, forecastChoices: sources.forecastChoices, blockers };
}
