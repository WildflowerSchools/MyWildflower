// Read only. The same aggregate snapshot is presented in Finance and to meeting participants.
import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { BoardMonth, BoardReport, BoardYear, EnrollmentGroup } from "@shared/board/financialUpdate";
import "./FinancialReport.css";

type Amount = number | null | undefined;
const known = (n: Amount): n is number => n != null && Number.isFinite(n);
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const precise = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const status = { actual: "Actual", provisional: "Provisional", future: "Future" };
const purpose = { update: "For information", advice: "Advice requested", support: "Support requested", ratification: "For ratification" };

function date(iso: string | null, short = false) {
  if (!iso) return "Unverified";
  const monthOnly = iso.length === 7;
  const d = new Date(monthOnly ? iso + "-01" : iso);
  if (Number.isNaN(d.valueOf())) return "Unverified";
  return d.toLocaleDateString("en-US", {
    month: monthOnly && !short ? "long" : "short", year: "numeric", day: monthOnly ? undefined : "numeric", timeZone: "UTC",
  });
}

const missing = <span className="fr-sub"><span aria-hidden="true">—</span><span className="sr-only">Unverified</span></span>;
const future = <span className="sr-only">Future month</span>;
const number = (n: Amount) => known(n) ? decimal.format(n) : missing;
const percent = (n: Amount) => known(n) ? decimal.format(n) + "%" : missing;
const cash = (n: Amount) => known(n) ? <span className={n < 0 ? "fr-negative" : undefined}>{(n !== 0 && Math.abs(n) < 1 ? precise : dollars).format(n)}</span> : missing;
const days = (n: Amount) => known(n) ? `${decimal.format(n)} ${n === 1 ? "day" : "days"}` : missing;

