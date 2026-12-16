// School settings, Staff and payroll tab: which payroll system the school uses, so each staff person's page can
// link to them there. With Gusto, the school can also connect it (Gusto's sign-in, read only) so Finance shows the
// payrolls run this year and the next payday.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { useFinance, ago, shortDay } from "@lib/finance";
import { Alert, FormControlLabel, Radio, RadioGroup, Skeleton, TextField } from "@mui/material";
import { Card, Stack, Typography, Button, Icon, Link } from "@ui";
import { staffApi } from "@lib/staff";

const GUSTO_ERRORS = {
  cancelled: "Gusto wasn't connected: the sign-in was cancelled.",
  signed_in_as_someone_else: "Gusto wasn't connected: you came back signed in to MyWildflower as someone else. Try again.",
  not_at_school: "Gusto wasn't connected: only people at this school can connect it.",
  not_set_up: "Connecting Gusto isn't set up yet.",
  refused: "Gusto didn't accept the connection. Try again, and ask Support@ if it keeps happening.",
};

/** Connect Gusto (read only), or show what is connected. */
export function GustoConnect({ schoolId, notices = true }) {
  const fin = useFinance(schoolId);
  const { query } = useRouter();
  const g = fin.summary?.connections?.gusto;
  const conn = g?.connection;
  if (fin.loading) return null;
  if (!g?.ready && !conn) {
    return (
      <Alert severity="info">
        Connecting Gusto isn't set up on this server yet, so there is no Connect button. The MyWildflower team adds Gusto's keys first.
      </Alert>
    );
  }
  return (
    <Stack spacing={1}>
      {notices && query.connected === "gusto" ? <Alert severity="success">Gusto is connected.</Alert> : null}
      {notices && query.connect_error ? <Alert severity="warning">{GUSTO_ERRORS[query.connect_error] || GUSTO_ERRORS.refused}</Alert> : null}
      {fin.error ? <Alert severity="error">{fin.error}</Alert> : null}
      {conn ? (
        <>
          <Typography variant="bodySmall">
            Connected to Gusto: <b>{conn.name || "your company"}</b>{conn.environment === "demo" ? " (demo)" : ""}, {ago(conn.connectedAt)}.
            {fin.summary?.gusto?.next ? ` Next payday ${shortDay(fin.summary.gusto.next.checkDate)}.` : ""}
            {conn.status !== "connected" ? " Gusto asks to be connected again." : ""}
          </Typography>
          <Stack direction="row" spacing={2}>
            {conn.status !== "connected" ? <Button small onClick={() => fin.connect("gusto")}>Connect again</Button> : null}
            <Button small variant="text" disabled={fin.busy} onClick={() => { if (window.confirm("Disconnect Gusto? Finance stops showing payroll.")) fin.disconnect("gusto"); }}>Disconnect</Button>
          </Stack>
        </>
      ) : (
        <>
          <Typography variant="bodySmall">Connect Gusto so Finance shows the payrolls run this year, what they cost and the next payday. MyWildflower only reads from it.</Typography>
          <Button small onClick={() => fin.connect("gusto")} sx={{ alignSelf: "flex-start" }}>Connect Gusto</Button>
        </>
      )}
    </Stack>
  );
}

export default function PayrollSettings({ schoolId }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState({ system: "", other: "", url: "" });
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!schoolId) return;
    staffApi.settings(schoolId).then((r) => { setD(r); setF({ system: r.payroll?.system || "", other: r.payroll?.other || "", url: r.payroll?.url || "" }); }, (e) => setError(e.message));
  }, [schoolId]);
  if (!d) return error ? <Alert severity="error">{error}</Alert> : <Skeleton height={240} />;
  const save = async () => {
    setSaving(true); setError(null); setSaved(false);
    try { await staffApi.savePayroll(schoolId, f); setSaved(true); } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  return (
    <Card>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Icon type="user" variant="primary" />
          <Typography variant="h4" bold>Staff and payroll</Typography>
        </Stack>
        <Typography variant="bodyRegular" lightened>Which payroll system does your school use? Each person on your <Link href={`/school/${schoolId}/staff`}>staff</Link> page then links to it.</Typography>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {saved ? <Alert severity="success" onClose={() => setSaved(false)}>Saved.</Alert> : null}
        <RadioGroup value={f.system} onChange={(e) => setF({ ...f, system: e.target.value })}>
          {d.systems.map((s) => <FormControlLabel key={s.key} value={s.key} control={<Radio />} label={s.label} />)}
          <FormControlLabel value="" control={<Radio />} label="Not set up yet" />
        </RadioGroup>
        {f.system === "other" ? <TextField label="What it's called" value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} /> : null}
        {f.system ? (
          <TextField label="Your school's sign-in address (optional)" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })}
            placeholder={d.systems.find((s) => s.key === f.system)?.url || "https://"} helperText="Leave blank to use the system's usual sign-in page." />
        ) : null}
        {f.system === "gusto" || d.payroll?.system === "gusto" ? <GustoConnect schoolId={schoolId} /> : null}
        <Button disabled={saving} onClick={save} sx={{ alignSelf: "flex-start" }}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save"}</Typography></Button>
      </Stack>
    </Card>
  );
}
