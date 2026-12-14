// Finance settings: the school's connections to QuickBooks (its books), Stripe (tuition) and Gusto (payroll), and
// where the tuition billing plan is set. Shown in Finance > Settings and School settings > Finance.
import { useRouter } from "next/router";
import { Alert, Box, Chip, Skeleton } from "@mui/material";
import { Stack, Typography, Button, Link } from "@ui";
import { useFinance, ago } from "@lib/finance";
import { Panel } from "@components/finance/FinanceFrame";
import StripePanel from "@components/finance/StripePanel";
import { GustoConnect } from "@components/staff/PayrollSettings";

function QuickBooksPanel({ fin }) {
  const { query } = useRouter();
  const qb = fin.summary?.connections?.quickbooks;
  const conn = qb?.connection;
  if (fin.loading) return <Skeleton height={120} />;
  const notice = query.connected === "quickbooks" ? <Alert severity="success">QuickBooks is connected.</Alert> : null;
  return (
    <Panel title="QuickBooks" action={<Chip size="small" color={conn ? (conn.status === "needs_reconnect" ? "warning" : "success") : "default"} label={conn ? (conn.status === "needs_reconnect" ? "Connect again" : "Connected") : "Not connected"} />}>
      {notice}
      {conn ? (
        <>
          <Typography variant="bodySmall">
            {conn.name || "Your company"}{conn.environment === "sandbox" ? " (sandbox)" : ""}
            {fin.qb ? `, read ${ago(fin.qb.readAt)}` : ""}. MyWildflower only reads from it.
          </Typography>
          <Box sx={{ mt: 1.5, display: "flex", gap: 1.5 }}>
            {conn.status === "needs_reconnect" ? <Button small variant="contained" onClick={() => fin.connect("quickbooks")}>Connect again</Button> : null}
            <Button small variant="light" disabled={fin.busy} onClick={fin.refresh}>{fin.busy ? "Reading…" : "Read again"}</Button>
            <Button small variant="text" disabled={fin.busy} onClick={() => { if (window.confirm("Disconnect QuickBooks? The finance pages go back to sample numbers until it is connected again.")) fin.disconnect("quickbooks"); }}>Disconnect</Button>
          </Box>
        </>
      ) : (
        <>
          <Typography variant="bodySmall">
            Your school's books. Once connected, Finance shows your own cash, budget against actual, bills and what needs
            categorizing. You sign in to Intuit and choose the company; MyWildflower only reads from it.
          </Typography>
          {qb?.ready ? (
            <Box sx={{ mt: 1.5 }}><Button small variant="contained" onClick={() => fin.connect("quickbooks")}>Connect QuickBooks</Button></Box>
          ) : <Typography variant="bodyMini" lightened style={{ marginTop: 8 }}>Connecting QuickBooks is coming soon.</Typography>}
        </>
      )}
    </Panel>
  );
}

export default function FinanceSettings({ schoolId }) {
  const fin = useFinance(schoolId);
  return (
    <Stack spacing={2.5} sx={{ maxWidth: 880 }}>
      {fin.error ? <Alert severity="error">{fin.error}</Alert> : null}
      <QuickBooksPanel fin={fin} />
      <StripePanel fin={fin} />
      <Panel title="Gusto">
        <Typography variant="bodySmall" style={{ marginBottom: 12 }}>
          Payroll. Which payroll system the school uses is set with <Link href={`/school/${schoolId}/staff?tab=settings`}>Staff settings</Link>;
          with Gusto, Finance also shows the payrolls run this year and the next payday.
        </Typography>
        <GustoConnect schoolId={schoolId} notices={false} />
      </Panel>
      <Panel title="Tuition billing">
        <Typography variant="bodySmall">
          <Link href={`/school/${schoolId}/finance/tuition?view=plan`}>The year's billing plan</Link>: number of payments, due dates,
          deposit, late fee and sibling discount. The tuition scales come from the tuition plan the board adopts in
          the <Link href={`/school/${schoolId}/plan`}>annual plan</Link>.
        </Typography>
      </Panel>
    </Stack>
  );
}
