// School settings, Applications tab, for a school that uses Transparent Classroom: link its TC school so its
// students, families and applications show in Families. Either with the school's own TC API token, or Wildflower
// links it through Wildflower's TC account.
import { useEffect, useState } from "react";
import { Alert, MenuItem, Skeleton, TextField } from "@mui/material";
import { Stack, Typography, Button, Link } from "@ui";
import { tcApi, syncedWhen } from "@lib/tc";

export default function TcConnect({ schoolId }) {
  const [st, setSt] = useState(null);
  const [token, setToken] = useState("");
  const [choose, setChoose] = useState(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const load = () => tcApi.status(schoolId).then(setSt, (e) => setError(e.message));
  useEffect(() => { if (schoolId) load(); }, [schoolId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (what, fn) => async () => {
    setBusy(what); setError(null); setNote(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(null); load(); }
  };
  const connect = run("connect", async () => {
    const r = await tcApi.connect(schoolId, token.trim(), pick || undefined);
    if (r.choose) { setChoose(r.choose); setPick(String(r.choose[0]?.id ?? "")); return; }
    setToken(""); setChoose(null);
    const s = await tcApi.sync(schoolId);
    setNote(`Connected. ${s.counts.students} students, ${s.counts.incoming} starting next year and ${s.counts.applications} applications are in Families now.`);
  });
  const sync = run("sync", async () => {
    const s = await tcApi.sync(schoolId);
    setNote(`Synced: ${s.counts.students} students, ${s.counts.incoming} starting next year, ${s.counts.applications} applications.`);
  });
  const unlink = run("unlink", () => tcApi.disconnect(schoolId));

  if (!st) return error ? <Alert severity="error">{error}</Alert> : <Skeleton height={120} />;
  return (
    <Stack spacing={2} sx={{ borderTop: "1px solid #EEE", pt: 3 }}>
      <Typography variant="bodyRegular" bold>Your Transparent Classroom connection</Typography>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {note ? <Alert severity="success" onClose={() => setNote(null)}>{note}</Alert> : null}
      {st.connected ? (
        <>
          <Typography variant="bodyRegular">
            Connected to <b>{st.tcSchoolName || "your school"}</b> in Transparent Classroom
            {st.how === "wildflower" ? " through Wildflower's account" : " with your school's API token"}. Last synced {syncedWhen(st.syncedAt)}.
          </Typography>
          {st.syncError ? <Alert severity="warning">The last sync didn't finish: {st.syncError}</Alert> : null}
          <Typography variant="bodySmall" lightened>
            Your current and incoming students, their parents' names and emails, and the last 18 months of online applications show
            in <Link href={`/school/${schoolId}/families`}>Families</Link>, so tuition and next year's class work for them too. Each child's
            observations, lessons and conference reports are read from Transparent Classroom when you open the family's Academics tab, and
            are not kept in MyWildflower. Change children's and parents' details in Transparent Classroom; MyWildflower picks them up on the next sync.
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button small disabled={!!busy} onClick={sync}><Typography variant="bodySmall" bold light>{busy === "sync" ? "Syncing…" : "Sync now"}</Typography></Button>
            <Button small variant="light" disabled={!!busy} onClick={unlink}><Typography variant="bodySmall" bold>Disconnect</Typography></Button>
          </Stack>
        </>
      ) : (
        <>
          <Typography variant="bodySmall" lightened>
            Connect your school's Transparent Classroom so your students, families and applications show in Families. MyWildflower only reads
            from Transparent Classroom; it never changes anything there.
          </Typography>
          {st.canUseOwnToken ? (
            <>
              <Typography variant="bodySmall">
                A school administrator in Transparent Classroom can get your school's API token from Transparent Classroom (its help pages or
                support explain how). Paste it here. MyWildflower keeps it encrypted, and nobody can read it back.
              </Typography>
              <TextField size="small" type="password" label="Transparent Classroom API token" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
              {choose ? (
                <TextField size="small" select label="Which Transparent Classroom school is yours?" value={pick} onChange={(e) => setPick(e.target.value)}>
                  {choose.map((c) => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}
                </TextField>
              ) : null}
              <Stack direction="row">
                <Button small disabled={!!busy || token.trim().length < 10} onClick={connect}>
                  <Typography variant="bodySmall" bold light>{busy === "connect" ? "Connecting…" : "Connect"}</Typography>
                </Button>
              </Stack>
            </>
          ) : null}
          {st.wildflowerAccount ? (
            <Typography variant="bodySmall" lightened>
              {st.canUseOwnToken ? "Or ask" : "Ask"} Wildflower (Support@) to connect your school through Wildflower's Transparent Classroom account.
            </Typography>
          ) : null}
        </>
      )}
    </Stack>
  );
}
