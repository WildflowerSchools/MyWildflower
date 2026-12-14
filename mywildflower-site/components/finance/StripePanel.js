// The school's Stripe connection: connected (and to what), or the two ways to connect it. Shown in Finance > Settings
// and School settings > Finance (components/settings/FinanceSettings.js).
import { useState } from "react";
import { useRouter } from "next/router";
import { Alert, Box, Chip, Skeleton, TextField } from "@mui/material";
import { Typography, Button } from "@ui";
import { Panel } from "@components/finance/FinanceFrame";
import { ago } from "@lib/finance";

const STRIPE_ERRORS = {
  cancelled: "Stripe wasn't connected: the sign-in was cancelled.",
  signed_in_as_someone_else: "Stripe wasn't connected: you came back signed in to MyWildflower as someone else. Try again.",
  not_at_school: "Stripe wasn't connected: only people at this school can connect it.",
  not_set_up: "Signing in with Stripe isn't set up yet. Use a read-only key instead.",
  refused: "Stripe didn't accept the connection. Try again, or use a read-only key.",
};


export default function StripePanel({ fin }) {
  const { query } = useRouter();
  const [key, setKey] = useState("");
  const [err, setErr] = useState(null);
  const st = fin.summary?.connections?.stripe;
  const conn = st?.connection;
  const save = async () => {
    setErr(null);
    try { await fin.connectStripeKey(key); setKey(""); } catch (e) { setErr(e.message); }
  };
  const notice = query.connected === "stripe" ? <Alert severity="success">Stripe is connected.</Alert>
    : query.connect_error ? <Alert severity="warning">{STRIPE_ERRORS[query.connect_error] || STRIPE_ERRORS.refused}</Alert> : null;
  if (fin.loading) return <Skeleton height={160} />;
  if (conn) {
    return (
      <Panel title="Stripe" action={<Chip size="small" color={conn.status === "connected" ? "success" : "warning"} label={conn.status === "connected" ? "Connected" : "Needs a new key"} />}>
        {notice}
        <Typography variant="bodySmall">
          {conn.name || conn.provider}{conn.environment === "test" ? " (test mode)" : ""}, connected {ago(conn.connectedAt)}
          {conn.lastReadAt ? `, read ${ago(conn.lastReadAt)}` : ""}. MyWildflower only reads from it.
        </Typography>
        {conn.status !== "connected" ? <Typography variant="bodySmall" style={{ marginTop: 8 }}>Stripe no longer accepts the connection. Disconnect, then connect again with a new key.</Typography> : null}
        <Box sx={{ mt: 1.5, display: "flex", gap: 1.5 }}>
          <Button small variant="light" disabled={fin.busy} onClick={fin.refresh}>Read again</Button>
          <Button small variant="text" disabled={fin.busy} onClick={() => { if (window.confirm("Disconnect Stripe? If you used a key, also delete it in Stripe (Developers > API keys).")) fin.disconnect("stripe"); }}>Disconnect</Button>
        </Box>
      </Panel>
    );
  }
  return (
    <Panel title="Stripe" action={<Chip size="small" label="Not connected" />}>
      {notice}
      <Typography variant="bodySmall">
        Stripe takes tuition by bank transfer or card, runs autopay and sends receipts. Connecting the school's Stripe
        account lets MyWildflower show what has been paid, who is behind and what is on its way to the bank. It only reads.
      </Typography>
      {!st?.ready ? (
        <Typography variant="bodyMini" lightened style={{ marginTop: 8 }}>Connecting Stripe is coming soon.</Typography>
      ) : (
        <>
          {st.signIn ? (
            <Box sx={{ mt: 1.5 }}><Button small variant="contained" onClick={() => fin.connect("stripe")}>Sign in with Stripe</Button></Box>
          ) : null}
          <Typography variant="bodySmall" bold style={{ marginTop: 16 }}>{st.signIn ? "Or use a read-only key" : "Connect with a read-only key"}</Typography>
          <Box component="ol" sx={{ pl: 2.5, my: 1, "& li": { fontSize: 14, mb: 0.5 } }}>
            <li>In your Stripe dashboard, go to Developers, then API keys, and choose <b>Create restricted key</b>.</li>
            <li>Name it "MyWildflower". Set <b>Read</b> for Balance, Charges, Customers, Invoices, Payouts and Subscriptions. Leave everything else at None.</li>
            <li>Create the key, copy it (it starts with rk_live_) and paste it here.</li>
          </Box>
          <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", flexWrap: "wrap" }}>
            <TextField size="small" value={key} onChange={(e) => setKey(e.target.value)} placeholder="rk_live_..." sx={{ minWidth: 320, bgcolor: "white" }}
              inputProps={{ autoComplete: "off", spellCheck: false }} error={!!err} helperText={err || " "} />
            <Button small variant="contained" disabled={!key.trim() || fin.busy} onClick={save}>{fin.busy ? "Checking…" : "Connect"}</Button>
          </Box>
          <Typography variant="bodyMini" lightened>
            The key is checked with Stripe, then stored encrypted; nobody can see it again, here or in Claude. Never paste the
            secret key (sk_live_): it can move money. No Stripe account yet? Ask Support@.
          </Typography>
        </>
      )}
    </Panel>
  );
}

