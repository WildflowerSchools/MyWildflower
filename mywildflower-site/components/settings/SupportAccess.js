import { useEffect, useState } from "react";
import { Alert, Button, Divider, Paper, Stack, Typography } from "@mui/material";
import { hostRequest } from "@lib/appFeedback";

export default function SupportAccess({ schoolId }) {
  const path = "/api/support/schools/" + encodeURIComponent(schoolId) + "/access";
  const [rows, setRows] = useState([]);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [generation, reload] = useState(0);
  useEffect(() => {
    let active = true;
    hostRequest(path).then(data => { if (active) setRows(data); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [path, generation]);

  async function save(row) {
    setBusy(true);
    try {
      const { assignment, person, school, role, revision } = row;
      const data = await hostRequest(path, { method: "POST", body: JSON.stringify({
        assignment, person, school, role, revision, action: row.allowed ? "revoke" : "allow",
      }) });
      setRows(data);
      setConfirm(null);
    } catch (e) {
      setError(e.message);
      setRows([]);
      setConfirm(null);
    } finally { setBusy(false); }
  }
  if (error) return <Alert severity="warning" action={<Button onClick={() => { setError(""); reload(n => n+1); }}>Refresh</Button>}>{error}</Alert>;
  if (!rows?.length) return null;
  return <Paper component="section" variant="outlined" sx={{ p: 2, mb: 3 }}>
    <Typography variant="h6">Who can support your school?</Typography>
    <Typography variant="body2">Access ends when you revoke it or the assignment ends. Direct Google Drive sharing is managed separately.</Typography>
    <Stack divider={<Divider />} spacing={2} sx={{ mt: 2 }}>
      {rows.map(row => <Stack key={row.assignment} spacing={0.5} alignItems="flex-start">
        <Typography fontWeight={600}>{row.name} · {row.role}</Typography>
        <Typography variant="body2">{row.scope === "school"
          ? "Permission to review school records, including the Startup Journey, agreements, pay and tuition."
          : "Permission to review financial records, including pay and relevant tuition agreements. General documents stay private."}</Typography>
        <Typography variant="body2" color="text.secondary">{row.allowed ? "Access on" : "Access off"}</Typography>
        {row.self && !row.allowed ? <Typography>Another school leader must approve your access.</Typography>
          : confirm === row.assignment ? <>
            <Typography>{row.allowed ? "Revoke" : "Allow"} this access for {row.name}?</Typography>
            <Stack direction="row" spacing={1}>
              <Button disabled={busy} variant="contained" onClick={() => save(row)}>{row.allowed ? "Yes, revoke" : "Yes, allow"}</Button>
              <Button disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button>
            </Stack>
          </> : <Button disabled={busy} variant="outlined" onClick={() => setConfirm(row.assignment)}>{row.allowed ? "Revoke access" : "Allow access"}</Button>}
      </Stack>)}
    </Stack>
  </Paper>;
}
