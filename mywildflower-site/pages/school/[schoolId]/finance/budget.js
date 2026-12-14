// Budget vs actual. With the school's QuickBooks connected: the fiscal year so far, income and expense accounts from
// QuickBooks, against the budget the board adopted in the annual plan (a twelfth of it for each month that has
// started). Without it, the sample preview.
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box } from "@mui/material";
import { useRouter } from "next/router";
import { Typography, Link } from "@ui";
import FinanceFrame, { Panel, Bar, Row, Loading } from "@components/finance/FinanceFrame";
import { SAMPLE as S, money } from "@lib/financeSample";
import { useFinance, budgetToDate, shortDay } from "@lib/finance";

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
  const toDate = budgetToDate(income ? budget?.income : budget?.expenses, qb);
  const over = toDate != null && (income ? actual < toDate : actual > toDate);
  const lines = qb.ytd.lines.filter((l) => l.kind === kind).sort((a, b) => b.amount - a.amount);
  const planned = budget ? (income ? budget.incomeLines : budget.expenseLines) : [];
  return (
    <Panel title={income ? "Money in" : "Money out"} action={<Typography variant="bodySmall">{money(actual)}{toDate != null ? ` of ${money(toDate)} budgeted to date` : ""}</Typography>}>
      {toDate != null ? <Bar value={actual} max={toDate} color={over ? "#C2410C" : income ? "#00A69C" : "#F2A541"} /> : null}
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
            ? <>Compared with the budget your board adopted ({budget.name}), a twelfth of it for each month so far. Change it in your {planLink}.</>
            : <>No budget has been adopted for {qb.fiscal.label} yet, so there is nothing to compare with. Build and adopt one in your {planLink}.</>}
        </Typography>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" }, gap: 2 }}>
          <BooksSide qb={qb} budget={budget} kind="income" />
          <BooksSide qb={qb} budget={budget} kind="expense" />
        </Box>
        <Typography variant="bodySmall" lightened>
          The lines come from your QuickBooks accounts and the budget from your annual plan, so their names can differ. Ask
          your own Claude, with QuickBooks connected, why a line is over: it can list the purchases.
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
        The budget comes from the one your board approved; actuals come from QuickBooks. Ask Claude "why are we over on
        materials?" and it will list the purchases.
      </Typography>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
