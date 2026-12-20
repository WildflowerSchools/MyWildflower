// Frame for the finance pages: tabs across the top, then either the QuickBooks connection bar (pages that read the
// school's QuickBooks pass fin, from useFinance) or the "preview" notice (pages still on sample numbers).
// "Ask a bookkeeper" is real (a Support@ topic).
import { useRouter } from "next/router";
import { Alert, Box, Skeleton } from "@mui/material";
import { PageContainer, Stack, Typography, Button } from "@ui";
import { AreaHeader, AreaTabs } from "@components/AreaPage";
import useAuth from "@lib/utils/useAuth";
import { ago } from "@lib/finance";

const TABS = [
  ["", "Overview"],
  ["/review", "To review"],
  ["/budget", "Budget vs actual"],
  ["/month-end", "Month-end"],
  ["/tuition", "Tuition"],
  ["/bills", "Bills to pay"],
  ["/loans", "Loans"],
  ["/public-funding", "Public funding"],
  ["/bookkeeper", "Ask a bookkeeper"],
  ["/settings", "Settings"],
];

const CONNECT_ERRORS = {
  cancelled: "QuickBooks wasn't connected: the sign-in was cancelled.",
  signed_in_as_someone_else: "QuickBooks wasn't connected: you came back signed in to MyWildflower as someone else. Try again.",
  not_at_school: "QuickBooks wasn't connected: only people at this school can connect it.",
  not_set_up: "QuickBooks isn't set up on this server yet.",
  refused: "QuickBooks didn't accept the connection. Try again, and ask Support@ if it keeps happening.",
};

/** Where this page's numbers come from, and the buttons to connect, read again or disconnect QuickBooks. */
function ConnectionBar({ fin, sample }) {
  const { query } = useRouter();
  const qbState = fin.summary?.connections?.quickbooks;
  const conn = qbState?.connection;
  const msg = query.connected === "quickbooks" ? <Alert severity="success">QuickBooks is connected.</Alert>
    : query.connect_error ? <Alert severity="warning">{CONNECT_ERRORS[query.connect_error] || CONNECT_ERRORS.refused}</Alert> : null;
  if (fin.loading) return msg;
  const manage = fin.summary?.canManage !== false;
  let bar;
  if (conn?.status === "needs_reconnect") {
    bar = (
      <Alert severity="warning" action={manage && <Button small variant="contained" onClick={() => fin.connect("quickbooks")}>Connect again</Button>}>
        QuickBooks asks to be connected again{conn.name ? ` (${conn.name})` : ""}. The numbers below are from the last read{fin.qb ? `, ${ago(fin.qb.readAt)}` : ""}.
      </Alert>
    );
  } else if (conn) {
    bar = (
      <Alert severity="info" icon={false} action={manage &&
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button small variant="light" disabled={fin.busy} onClick={fin.refresh}>{fin.busy ? "Reading…" : "Read again"}</Button>
          <Button small variant="text" disabled={fin.busy} onClick={() => { if (window.confirm("Disconnect QuickBooks? The finance pages go back to sample numbers until it is connected again.")) fin.disconnect("quickbooks"); }}>Disconnect</Button>
        </Box>
      }>
        From QuickBooks: <b>{conn.name || "your company"}</b>{conn.environment === "sandbox" ? " (sandbox)" : ""}
        {fin.qb ? ` · read ${ago(fin.qb.readAt)}` : fin.busy ? " · reading it now" : " · not read yet"}
        {conn.lastError && !fin.busy ? ". The last read didn't work; the numbers are from the one before." : ""}
      </Alert>
    );
  } else {
    bar = (
      <Alert severity="info" action={manage && qbState?.ready ? <Button small variant="contained" onClick={() => fin.connect("quickbooks")}>Connect QuickBooks</Button> : null}>
        {sample ? "Sample numbers, not your school's." : "QuickBooks isn’t connected."}{" "}
        {qbState?.ready
          ? "Connect your school's QuickBooks to see your own: you sign in to Intuit and choose the company, and MyWildflower only reads from it."
          : "Connecting your school's QuickBooks is coming soon."}
      </Alert>
    );
  }
  return (
    <>
      {msg}
      {bar}
      {fin.error ? <Alert severity="error">{fin.error}</Alert> : null}
    </>
  );
}

export default function FinanceFrame({ tab, children, sample = true, note, fin }) {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const base = `/school/${schoolId}/finance`;
  return (
    <PageContainer title="Finance">
      <Stack spacing={3}>
        <AreaHeader title="Finance" />
        <AreaTabs label="Finance sections" value={tab} tabs={TABS.map(([p, label]) => [p || "/", label, `${base}${p}`])} />
        {fin ? <ConnectionBar fin={fin} sample={sample} /> : sample ? (
          <Alert severity="info">
            Preview with sample numbers. This is how finance will work once your school's QuickBooks, Stripe and Gusto are
            connected; nothing here is your school's data yet.
          </Alert>
        ) : note ? <Alert severity="info">{note}</Alert> : null}
        {children}
      </Stack>
    </PageContainer>
  );
}

export const Panel = ({ title, action, children }) => (
  <Box sx={{ bgcolor: "white", border: "1px solid #E5E5E5", borderRadius: 2, p: 2.5 }}>
    {title ? (
      <Box sx={{ display: "flex", alignItems: "baseline", mb: 1.5, gap: 2 }}>
        <Typography variant="bodyLarge" bold>
          {title}
        </Typography>
        {action ? <Box sx={{ ml: "auto" }}>{action}</Box> : null}
      </Box>
    ) : null}
    {children}
  </Box>
);

// A value past its maximum (spending over budget) fills the bar, with a mark where the maximum sits and the
// percentage beside it. Before, the bar stopped at 100%, so 101% and 180% of budget looked the same.
export const Bar = ({ value, max, color = "#00A69C" }) => {
  const pct = Math.round((value / Math.max(1, max)) * 100);
  const over = max > 0 && value > max;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }} title={`${pct}%`}>
      <Box sx={{ flex: 1, position: "relative", height: 8, bgcolor: "#EEF2F1", borderRadius: 4, overflow: "hidden" }}>
        <Box sx={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: "100%", bgcolor: color }} />
        {over ? <Box sx={{ position: "absolute", top: 0, bottom: 0, left: `${Math.round((max / value) * 100)}%`, width: "2px", bgcolor: "#fff" }} /> : null}
      </Box>
      {over ? <Typography variant="bodyMini" sx={{ color: "#C2410C", whiteSpace: "nowrap" }}>{pct}%</Typography> : null}
    </Box>
  );
};

export const Row = ({ left, right, sub }) => (
  <Box sx={{ display: "flex", gap: 2, py: 1, borderTop: "1px solid #F0F0F0", "&:first-of-type": { borderTop: 0 } }}>
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="bodyRegular">{left}</Typography>
      {sub ? (
        <Typography variant="bodySmall" lightened>
          {sub}
        </Typography>
      ) : null}
    </Box>
    <Typography variant="bodyRegular" bold>
      {right}
    </Typography>
  </Box>
);

/** While the school's finance summary loads: no sample numbers flash up before its own. */
export const Loading = () => (
  <Box sx={{ display: "grid", gap: 2 }}>
    <Skeleton variant="rounded" height={140} />
    <Skeleton variant="rounded" height={220} />
  </Box>
);