function Detail({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return <section className="border-t border-[#dce7e5]">
    <h3><button type="button" className="fr-toggle" aria-expanded={show} aria-controls={id} onClick={() => setShow(!show)}>
      {label}<ChevronDown className="h-5 w-5 shrink-0" aria-hidden="true" />
    </button></h3>
    <div id={id} className={show ? "space-y-4 pb-5" : "fr-closed space-y-4 pb-5"}>{children}</div>
  </section>;
}

type Row = { name: ReactNode; values: ReactNode[]; total?: boolean };
function Table({ title, columns, rows }: { title: string; columns: ReactNode[]; rows: Row[] }) {
  return <div className="fr-scroll" role="region" tabIndex={0} aria-label={title}>
    <table>
      <caption className="sr-only">{title}</caption>
      <thead><tr>{columns.map((name, i) => <th scope="col" key={i}>{name}</th>)}</tr></thead>
      <tbody>{rows.map(({ name, values, total }, i) =>
        <tr key={i} className={total ? "fr-total" : undefined}>
          <th scope="row">{name}</th>{values.map((cell, j) => <td key={j}>{cell}</td>)}
        </tr>)}</tbody>
    </table>
  </div>;
}

function Metric({ label, value, note }: { label: string; value: ReactNode; note: ReactNode }) {
  return <div>
    <dt>{label}</dt>
    <dd className="fr-value">{value}</dd>
    <dd className="fr-sub">{note}</dd>
  </div>;
}

function Context({ report: r }: { report: BoardReport }) {
  const n = r.narrative;
  const items = [
    ["What the team is seeing", n.context],
    ["What the team is doing", n.actions],
    [n.purpose === "ratification" ? "What the team asks the board to ratify" : "What the team asks of the board", n.request],
  ].filter(([, text]) => text?.trim());
  return <div className="space-y-3">
    {r.highlights.length > 0 && <section>
      <h3>What stands out</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 marker:text-[#007E77]">{r.highlights.map((line, i) => <li key={i}>{line}</li>)}</ul>
    </section>}
    {items.length > 0 && <div className="space-y-3 rounded-r-lg border-l-[3px] border-[#007E77] bg-[#f1f8f7] px-4 py-3">
      {items.map(([title, body]) => <div key={title}><h4>{title}</h4><p className="whitespace-pre-line">{body}</p></div>)}
    </div>}
    {r.caveats.length > 0 && <section className="rounded-lg border border-[#efdbac] bg-[#fffbef] p-3 text-[#644918]">
      <h4>What still needs checking</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5">{r.caveats.map((line, i) => <li key={i}>{line}</li>)}</ul>
    </section>}
  </div>;
}

function MonthHeading({ month }: { month: BoardMonth }) {
  return <><time dateTime={month.month}>{date(month.month, true)}</time><span className="block font-normal">{status[month.state]}</span></>;
}

// Keep unknown age groups distinct from confirmed zero enrollment. Only compare matching labels.
function groupTotal(groups: EnrollmentGroup[], label: string): Amount {
  const matches = groups.filter(g => g.label === label);
  if (!matches.length || matches.some(g => !known(g.students))) return null;
  return matches.reduce((sum, g) => sum + g.students, 0);
}

function Enrollment({ report: r }: { report: BoardReport }) {
  const months = r.months.filter(m => m.month <= r.period && m.state !== "future").slice(-2);
  const original = r.original;
  const all = [...new Set([...(original?.groups ?? []), ...months.flatMap(m => m.groups)].map(g => g.label))];
  const currentIndex = months.findIndex(m => m.month === r.period);
  const row = (label?: string): Row => {
    const plan = label == null ? original?.students : groupTotal(original?.groups ?? [], label);
    const values = months.map(m => label == null ? m.students : groupTotal(m.groups, label));
    const count = values[currentIndex];
    const change = known(count) && known(plan) ? count - plan : null;
    return {
      name: label ?? "All students", total: label == null,
      values: [number(plan), ...values.map(number), known(change) ? (change > 0 ? "+" : "") + decimal.format(change) : missing],
    };
  };
  return <section>
    <h3>Enrollment by age group</h3>
    <p className="fr-sub mt-1">The last column compares {date(r.period)} with the original budget. Each month uses the same target.</p>
    <Table title="Recent enrollment against the original budget"
      columns={["Age group", "Original budget", ...months.map(m => <time key={m.month} dateTime={m.month}>{date(m.month, true)}</time>), "vs. budget"]}
      rows={[...all.map(row), row()]} />
    <p className="fr-sub mt-2">{all.length
      ? "Ages through 2, 3–5 and 6+ are approximate. Program targets may differ from age-based or school-reported counts."
      : "A breakdown by age is unavailable for this period."}</p>
  </section>;
}

function Monthly({ report: r }: { report: BoardReport }) {
  const { original, months } = r;
  const groups = [...new Set([...(original?.groups ?? []), ...months.filter(m => m.state !== "future").flatMap(m => m.groups)].map(g => g.label))];
  // Split many age groups into readable tables on paper as well as on a phone.
  const sets: string[][] = [];
  for (let i = 0; i < groups.length || i === 0; i += 4) sets.push(groups.slice(i, i + 4));
  return <>
    <p className="fr-sub">Future months are blank. A dash means a number is unverified. Monthly totals use the original enrollment target throughout the year.</p>
    {sets.map((labels, i) => <Table key={i} title={`Monthly enrollment and original targets ${i + 1}`}
      columns={["Enrollment", ...labels, "All students"]}
      rows={[
        { name: "Original budget", values: [...labels.map(label => number(groupTotal(original?.groups ?? [], label))), number(original?.students)], total: true },
        ...months.map(m => ({
          name: <MonthHeading month={m} />,
          values: m.state === "future" ? [...labels, ""].map(() => future) : [...labels.map(label => number(groupTotal(m.groups, label))), number(m.students)],
        })),
      ]} />)}
    <h4>Monthly income, expenses and cash</h4>
    <Table title="Financial results by month"
      columns={["Month", "Earned from students", "Total income", "Expenses", "Income less expenses", "Cash at month end"]}
      rows={months.map(m => ({
        name: <MonthHeading month={m} />,
        values: m.state === "future" ? Array(5).fill(future) : [m.studentEarnings, m.income, m.expenses, m.net, m.cashEnd].map(cash),
        total: m.month === r.period,
      }))} />
  </>;
}

function Outlook({ report: r }: { report: BoardReport }) {
  const versions = [
    { name: "Year to date", data: r.ytd },
    { name: "Original budget", data: r.original },
    ...(r.revised ? [{ name: "Latest ratified budget", data: r.ratified }] : []),
    ...(r.previous ? [{ name: r.previousPeriod ? `Forecast in ${date(r.previousPeriod, true)}` : "Previous forecast", data: r.previous }] : []),
    { name: "Current forecast", data: r.forecast },
  ];
  const row = (name: string, field: Exclude<keyof BoardYear, "groups">, display: (n: Amount) => ReactNode = cash, total = false): Row =>
    ({ name, values: versions.map(v => display(v.data?.[field])), total });
  return <>
    <p className="fr-sub">Year to date covers {date(r.fiscalStart)} through {date(r.through)}. Budgets and forecasts cover the full year. The original budget stays fixed.</p>
    {!r.forecast && <p>The team has not provided a full-year forecast for this report.</p>}
    <Table title="Income statement with full-year budgets and forecasts" columns={["Measure", ...versions.map(v => v.name)]} rows={[
      row("Students", "students", number), row("Earned from students", "studentEarnings"),
      row("Fundraising", "fundraising"), row("Total income", "income", cash, true),
      row("Facilities", "facilities"), row("Total expenses", "expenses", cash, true),
      row("Income less expenses", "net", cash, true), row("Full-time equivalents", "fte", number),
      row("Tuition support", "supportPct", percent),
    ]} />
    <p className="fr-sub">Fundraising in Planning may include expected grants. Facilities are part of expenses. The forecast leaves the ratified budget intact.</p>
  </>;
}

function Position({ report: r }: { report: BoardReport }) {
  const p = r.position;
  return <>
    <p className="fr-sub">What the school owns and owes on {date(r.through)}. Items within each group are included in the total when recorded.</p>
    <Table title="Statement of financial position" columns={["Assets and obligations", "Amount"]} rows={[
      { name: "Cash in the bank", values: [cash(p.cash)] },
      { name: "Money owed to the school", values: [cash(p.receivables)] },
      { name: "Total assets", values: [cash(p.assets)], total: true },
      { name: "Unpaid bills", values: [cash(p.accountsPayable)] },
      { name: "Credit card balances", values: [cash(p.creditCards)] },
      { name: "Outstanding loans", values: [cash(p.loans)] },
      { name: "Total liabilities", values: [cash(p.liabilities)], total: true },
      { name: "Net assets", values: [cash(p.equity)], total: true },
    ]} />
    <p>Payables · {cash(p.payables)}<br />Next loan payment · {cash(p.nextPayment)} · {date(p.nextDue)}</p>
    <h4>How long current cash could last</h4>
    <Table title="Cash available for operations" columns={["Cash", "Amount", "Days of expenses"]} rows={[
      { name: "Bank balance", values: [cash(p.cash), days(p.days)] },
      { name: "Restricted for specific purposes", values: [cash(p.restricted), ""] },
      { name: "Available for general use", values: [cash(p.available), days(p.availableDays)], total: true },
    ]} />
    <p className="fr-sub">{known(r.original?.expenses) && known(p.dailyCost)
      ? <>The original annual expense budget of {cash(r.original?.expenses)} divided by 365 gives about {cash(p.dailyCost)} per day. </>
      : "One day’s operating cost is the original annual expense budget divided by 365. "}
      Dividing cash by this daily cost estimates days of coverage. Payment dates and reimbursement delays can change the picture.</p>
  </>;
}

function Sources({ report: r }: { report: BoardReport }) {
  return <div className="space-y-3">
    <p>Amounts are rounded to whole dollars unless smaller than $1. Totals use the underlying figures.</p>
    <p>Fiscal year · {date(r.fiscalStart)} – {date(r.fiscalEnd)}. Results cover the year through {date(r.through)}. Enrollment and staffing describe the end of the reporting period.</p>
    <p>Books confirmed through · {date(r.booksThrough)}<br />QuickBooks refreshed · {date(r.refreshedAt)}<br />Accounting basis · {r.basis || "Unverified"}</p>
    <p>Provisional figures may change as the books are completed. A dash means the figure is unverified. A zero is a reported amount.</p>
    <p>Student earnings include tuition, care fees and public funding earned for educating children. They exclude gifts, teacher grants and reimbursements. Coverage compares student earnings with expenses in the same period.</p>
    <p>Fundraising in QuickBooks reflects identified gifts. Planning figures may also include expected grants.</p>
    <p>Tuition support counts students with any tuition discount or voucher. Families’ incomes cannot be inferred from it. Staffing combines full and part-time positions into full-time equivalents.</p>
    {r.reported.length > 0 && <p><strong>Figures supplied by the school team</strong><br />{r.reported.join(" · ")}</p>}
  </div>;
}

export function FinancialReport({ report: r }: { report: BoardReport }) {
  const current = r.months.find(m => m.month === r.period);
  const actual = current?.state !== "future" ? current : null;
  const y = r.ytd;
  const p = r.position;
  return <article className="wf-financial-report space-y-5 rounded-xl border border-[#EAEAEA] bg-white p-4 shadow-sm sm:p-6 print:border-none print:p-0 print:shadow-none" aria-label={`${r.schoolName} financial update for ${date(r.period)}`}>
    <header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="fr-eyebrow">Financial update · {date(r.period)}</p>
        <span className="rounded-full bg-[#e0f4f3] px-3 py-1 text-xs font-semibold text-[#005651]">{purpose[r.narrative.purpose]}</span>
      </div>
      <h2 className="mt-2">{r.schoolName}</h2>
      <p className="fr-sub mt-1">Fiscal year {date(r.fiscalStart)} – {date(r.fiscalEnd)} · Through {date(r.through)} · <strong>{current ? status[current.state] : "Unverified"}</strong></p>
    </header>
    <Context report={r} />
    <dl className="fr-metrics">
      <Metric label="Enrolled students" value={number(y.students)} note={<>Original budget · {number(r.original?.students)}</>} />
      <Metric label="Student earnings to date" value={cash(y.studentEarnings)}
        note={<>{known(r.coveragePct) ? <>{percent(r.coveragePct)} of expenses so far</> : "Expense coverage unverified"}<br />
          Original full-year budget · {cash(r.original?.studentEarnings)}</>} />
      <Metric label="Cash available" value={cash(p.available)} note={<>Bank balance · {cash(p.cash)}</>} />
      <Metric label="Days of available cash" value={days(p.availableDays)} note={<>Before restrictions · {days(p.days)}</>} />
    </dl>
    <Enrollment report={r} />
    <section>
      <h3>Income and expenses</h3>
      <Table title="Month and fiscal year to date" columns={["Results", date(r.period, true), "Year to date", "Full-year forecast"]} rows={[
        { name: "Earned from students", values: [actual?.studentEarnings, y.studentEarnings, r.forecast?.studentEarnings].map(cash) },
        { name: "Total income", values: [actual?.income, y.income, r.forecast?.income].map(cash) },
        { name: "Expenses", values: [actual?.expenses, y.expenses, r.forecast?.expenses].map(cash) },
        { name: "Income less expenses", values: [actual?.net, y.net, r.forecast?.net].map(cash), total: true },
      ]} />
      <p className="mt-3 text-sm">Uncollected invoices <strong>{cash(p.receivables)}</strong> · Bills and cards <strong>{cash(p.payables)}</strong> · Loan balance <strong>{cash(p.loans)}</strong>{p.nextDue && <> · Next payment <strong>{cash(p.nextPayment)}</strong> on {date(p.nextDue)}</>}</p>
      {r.lowPoint && <p className="mt-2">The team expects cash to be lowest on {date(r.lowPoint.date)} at <strong>{cash(r.lowPoint.amount)}</strong>.</p>}
    </section>
    <dl className="fr-metrics">
      <Metric label="Fundraising to date" value={cash(y.fundraising)} note={<>Full-year budget · {cash(r.original?.fundraising)}</>} />
      <Metric label="Facilities to date" value={cash(y.facilities)} note={<>Full-year budget · {cash(r.original?.facilities)}</>} />
      <Metric label="Staffing" value={number(y.fte)} note={<>Full-time equivalents · {number(r.original?.fte)} planned</>} />
      <Metric label="Tuition support" value={percent(y.supportPct)} note={<>Discount or voucher · {percent(r.original?.supportPct)} planned</>} />
    </dl>
    <p className="fr-sub">{r.booksThrough ? `Books confirmed through ${date(r.booksThrough)}` : "Bookkeeping dates unverified"} · A dash means unverified.</p>
    <div className="fr-details">
      <Detail label="Income statement, budgets and forecasts"><Outlook report={r} /></Detail>
      <Detail label="Balance sheet and cash coverage"><Position report={r} /></Detail>
      <Detail label="Enrollment and finances by month"><Monthly report={r} /></Detail>
      <Detail label="Sources and definitions"><Sources report={r} /></Detail>
    </div>
  </article>;
}
