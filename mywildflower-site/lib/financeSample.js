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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The fiscal year around a date, for a year ending in fyEndMonth (1 to 12): its first month, its last, and how many
 * months of it have started. Months are counted as year * 12 + month index.
 */
export function fiscalYearAround(fyEndMonth, today = new Date()) {
  const now = today.getFullYear() * 12 + today.getMonth();
  const endIdx = fyEndMonth - 1;
  let end = today.getFullYear() * 12 + endIdx;
  if (end < now) end += 12;
  const start = end - 11;
  const endYear = Math.floor(end / 12), startYear = Math.floor(start / 12);
  return { start, end, now, monthOfYear: now - start + 1, label: startYear === endYear ? `${endYear}` : `${startYear}-${String(endYear % 100).padStart(2, "0")}` };
}

/**
 * Sample monthly cash flow and balance for the finance preview. The range runs from the start of this fiscal year to
 * its end, or, in its last three months, to the end of the next one (Matt, Dec 13 2026). Months before this one are
 * "actual"; the rest are projected. A school year's money comes in mostly September to June and goes out steadily.
 */
export function cashOutlook(fyEndMonth = 6, today = new Date()) {
  const fy = fiscalYearAround(fyEndMonth, today);
  const last = fy.monthOfYear > 9 ? fy.end + 12 : fy.end;
  const p = SAMPLE.projection;
  const inShape = (m) => (m === 6 || m === 7 ? 0.35 : m === 8 ? 1.6 : 1.04); // little tuition in July and August; deposits in September
  const outShape = (m) => (m === 6 || m === 7 ? 0.82 : 1.03);
  const inTotal = Array.from({ length: 12 }, (_, i) => inShape(i)).reduce((a, b) => a + b, 0);
  const outTotal = Array.from({ length: 12 }, (_, i) => outShape(i)).reduce((a, b) => a + b, 0);
  const months = [];
  let balance = 52000;
  for (let i = fy.start; i <= last; i++) {
    const m = i % 12;
    const grow = i > fy.end ? 1.03 : 1; // next year: 3% more each way
    const wobble = 1 + (((i * 7919) % 13) - 6) / 200; // small, steady month-to-month differences
    const inflow = Math.round((p.income.projected * grow * inShape(m)) / inTotal * wobble);
    const outflow = Math.round((p.expenses.projected * grow * outShape(m)) / outTotal / wobble);
    balance += inflow - outflow;
    months.push({ key: i, label: MONTHS[m], year: Math.floor(i / 12), inflow, outflow, net: inflow - outflow, balance, actual: i < fy.now, nextYear: i > fy.end });
  }
  const thisYear = months.filter((x) => !x.nextYear);
  const sum = (arr, k) => arr.reduce((n, x) => n + x[k], 0);
  const low = months.reduce((a, b) => (b.balance < a.balance ? b : a), months[0]);
  return {
    year: fy.label, endLabel: `${MONTHS[last % 12]} ${Math.floor(last / 12)}`, months, low,
    income: { budget: p.income.budget, projected: sum(thisYear, "inflow"), toDate: sum(thisYear.filter((x) => x.actual), "inflow") },
    expenses: { budget: p.expenses.budget, projected: sum(thisYear, "outflow"), toDate: sum(thisYear.filter((x) => x.actual), "outflow") },
  };
}

// More sample numbers, for the bills, loans, public funding and tuition collection previews (same made-up school).
export const MORE = {
  bills: [
    { id: "b1", vendor: "Landlord (Maple St LLC)", what: "Rent, January", due: "Dec 28", amount: 4800, status: "approve", from: "Recurring", account: "Rent" },
    { id: "b2", vendor: "Neighborhood Insurance Co.", what: "General liability, Q1", due: "Dec 20", amount: 1260, status: "approve", from: "Emailed to bills@", account: "Insurance" },
    { id: "b3", vendor: "Montessori materials supplier", what: "Practical life shelf restock", due: "Jan 5", amount: 640, status: "receipt", from: "Uploaded by a teacher", account: "Classroom materials" },
    { id: "b4", vendor: "City Water", what: "Water and sewer, November", due: "Dec 18", amount: 138.4, status: "scheduled", from: "Emailed to bills@", account: "Utilities", payOn: "Dec 17" },
    { id: "b5", vendor: "Wildflower Foundation", what: "Network fee, December", due: "Dec 31", amount: 580, status: "scheduled", from: "Recurring", account: "Wildflower network fee", payOn: "Dec 30" },
    { id: "b6", vendor: "Bookkeeping service", what: "November bookkeeping", due: "Dec 10", amount: 350, status: "paid", from: "Recurring", account: "Professional services", paidOn: "Dec 9" },
  ],
  loans: [
    { id: "l1", lender: "Wildflower loan fund", kind: "Start-up loan", original: 60000, balance: 41250, rate: 3.0, payment: 1080, next: "Jan 1", ends: "Aug 2030",
      reporting: [{ what: "Quarterly financials", due: "Jan 31", done: false }, { what: "Annual budget, board-approved", due: "Jul 31", done: true }],
      covenants: [{ what: "Cash on hand at least one month of expenses", ok: true }, { what: "A third of students qualify as low income", ok: true }] },
    { id: "l2", lender: "Community development bank", kind: "Equipment and build-out", original: 25000, balance: 18900, rate: 6.25, payment: 486, next: "Dec 20", ends: "Mar 2031",
      reporting: [{ what: "Annual tax return (Form 990)", due: "May 15", done: false }], covenants: [] },
  ],
  publicFunding: [
    { id: "p1", program: "Child care assistance (CCAP)", agency: "State child care subsidy office", children: 7, monthly: 4185, status: "Active",
      steps: [
        { what: "Attendance submitted for November", due: "Dec 5", done: true },
        { what: "Reimbursement for November", due: "about Dec 20", done: false, amount: 4185 },
        { what: "Two families' eligibility renews", due: "Jan 31", done: false },
      ] },
    { id: "p2", program: "State pre-K slots", agency: "Early learning office", children: 4, monthly: 2600, status: "Applying for next year",
      steps: [
        { what: "Provider application for 2027-28", due: "Feb 15", done: false },
        { what: "Classroom quality rating visit", due: "March", done: false },
      ] },
    { id: "p3", program: "Child and adult care food program", agency: "State nutrition program", children: 24, monthly: 610, status: "Active",
      steps: [
        { what: "Meal counts for November", due: "Dec 10", done: true },
        { what: "Annual site renewal", due: "Jun 30", done: false },
      ] },
  ],
  collections: {
    month: "December", billed: 34800, collected: 31320, autopay: 19, families: 24,
    byMonth: [
      { m: "Aug", billed: 34800, collected: 34800 }, { m: "Sep", billed: 34800, collected: 34800 }, { m: "Oct", billed: 34800, collected: 34075 },
      { m: "Nov", billed: 34800, collected: 34800 }, { m: "Dec", billed: 34800, collected: 31320 },
    ],
    late: [
      { family: "Family A", amount: 1450, days: 9, reminded: "Dec 8", plan: "10 payments" },
      { family: "Family B", amount: 725, days: 4, reminded: null, plan: "10 payments" },
      { family: "Family C", amount: 1305, days: 2, reminded: null, plan: "12 payments" },
    ],
    upcoming: [{ on: "Jan 1", what: "January tuition", amount: 34800, families: 24 }],
  },
};
