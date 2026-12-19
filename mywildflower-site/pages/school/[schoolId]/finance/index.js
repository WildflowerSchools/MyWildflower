// Finance overview: cash, this month against the budget, what needs the school's eye, deposits and bills. With the
// school's QuickBooks connected these are its own numbers; tuition (Stripe) and payroll (Gusto) say they aren't
// connected yet. Only preview sample numbers when there is no working facility plan or QuickBooks data.
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip } from "@mui/material";
import { Typography, Link, Button } from "@ui";
import FinanceFrame, { Panel, Bar, Row, Loading } from "@components/finance/FinanceFrame";
import { SAMPLE as S, money } from "@lib/financeSample";
import { useFinance, shortDay, budgetToDate, cashOutlookFromBooks } from "@lib/finance";
import FacilityOutlook, { useFacilityOutlook } from "@components/finance/FacilityOutlook";

const grid = (cols) => ({ display: "grid", gridTemplateColumns: { xs: "1fr", md: `repeat(${cols}, minmax(0,1fr))` }, gap: 2 });
const NotYet = ({ what, where }) => (
  <Typography variant="bodySmall" lightened>{what} will show here once {where} is connected. Until then, nothing here is made up.</Typography>
);

function FromBooks({ qb, st, gu, budget, base, withPlan }) {
  // Project the existing books on their own. Adding the lease to a budget
  // that may already contain it would count rent twice.
  const outlook = withPlan ? cashOutlookFromBooks(qb, budget) : null;
  const low = outlook?.months.filter(m => !m.actual).reduce((a, b) => !a || b.balance < a.balance ? b : a, null);
  const monthBudget = (annual) => (annual == null ? null : Math.round(annual / 12));
  const late = qb.unpaidInvoices.filter((i) => i.daysLate > 0);
  const overdueBills = qb.bills.filter((b) => b.overdue);
  const monthlyOut = qb.months.length ? qb.ytd.expenses / qb.months.length : 0;
  const incomeToDate = budgetToDate(budget?.income, qb);
  return (
    <>
      <Box sx={grid(3)}>
        <Panel title="Cash today">
          <Typography variant="h2">{money(qb.cash.total)}</Typography>
          <Typography variant="bodySmall" lightened>
            {monthlyOut > 0 ? `About ${(qb.cash.total / monthlyOut).toFixed(1)} months of expenses · ` : ""}as of {shortDay(qb.asOf)}
          </Typography>
          {qb.cash.accounts.map((a) => <Row key={a.id} left={a.name} right={money(a.balance)} />)}
          {low && <Row left="Lowest projected month-end" right={money(low.balance)} sub={`${low.label} ${low.year} · Existing forecast through ${outlook.endLabel}`} />}
          {outlook?.needsReview && <Typography variant="bodySmall" warning>{outlook.needsReview}</Typography>}
        </Panel>
        <Panel title={qb.month.label}>
          <Typography variant="bodySmall">Money in {money(qb.month.income)}{budget ? ` of ${money(monthBudget(budget.income))} a month budgeted` : ""}</Typography>
          <Bar value={qb.month.income} max={budget ? monthBudget(budget.income) : Math.max(qb.month.income, qb.month.expenses)} />
          <Box sx={{ height: 12 }} />
          <Typography variant="bodySmall">Money out {money(qb.month.expenses)}{budget ? ` of ${money(monthBudget(budget.expenses))} a month budgeted` : ""}</Typography>
          <Bar value={qb.month.expenses} max={budget ? monthBudget(budget.expenses) : Math.max(qb.month.income, qb.month.expenses)} color="#F2A541" />
          <Typography variant="bodySmall" lightened style={{ marginTop: 8 }}>
            Year so far: {money(qb.ytd.income)} in{incomeToDate != null ? ` (budget to date ${money(incomeToDate)})` : ""}, {money(qb.ytd.expenses)} out.
          </Typography>
          <Box sx={{ mt: 1 }}><Link href={`${base}/budget`}><Typography variant="bodySmall">See it line by line</Typography></Link></Box>
        </Panel>
        <Panel title="Needs you">
          <Row left="Transactions without a category" sub="In QuickBooks' uncategorized accounts" right={<Chip size="small" color={qb.uncategorized.length ? "warning" : "success"} label={qb.uncategorized.length} />} />
          <Row left="Overdue invoices" sub={`${late.length} unpaid past their due date`} right={money(late.reduce((n, i) => n + i.amount, 0))} />
          <Row left="Overdue bills" sub={`${overdueBills.length} bills`} right={money(overdueBills.reduce((n, b) => n + b.amount, 0))} />
          <Box sx={{ mt: 1.5 }}>
            <Button variant="contained" size="small" onClick={() => window.location.assign(`${base}/review`)}>See what to categorize</Button>
          </Box>
        </Panel>
      </Box>
      <Box sx={grid(2)}>
        <Panel title="Tuition this month" action={<Link href={`${base}/tuition?view=collections`}><Typography variant="bodySmall">From Stripe</Typography></Link>}>
          {st ? (
            <>
              <Typography variant="bodyRegular">{money(st.month.collected)} collected in {st.month.payments} payments</Typography>
              {st.failed.length ? <Row left="Failed payments, last 45 days" sub={st.failed.slice(0, 3).map((f) => f.who).join(", ")} right={money(st.failed.reduce((n, f) => n + f.amount, 0))} /> : null}
              {st.payouts[0] ? <Row left="Latest payout to the bank" sub={shortDay(st.payouts[0].arrives)} right={money(st.payouts[0].amount)} /> : null}
            </>
          ) : <NotYet what="Tuition charged and collected" where="Stripe (Tuition, Set-up)" />}
          {late.length ? (
            <Box sx={{ mt: 1.5 }}>
              <Typography variant="bodySmall" bold>Unpaid invoices in QuickBooks</Typography>
              {late.slice(0, 5).map((i) => <Row key={i.id} left={i.customer} sub={`${i.daysLate} days late${i.number ? ` · invoice ${i.number}` : ""}`} right={money(i.amount)} />)}
            </Box>
          ) : null}
        </Panel>
        <Panel title="Recent deposits" action={<Typography variant="bodySmall" lightened>QuickBooks</Typography>}>
          {qb.deposits.length ? qb.deposits.map((d) => <Row key={d.id} left={d.what} sub={shortDay(d.date)} right={money(d.amount)} />)
            : <Typography variant="bodySmall" lightened>No deposits recorded yet.</Typography>}
        </Panel>
        <Panel title="Payroll" action={<Typography variant="bodySmall" lightened>From Gusto</Typography>}>
          {gu ? (
            <>
              {gu.next ? <Row left={`Next payday ${shortDay(gu.next.checkDate)}`} sub={gu.next.deadline ? `Run it by ${shortDay(gu.next.deadline)}` : null} /> : <Row left="No payroll scheduled yet" />}
              {gu.payrolls.length ? <Row left={`Last payday ${shortDay(gu.payrolls[gu.payrolls.length - 1].checkDate)}`} sub={gu.payrolls[gu.payrolls.length - 1].companyDebit === undefined ? "Prior snapshot · refresh for cost details" : "Estimated pay, employer taxes and benefits"} right={money(gu.payrolls[gu.payrolls.length - 1].cost)} /> : null}
              {gu.payrolls.length > 0 && gu.payrolls[gu.payrolls.length - 1].companyDebit != null ? <Row left="Last payroll bank debit" right={money(gu.payrolls[gu.payrolls.length - 1].companyDebit)} /> : null}
              <Row left={gu.payrolls.length && gu.payrolls[0].companyDebit === undefined ? "This fiscal year" : "Estimated fiscal year cost to date"} sub={`${gu.payrolls.length} payrolls`} right={money(gu.ytd.cost)} />
            </>
          ) : <NotYet what="The next payday and what payroll costs" where="Gusto (School settings, Staff and payroll)" />}
        </Panel>
        <Panel title="Bills to pay" action={<Link href={`${base}/bills`}><Typography variant="bodySmall">All bills</Typography></Link>}>
          {qb.bills.length ? qb.bills.slice(0, 5).map((b) => <Row key={b.id} left={`${b.vendor}: ${b.what}`} sub={b.due ? `${b.overdue ? "Was due" : "Due"} ${shortDay(b.due)}` : "No due date"} right={money(b.amount)} />)
            : <Typography variant="bodySmall" lightened>No unpaid bills in QuickBooks.</Typography>}
        </Panel>
      </Box>
    </>
  );
}

