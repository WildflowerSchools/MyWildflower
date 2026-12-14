// Loans (preview with sample loans): each loan's balance, rate and next payment, the reports the lender needs and
// when, and the promises in the loan (covenants) checked against the books.
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip } from "@mui/material";
import { Typography } from "@ui";
import FinanceFrame, { Panel, Bar, Row } from "@components/finance/FinanceFrame";
import { MORE, money } from "@lib/financeSample";

export default function Loans() {
  const owed = MORE.loans.reduce((n, l) => n + l.balance, 0);
  const monthly = MORE.loans.reduce((n, l) => n + l.payment, 0);
  return (
    <FinanceFrame tab="/loans">
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title="Owed in all"><Typography variant="h2">{money(owed)}</Typography><Typography variant="bodySmall" lightened>{MORE.loans.length} loans</Typography></Panel>
        <Panel title="Payments each month"><Typography variant="h2">{money(monthly)}</Typography><Typography variant="bodySmall" lightened>In the budget under debt service</Typography></Panel>
        <Panel title="Reports due">
          <Typography variant="h2">{MORE.loans.flatMap((l) => l.reporting).filter((r) => !r.done).length}</Typography>
          <Typography variant="bodySmall" lightened>Lenders ask for financials and budgets on a schedule</Typography>
        </Panel>
      </Box>
      {MORE.loans.map((l) => (
        <Panel key={l.id} title={`${l.lender}: ${l.kind}`} action={<Typography variant="bodySmall" lightened>{l.rate}% · ends {l.ends}</Typography>}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr 1fr" }, gap: 3 }}>
            <Box>
              <Typography variant="bodySmall">{money(l.original - l.balance)} paid of {money(l.original)}</Typography>
              <Bar value={l.original - l.balance} max={l.original} />
              <Row left={`Next payment ${l.next}`} right={money(l.payment)} />
              <Row left="Balance" right={money(l.balance)} />
            </Box>
            <Box>
              <Typography variant="bodySmall" bold>Reports to the lender</Typography>
              {l.reporting.map((r) => (
                <Row key={r.what} left={r.what} sub={`Due ${r.due}`} right={<Chip size="small" label={r.done ? "Sent" : "To do"} color={r.done ? "success" : "warning"} />} />
              ))}
            </Box>
            <Box>
              <Typography variant="bodySmall" bold>Promises in the loan</Typography>
              {l.covenants.length ? l.covenants.map((c) => (
                <Row key={c.what} left={c.what} right={<Chip size="small" label={c.ok ? "On track" : "At risk"} color={c.ok ? "success" : "error"} />} />
              )) : <Typography variant="bodySmall" lightened>None beyond paying on time.</Typography>}
            </Box>
          </Box>
        </Panel>
      ))}
      <Typography variant="bodySmall" lightened>
        Payments are recorded in QuickBooks with the interest split out. Thinking about a new loan? Ask Support@ and
        Wildflower's finance team will look at it with you.
      </Typography>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
