// Compare actual totals with the full year and project cash from the last full month.
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box } from "@mui/material";
import { useRouter } from "next/router";
import { Typography, Link } from "@ui";
import FinanceFrame, { Panel, Bar, Row, Loading } from "@components/finance/FinanceFrame";
import { SAMPLE as S, money } from "@lib/financeSample";
import { useFinance, shortDay } from "@lib/finance";

function Lines({ kind }) {
  const rows = S.budget.filter((b) => b.kind === kind);
  const tb = rows.reduce((n, r) => n + r.budget, 0), ta = rows.reduce((n, r) => n + r.actual, 0);
  return (
    <Panel title={kind === "income" ? "Money in" : "Money out"} action={<Typography variant="bodySmall">{money(ta)} of {money(tb)}</Typography>}>
      {rows.map((r) => {
        const over = kind === "expense" && r.actual > r.budget;
        return (
          <Box key={r.line} sx={{ py: 1, borderTop: "1px solid #F0F0F0" }}>
            <Box sx={{ display: "flex", gap: 2 }}>
              <Typography variant="bodyRegular" style={{ flex: 1 }}>
                {r.line}
              </Typography>
              <Typography variant="bodySmall" bold style={{ color: over ? "#C2410C" : undefined }}>
                {money(r.actual)} / {money(r.budget)}
              </Typography>
            </Box>
            <Bar value={r.actual} max={r.budget} color={over ? "#C2410C" : kind === "income" ? "#00A69C" : "#F2A541"} />
          </Box>
        );
      })}
    </Panel>
  );
}

function BooksSide({ qb, budget, kind }) {
  const income = kind === "income";
  const actual = income ? qb.ytd.income : qb.ytd.expenses;
  const annual = income ? budget?.income : budget?.expenses;
  const over = annual != null && !income && actual > annual;
  const lines = qb.ytd.lines.filter((l) => l.kind === kind).sort((a, b) => b.amount - a.amount);
  const planned = budget ? (income ? budget.incomeLines : budget.expenseLines) : [];
  return (
    <Panel title={income ? "Money in" : "Money out"} action={<Typography variant="bodySmall">{money(actual)}{annual != null ? ` of ${money(annual)} for the year` : ""}</Typography>}>
      {annual > 0 ? <Bar value={actual} max={annual} color={over ? "#C2410C" : income ? "#00A69C" : "#F2A541"} /> : null}
      <Typography variant="bodySmall" bold style={{ marginTop: 12 }}>In QuickBooks, this year so far</Typography>
      {lines.length ? lines.map((l) => <Row key={l.name} left={l.name} right={money(l.amount)} />) : <Typography variant="bodySmall" lightened>Nothing recorded yet.</Typography>}
      {planned.length ? (
        <>
          <Typography variant="bodySmall" bold style={{ marginTop: 12 }}>In the adopted budget, for the whole year</Typography>
          {planned.map((l) => <Row key={l.name} left={l.name} right={money(l.amount)} />)}
        </>
      ) : null}
    </Panel>
  );
}

function CashReview({ cash }) {
  const p = cash.pressure;
  return (
    <Panel title="If the rest of the year follows the plan">
      <Typography variant="bodyRegular">
        QuickBooks showed {money(cash.actual)} at the end of {shortDay(cash.anchor)}. With the remaining receipts and payments in the ratified plan,
        cash reaches its lowest point in {p.lowMonth} at {money(p.low)}.
      </Typography>
      {p.firstNegative ? <Typography variant="bodySmall" warning>Cash first goes below zero in {p.firstNegative}. Check which bills come due before tuition or funding arrives.</Typography>
        : p.firstTight ? <Typography variant="bodySmall">The largest gap below your {money(cash.reserve)} reserve is {money(p.shortfall)}.
          {p.recovered ? ` From ${p.recovered}, cash stays at or above the reserve through year end.` : " Cash ends the year below the reserve."}</Typography>
        : <Typography variant="bodySmall">Each projected month ends at or above your {money(cash.reserve)} reserve.</Typography>}
      <details style={{marginTop:12}}>
        <summary style={{cursor:"pointer"}}>How cash changes each month</summary>
        <Typography variant="bodySmall" lightened>The current month uses the whole plan for that month. Partial receipts and payments are excluded. Check payment dates and any restricted funds before committing to a new expense.</Typography>
        {cash.months.map(m => <Row key={m.label} left={m.label} sub={`${money(m.receipts)} in · ${money(m.payments)} out`} right={money(m.closing)} />)}
      </details>
    </Panel>
  );
}

export default function Budget() {
  const { schoolId } = useRouter().query;
  const fin = useFinance(schoolId);
  const planLink = <Link href={`/school/${schoolId}/plan`}>annual plan</Link>;
  if (fin.loading) return <FinanceFrame tab="/budget" fin={fin}><Loading /></FinanceFrame>;
  if (fin.qb) {
    const { qb, budget } = fin;
    return (
      <FinanceFrame tab="/budget" fin={fin}>
        <Typography variant="bodyRegular">
          Fiscal year {qb.fiscal.label}, from {shortDay(qb.fiscal.startDate)} to {shortDay(qb.asOf)}.{" "}
          {budget
            ? <>Compared with the full year your board ratified ({budget.name}). Review your {planLink}.</>
            : <>No annual budget is available here for {qb.fiscal.label}. Check your {planLink}.</>}
        </Typography>
        {budget?.cash ? <CashReview cash={budget.cash} /> : budget ? <Typography variant="bodySmall" lightened>To project cash, check the last full month’s bank balance, the monthly plan, fiscal dates and any unconfirmed loan.</Typography> : null}
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" }, gap: 2 }}>
          <BooksSide qb={qb} budget={budget} kind="income" />
          <BooksSide qb={qb} budget={budget} kind="expense" />
        </Box>
        <Typography variant="bodySmall" lightened>
          The lines come from your QuickBooks accounts and the budget from your annual plan, so their names can differ.
          If a line looks high, ask the bookkeeper for a breakdown of the purchases.
        </Typography>
      </FinanceFrame>
    );
  }
  return (
    <FinanceFrame tab="/budget" fin={fin}>
      <Typography variant="bodyRegular">
        Build, compare and adopt your budget in your {planLink}. This page will
        show the approved budget against your actual numbers once QuickBooks is connected.
      </Typography>
      <Typography variant="bodyRegular">
        December, two weeks in. Payroll and insurance fall later in the month, so money out looks low for now.
        Classroom materials are over budget by {money(1045 - 900)}.
      </Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" }, gap: 2 }}>
        <Lines kind="income" />
        <Lines kind="expense" />
      </Box>
      <Typography variant="bodySmall" lightened>
        The budget comes from the one your board ratified. Actuals come from QuickBooks. Ask your bookkeeper for a breakdown by purchase.
      </Typography>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