export default function FinanceHome() {
  const { schoolId } = useRouter().query;
  // A school switch must clear both asynchronous reads before rendering.
  return <Overview schoolId={schoolId} key={schoolId} />;
}

function Overview({ schoolId }) {
  const base = `/school/${schoolId}/finance`;
  const fin = useFinance(schoolId);
  const plan = useFacilityOutlook(fin.summary ? schoolId : null);
  if (fin.error && !fin.summary) return <FinanceFrame tab="/" sample={false} note={fin.error} />;
  if (fin.loading || (!fin.qb && !plan)) return <FinanceFrame tab="/" sample={false}><Loading /></FinanceFrame>;
  if (fin.qb || plan?.draft || plan?.unavailable || fin.summary?.connections?.quickbooks?.connection) return (
    <FinanceFrame tab="/" fin={fin} sample={false}>
      {plan?.draft && <FacilityOutlook schoolId={schoolId} draft={plan.draft} fiveYear={plan.fiveYear} />}
      {plan?.unavailable && <Typography variant="bodySmall" lightened>Couldn’t load the working plan. Refresh to try again.</Typography>}
      {fin.qb && <FromBooks qb={fin.qb} st={fin.stripe} gu={fin.summary?.gusto} budget={fin.budget} base={base} withPlan={!!plan?.draft} />}
    </FinanceFrame>
  );
  const lateTotal = S.tuition.late.reduce((n, l) => n + l.amount, 0);
  return (
    <FinanceFrame tab="/" fin={fin}>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title="Cash today">
          <Typography variant="h2">{money(S.cash.total)}</Typography>
          <Typography variant="bodySmall" lightened>
            About {S.cash.monthsOfExpenses} months of expenses · as of {S.asOf}
          </Typography>
          {S.cash.accounts.map((a) => (
            <Row key={a.name} left={a.name} sub={a.bank} right={money(a.balance)} />
          ))}
        </Panel>
        <Panel title={S.month.label}>
          <Typography variant="bodySmall">Money in {money(S.month.income)} of {money(S.month.budgetIncome)} budgeted</Typography>
          <Bar value={S.month.income} max={S.month.budgetIncome} />
          <Box sx={{ height: 12 }} />
          <Typography variant="bodySmall">Money out {money(S.month.expenses)} of {money(S.month.budgetExpenses)} budgeted</Typography>
          <Bar value={S.month.expenses} max={S.month.budgetExpenses} color="#F2A541" />
          <Box sx={{ mt: 2 }}>
            <Link href={`${base}/budget`}>
              <Typography variant="bodySmall">See the budget, line by line</Typography>
            </Link>
          </Box>
        </Panel>
        <Panel title="Needs you">
          <Row left="Transactions to check" sub="Claude suggested a category for each" right={<Chip size="small" color="warning" label={S.review.length} />} />
          <Row left="Late tuition" sub={`${S.tuition.late.length} families`} right={money(lateTotal)} />
          <Row left="Receipts missing" sub="Spending over $75" right={<Chip size="small" label="2" />} />
          <Box sx={{ mt: 1.5 }}>
            <Button variant="contained" size="small" onClick={() => window.location.assign(`${base}/review`)}>
              Review with Claude
            </Button>
          </Box>
        </Panel>
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title="Tuition this month" action={<Typography variant="bodySmall" lightened>from {S.tuition.source}</Typography>}>
          <Typography variant="bodyRegular">
            {money(S.tuition.collected)} collected of {money(S.tuition.expected)} from {S.tuition.families} families
          </Typography>
          <Bar value={S.tuition.collected} max={S.tuition.expected} />
          <Box sx={{ mt: 1.5 }}>
            {S.tuition.late.map((l) => (
              <Row key={l.family} left={l.family} sub={`${l.days} days late`} right={money(l.amount)} />
            ))}
          </Box>
          <Typography variant="bodySmall" lightened>
            Send a friendly reminder from the family's page; Stripe retries cards on its own.
          </Typography>
        </Panel>
        <Panel title="Deposits picked up" action={<Typography variant="bodySmall" lightened>bank feed</Typography>}>
          {S.deposits.map((d) => (
            <Row key={d.date + d.what} left={d.what} sub={`${d.date} · recorded as ${d.matched}`} right={money(d.amount)} />
          ))}
          <Typography variant="bodySmall" lightened>
            Deposits come in from the bank connection in QuickBooks and are matched to Stripe payouts and grants
            without anyone typing them in.
          </Typography>
        </Panel>
        <Panel title="Payroll" action={<Typography variant="bodySmall" lightened>from {S.payroll.source}</Typography>}>
          <Row left={`Next payday ${S.payroll.next}`} sub={`${S.payroll.people} people`} right={money(S.payroll.amount)} />
          <Typography variant="bodySmall" lightened>
            Gusto runs payroll; the app records it in QuickBooks and shows it against the budget.
          </Typography>
        </Panel>
        <Panel title="Bills coming up">
          {S.bills.map((b) => (
            <Row key={b.what} left={b.what} sub={`Due ${b.due}`} right={money(b.amount)} />
          ))}
        </Panel>
      </Box>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
