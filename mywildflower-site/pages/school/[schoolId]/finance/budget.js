// Budget (preview): this month's budget against what has come in and gone out, line by line.
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box } from "@mui/material";
import { useRouter } from "next/router";
import { Typography, Link } from "@ui";
import FinanceFrame, { Panel, Bar } from "@components/finance/FinanceFrame";
import { SAMPLE as S, money } from "@lib/financeSample";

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

export default function Budget() {
  const { schoolId } = useRouter().query;
  return (
    <FinanceFrame tab="/budget">
      <Typography variant="bodyRegular">
        Build, compare and adopt your budget in your <Link href={`/school/${schoolId}/plan`}>annual plan</Link>. This page will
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
