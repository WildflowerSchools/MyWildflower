// Public funding (preview with sample programs): child care assistance, public pre-K, the food program and the like.
// Each program's children, what it brings in each month, and the recurring steps that keep the money coming:
// attendance and claims, reimbursements to watch for, renewals and applications.
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip } from "@mui/material";
import { Typography } from "@ui";
import FinanceFrame, { Panel, Row } from "@components/finance/FinanceFrame";
import { MORE, money } from "@lib/financeSample";

export default function PublicFunding() {
  const monthly = MORE.publicFunding.filter((p) => p.status === "Active").reduce((n, p) => n + p.monthly, 0);
  const todo = MORE.publicFunding.flatMap((p) => p.steps.filter((s) => !s.done).map((s) => ({ ...s, program: p.program })));
  return (
    <FinanceFrame tab="/public-funding">
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title="Each month from public programs"><Typography variant="h2">{money(monthly)}</Typography></Panel>
        <Panel title="Children funded"><Typography variant="h2">{MORE.publicFunding[0].children}</Typography><Typography variant="bodySmall" lightened>on child care assistance</Typography></Panel>
        <Panel title="Coming up">
          {todo.slice(0, 3).map((s) => <Row key={s.what} left={s.what} sub={s.program} right={s.due} />)}
        </Panel>
      </Box>
      {MORE.publicFunding.map((p) => (
        <Panel key={p.id} title={p.program} action={<Chip size="small" label={p.status} color={p.status === "Active" ? "success" : "primary"} />}>
          <Typography variant="bodySmall" lightened>{p.agency} · {p.children} children · about {money(p.monthly)} a month</Typography>
          <Box sx={{ mt: 1 }}>
            {p.steps.map((s) => (
              <Row key={s.what} left={s.what} sub={s.amount ? `Expect ${money(s.amount)}` : undefined}
                right={<Chip size="small" label={s.done ? "Done" : `Due ${s.due}`} color={s.done ? "success" : "default"} />} />
            ))}
          </Box>
        </Panel>
      ))}
      <Typography variant="bodySmall" lightened>
        Each family's eligibility and paperwork are on their family page. Reimbursements are matched to bank deposits as
        they land. What a program pays and requires differs by state; the state card for your state has the details.
      </Typography>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
