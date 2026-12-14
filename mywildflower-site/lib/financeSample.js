// Sample numbers for the finance preview. Nothing here comes from QuickBooks, Stripe, Gusto or a bank: the
// finance pages are mockups until a school's QuickBooks is connected. The school is a made-up 24-child primary.
export const SAMPLE = {
  asOf: "Dec 12",
  cash: { total: 61240, accounts: [
    { name: "Operating checking", bank: "Bank feed via QuickBooks", balance: 48310 },
    { name: "Savings (reserve)", bank: "Bank feed via QuickBooks", balance: 12930 },
  ], monthsOfExpenses: 1.8 },
  month: { label: "December so far", income: 31880, expenses: 24410, budgetIncome: 36500, budgetExpenses: 34900 },
  tuition: { expected: 34800, collected: 31320, families: 24, late: [
    { family: "Family A", amount: 1450, days: 9 },
    { family: "Family B", amount: 725, days: 4 },
    { family: "Family C", amount: 1305, days: 2 },
  ], source: "Stripe" },
  deposits: [
    { date: "Dec 11", what: "Stripe payout (12 tuition payments)", amount: 17020, matched: "Tuition income" },
    { date: "Dec 9", what: "State child care assistance (CCAP)", amount: 4185, matched: "Public funding" },
    { date: "Dec 5", what: "Stripe payout (9 tuition payments)", amount: 10675, matched: "Tuition income" },
  ],
  payroll: { next: "Dec 15", amount: 14260, people: 5, source: "Gusto" },
  bills: [
    { due: "Dec 15", what: "Rent, January", amount: 4800 },
    { due: "Dec 20", what: "Insurance, quarterly", amount: 1260 },
    { due: "Dec 28", what: "Classroom materials order", amount: 640 },
  ],
  review: [
    { id: 1, date: "Dec 10", what: "AMAZON MKTPLACE PMTS", amount: -86.42, suggest: "Classroom supplies", why: "Past Amazon orders under $150 went to Classroom supplies", sure: "high" },
    { id: 2, date: "Dec 9", what: "TRADER JOE'S #512", amount: -54.18, suggest: "Food and snacks", why: "Grocery store on a school day; matches past snack runs", sure: "high" },
    { id: 3, date: "Dec 8", what: "ZELLE FROM J. RIVERA", amount: 300.0, suggest: "Donations", why: "A one-off payment from a person who is not a tuition family", sure: "medium" },
    { id: 4, date: "Dec 6", what: "HOME DEPOT 2231", amount: -212.77, suggest: "Repairs and maintenance", why: "Hardware store; nothing like it in the budget's supplies line", sure: "medium" },
    { id: 5, date: "Dec 4", what: "VENMO *CASH OUT", amount: -400.0, suggest: null, why: "Could be a reimbursement or a contractor. Ask the person who paid.", sure: "low" },
  ],
  // The school year's projection: the adopted budget against what the books and the rest of the year point to.
  projection: {
    year: "2026-27", through: "June 30",
    income: { budget: 471000, projected: 462400 },
    expenses: { budget: 455200, projected: 449900 },
    lowCash: { month: "August", amount: 18400 },
    cashByMonth: [
      { m: "Jan", cash: 58900 }, { m: "Feb", cash: 55100 }, { m: "Mar", cash: 52600 }, { m: "Apr", cash: 50200 },
      { m: "May", cash: 47300 }, { m: "Jun", cash: 41800 }, { m: "Jul", cash: 24500 }, { m: "Aug", cash: 18400 },
    ],
  },
  budget: [
    { line: "Tuition income", budget: 34800, actual: 31320, kind: "income" },
    { line: "Public funding (CCAP, pre-K)", budget: 4200, actual: 4185, kind: "income" },
    { line: "Donations and fundraising", budget: 500, actual: 375, kind: "income" },
    { line: "Salaries and payroll taxes", budget: 26900, actual: 14260, kind: "expense" },
    { line: "Rent and utilities", budget: 5300, actual: 5180, kind: "expense" },
    { line: "Classroom materials", budget: 900, actual: 1045, kind: "expense" },
    { line: "Food and snacks", budget: 450, actual: 312, kind: "expense" },
    { line: "Insurance", budget: 420, actual: 0, kind: "expense" },
    { line: "Wildflower network fee", budget: 580, actual: 580, kind: "expense" },
    { line: "Professional services (bookkeeping)", budget: 350, actual: 350, kind: "expense" },
  ],
  close: [
    { step: "Every bank and card transaction has a category", owner: "You, with Claude", status: "5 left", done: false },
    { step: "Tuition in Stripe matches deposits in the bank", owner: "Automatic", status: "Matched", done: true },
    { step: "Payroll from Gusto is recorded", owner: "Automatic", status: "Recorded", done: true },
    { step: "Receipts attached for spending over $75", owner: "You", status: "2 missing", done: false },
    { step: "Bank and savings reconciled to statements", owner: "Wildflower bookkeeper", status: "Waiting for month end", done: false },
    { step: "Monthly report to your board", owner: "Made for you", status: "Draft ready Jan 5", done: false },
  ],
};
export const money = (n, cents = false) =>
  (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
