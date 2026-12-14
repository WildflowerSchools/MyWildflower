// Families, for a school that uses Transparent Classroom: where its students and applications come from, when they
// were last synced, and Sync now. Opening Families syncs again on its own when the last sync is old.
import { useEffect, useRef, useState } from "react";
import { Alert } from "@mui/material";
import { Stack, Typography, Button, Link } from "@ui";
import { tcApi, STALE_MS, syncedWhen } from "@lib/tc";

export default function TcSyncBar({ schoolId, onSynced }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const auto = useRef(false);
  const sync = async () => {
    setBusy(true); setError(null);
    try { await tcApi.sync(schoolId); onSynced?.(); } catch (e) { setError(e.message); }
    finally { setBusy(false); tcApi.status(schoolId).then(setSt, () => {}); }
  };
  useEffect(() => {
    if (!schoolId) return;
    tcApi.status(schoolId).then((s) => {
      setSt(s);
      if (s.connected && !auto.current && (!s.syncedAt || Date.now() - new Date(s.syncedAt).getTime() > STALE_MS)) { auto.current = true; sync(); }
    }, () => {});
  }, [schoolId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st) return null;
  if (!st.connected) {
    return (
      <Alert severity="info">
        Your school uses Transparent Classroom. <Link href={`/school/${schoolId}/families?tab=settings`}>Connect it in Families settings</Link> and your students, families
        and applications show here.
      </Alert>
    );
  }
  return (
    <Alert severity={error || st.syncError ? "warning" : "info"} action={
      <Button small variant="light" disabled={busy} onClick={sync}><Typography variant="bodySmall" bold>{busy ? "Syncing…" : "Sync now"}</Typography></Button>
    }>
      <Stack spacing={0.5}>
        <span>Students, families and applications from Transparent Classroom ({st.tcSchoolName}). Last synced {syncedWhen(st.syncedAt)}. Change their details in Transparent Classroom.</span>
        {error || st.syncError ? <span>The last sync didn't finish: {error || st.syncError}</span> : null}
      </Stack>
    </Alert>
  );
}
