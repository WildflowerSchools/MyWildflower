// Finance overview (preview with sample numbers): cash, this month against the budget, tuition from Stripe,
// deposits picked up from the bank feed, payroll from Gusto, bills coming up, and what needs the school's eye.
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip } from "@mui/material";
import { Typography, Link, Button } from "@ui";
import FinanceFrame, { Panel, Bar, Row } from "@components/finance/FinanceFrame";
import { SAMPLE as S, money } from "@lib/financeSample";

export default function FinanceHome() {
  const { schoolId } = useRouter().query;
  const base = `/school/${schoolId}/finance`;
  const lateTotal = S.tuition.late.reduce((n, l) => n + l.amount, 0);
  return (
    <FinanceFrame tab="/">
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
