// The board sees only this explicit aggregate projection. Never put a source
// snapshot, family, named employee, account name or editable draft in a report.
type Amount = number | null;
export type EnrollmentGroup = { label: string; students: number };
export interface BoardMonth {
  month: string; // YYYY-MM
  state: "actual" | "provisional" | "future";
  students: Amount;
  groups: EnrollmentGroup[];
  studentEarnings: Amount;
  income: Amount;
  expenses: Amount;
  net: Amount;
  cashEnd: Amount;
}
export interface BoardYear {
  students: Amount;
  groups: EnrollmentGroup[];
  studentEarnings: Amount;
  income: Amount;
  expenses: Amount;
  net: Amount;
  facilities: Amount;
  fundraising: Amount;
  fte: Amount;
  supportPct: Amount; // 0–100
}
export interface BoardReport {
  schoolName: string;
  period: string; // YYYY-MM
  through: string; // month end YYYY-MM-DD
  fiscalStart: string; // YYYY-MM-DD
  fiscalEnd: string;
  booksThrough: string | null; // date confirmed by the teacher
  refreshedAt: string | null; // QBO sync
  basis: string | null;
  months: BoardMonth[]; // full FY. Never fill actuals for future months
  original: BoardYear | null;
  ratified: BoardYear | null;
  revised: boolean;
  previous: BoardYear | null; // forecast in preceding shared report, same FY
  previousPeriod: string | null;
  forecast: BoardYear | null; // explicit teacher choice
  ytd: BoardYear; // through the selected period. Counts and FTE are point-in-time
  position: {
    cash: Amount; restricted: Amount; available: Amount; dailyCost: Amount;
    days: Amount; availableDays: Amount; receivables: Amount; payables: Amount;
    accountsPayable: Amount; creditCards: Amount; loans: Amount; nextPayment: Amount;
    nextDue: string | null; assets: Amount; liabilities: Amount; equity: Amount;
  };
  // Inputs to a dated teacher estimate. Never infer this from annual net.
  lowPoint: { amount: number; date: string } | null;
  coveragePct: Amount; // earned student income / expenses to date
  highlights: string[];
  caveats: string[];
  narrative: { context: string; actions: string; request: string; purpose: "update" | "advice" | "support" | "ratification" };
  reported: string[]; // labels of team-supplied estimates
}
export interface BoardSupport {
  overrides?: import("./financialInputs").FinancialInputs;
  originalId: string | null;
  ratifiedId: string | null;
  forecastId: string | null;
  checks: string[];
  sourceNotes: string[];
}
export interface BoardReportPreview {
  summary: BoardReport;
  supporting: BoardSupport;
  forecastChoices: {id: string; label: string; updatedAt: string}[];
  previewKey: string;
  blockers: string[];
}
