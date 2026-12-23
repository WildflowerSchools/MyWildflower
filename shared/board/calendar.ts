// The board's year: which meetings to hold and what each must decide, built from Wildflower's
// guidance in content.ts. Pure functions, so the web app, Claude's tools and the tests agree.

import { FIRST_FOUR, QUARTER_PLAN, YEAR1_CHECKINS, type PlanItem, type SourceKey } from "./content";

export interface BoardFacts {
  stage: "new" | "open";
  kind: "independent" | "charter";
  state: string | null;
  /** First school year the school was open, by the calendar year it started (2026 for 2026-27). */
  firstSchoolYear: number | null;
  /** 1 = January ... 12 = December. Most Wildflower schools start July 1. */
  fiscalYearStartMonth: number;
  noticeDays: number;
  hasAudit: boolean;
  hasLoans: boolean;
  /** Month (1..12) the school's insurance renews, if known. */
  insuranceRenewalMonth: number | null;
  openMeetings: boolean;
}

export interface PlannedMeeting { key: string; title: string; meetsOn: string; topic: string }
export interface PlannedItem {
  title: string; kind: PlanItem["kind"]; detail: string | null; source: SourceKey;
  dueOn: string; meetingKey: string | null;
}
export interface YearPlan { schoolYear: number; label: string; meetings: PlannedMeeting[]; items: PlannedItem[]; notes: string[] }

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDate = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};
export const addDays = (iso: string, days: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDate(y, m, d + days);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Calendar year and month of fiscal month n (1 = the first month of the year that starts in fyStartYear). */
export function fiscalMonth(fyStartYear: number, startMonth: number, n: number): { year: number; month: number } {
  const zero = startMonth - 1 + (n - 1);
  return { year: fyStartYear + Math.floor(zero / 12), month: (zero % 12) + 1 };
}

/** The third Thursday of a month: a default meeting day the board can move. */
export function thirdThursday(year: number, month: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 Sunday
  const firstThu = 1 + ((4 - first + 7) % 7);
  return isoDate(year, month, firstThu + 14);
}

export const schoolYearLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

/** When the Form 990 for the fiscal year that ended just before fyStartYear's year began is due. */
export function form990Due(fyStartYear: number, startMonth: number): string {
  // The year ended the day before fiscal month 1; due the 15th day of the fifth month after it ends.
  const { year, month } = fiscalMonth(fyStartYear, startMonth, 5);
  return isoDate(year, month, 15);
}

/**
 * Plan a school year: meetings with the decisions due at each, and the dated tasks between them.
 * Open schools meet quarterly (Board Handbook); Year 1 schools add the October check-in; new schools
 * start with the first four meetings in order. `dates` gives the board's own dates by meeting key, or null for a meeting
 * the board doesn't have, so that what must be decided lands on meetings that really happen.
 */
export function planYear(f: BoardFacts, fyStartYear: number, dates: Record<string, string | null> = {}): YearPlan {
  const sm = f.fiscalYearStartMonth;
  const notes: string[] = [];
  const meetings: PlannedMeeting[] = [];
  const items: PlannedItem[] = [];
  const meetingOn = (n: number) => { const { year, month } = fiscalMonth(fyStartYear, sm, n); return thirdThursday(year, month); };
  const add = (key: string, title: string, n: number, topic: string, list: PlanItem[]) => {
    const meetsOn = dates[key] ?? meetingOn(n);
    if (dates[key] !== null) meetings.push({ key, title, meetsOn, topic });
    for (const it of list) items.push({ title: it.title, kind: it.kind, detail: it.detail ?? null, source: it.source, dueOn: meetsOn, meetingKey: key });
  };

  const year1 = f.stage === "open" && f.firstSchoolYear === fyStartYear;
  if (f.stage === "new") {
    FIRST_FOUR.forEach((m, i) => add(`first${i + 1}`, `Board meeting ${i + 1}: ${m.topic.toLowerCase()}`, i + 1, m.topic, m.items));
    add("q3", "Quarterly board meeting", 9, QUARTER_PLAN[3].topic, QUARTER_PLAN[3].items);
    add("q4", "Quarterly board meeting", 12, QUARTER_PLAN[4].topic, QUARTER_PLAN[4].items);
    notes.push("New school: the first four meetings come first, in order, because later decisions depend on earlier ones.");
  } else {
    const q: [1 | 2 | 3 | 4, number][] = [[1, 3], [2, 6], [3, 9], [4, 12]];
    for (const [quarter, n] of q) add(`q${quarter}`, `Q${quarter} board meeting`, n, QUARTER_PLAN[quarter].topic, QUARTER_PLAN[quarter].items);
    if (year1) {
      for (const c of YEAR1_CHECKINS) {
        const key = c.month === 6 ? "q2" : c.month === 9 ? "q3" : "y1oct";
        const on = dates[key] ?? meetingOn(c.month);
        if (key === "y1oct" && dates[key] !== null) meetings.push({ key, title: "Year 1 check-in", meetsOn: on, topic: c.title });
        items.push({ title: c.title, kind: c.month === 9 ? "approval" : "review", detail: c.detail, source: "financeSupport", dueOn: on, meetingKey: key });
      }
      notes.push("Year 1: three finance check-ins (October, December and March for a July year), from Wildflower finance support.");
    }
  }
  meetings.sort((a, b) => a.meetsOn.localeCompare(b.meetsOn));

  // The Form 990 must be approved before it is filed. Put it on the last meeting at least a week before it is due.
  const due990 = form990Due(fyStartYear, sm);
  const before = meetings.filter((m) => m.meetsOn <= addDays(due990, -7)).pop();
  items.push({
    title: "Approve the Form 990", kind: "approval", source: "financeRoles", dueOn: before?.meetsOn ?? addDays(due990, -7), meetingKey: before?.key ?? null,
    detail: `Due ${due990}. The group exemption does not accept the 990-N, and three missed years in a row end tax-exempt status, so file even in a $0 year.`,
  });
  if (!before) notes.push(`No meeting falls before the Form 990 is due (${due990}): approve it at a special meeting or by written consent.`);

  if (f.hasAudit) {
    items.push({ title: "Select the auditor", kind: "approval", source: "financeRoles", dueOn: dates.q4 ?? meetingOn(12), meetingKey: meetings.find((m) => m.key === "q4")?.key ?? null, detail: null });
    const q2 = meetings.find((m) => m.key === "q2") ?? null;
    items.push({ title: "Review the audit and management letter", kind: "review", source: "financeRoles", dueOn: q2?.meetsOn ?? meetingOn(6), meetingKey: q2?.key ?? null, detail: null });
  }
  if (f.hasLoans) {
    for (const m of meetings) items.push({ title: "Loan reports and covenants", kind: "report", source: "financeRoles", dueOn: m.meetsOn, meetingKey: m.key, detail: "Review what is owed and what each loan agreement asks the school to report." });
  }
  if (f.insuranceRenewalMonth) {
    const n = ((f.insuranceRenewalMonth - sm + 12) % 12) + 1;
    const { year, month } = fiscalMonth(fyStartYear, sm, n);
    const renews = isoDate(year, month, 1);
    const m = meetings.filter((x) => x.meetsOn <= addDays(renews, -45)).pop() ?? null;
    items.push({ title: "Approve the insurance renewal", kind: "approval", source: "financeRoles", dueOn: m?.meetsOn ?? addDays(renews, -45), meetingKey: m?.key ?? null, detail: `Renews ${renews}. Insurance timelines have doubled and a lapse is expensive: start early.` });
  }

  // Between meetings: a board member reviews the bank statements, check register and payroll register each month.
  for (let n = 1; n <= 12; n++) {
    const { year, month } = fiscalMonth(fyStartYear, sm, n);
    items.push({ title: "Board review of bank statements, check register and payroll register", kind: "task", source: "financeRoles", dueOn: isoDate(year, month, 20), meetingKey: null, detail: "The treasurer or another board member signs off on last month's statements." });
  }
  if (f.kind === "charter" && (f.state ?? "").toUpperCase() === "MN") {
    for (let n = 1; n <= 12; n++) {
      const { year, month } = fiscalMonth(fyStartYear, sm, n);
      items.push({ title: "Send agenda, materials and minutes to the authorizer", kind: "task", source: "secretary", dueOn: isoDate(year, month, 28), meetingKey: null, detail: "Minnesota charters upload these to the authorizer monthly (Epicenter)." });
    }
    items.push({ title: "Check required charter board training", kind: "review", source: "charterTraining", dueOn: meetings[0]?.meetsOn ?? meetingOn(1), meetingKey: meetings[0]?.key ?? null, detail: null });
  }
  if (f.openMeetings) notes.push("Open meeting rules apply: post public notice of each meeting and keep minutes available to the public.");

  items.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  return { schoolYear: fyStartYear, label: schoolYearLabel(fyStartYear), meetings, items, notes };
}
