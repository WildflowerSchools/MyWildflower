// Families settings, Transparent Classroom: does the school use TC (for its classrooms, its admissions or both)? If yes,
// connect it, by signing in to TC once (MyWildflower sends the email and password to TC for an API token and keeps only
// the token, encrypted) or by pasting the token. Then students, families and applications show in Families, and each
// child's academics on the family's page. Separate from where families apply (Matt, Dec 15 2026).
import { useEffect, useState } from "react";
import { Alert, FormControlLabel, MenuItem, Radio, RadioGroup, Skeleton, TextField } from "@mui/material";
import { Card, Stack, Typography, Button, Link, Icon } from "@ui";
import { tcApi, syncedWhen } from "@lib/tc";

export default function TcConnect({ schoolId, onChange }) {
  const [st, setSt] = useState(null);
  const [how, setHow] = useState("signin");
  const [f, setF] = useState({ email: "", password: "", token: "" });
  const [choose, setChoose] = useState(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const load = () => tcApi.status(schoolId).then((s) => { setSt(s); onChange?.(s); }, (e) => setError(e.message));
  useEffect(() => { if (schoolId) load(); }, [schoolId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (what, fn) => async () => {
    setBusy(what); setError(null); setNote(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(null); load(); }
  };
  const answer = (yes) => run("uses", async () => {
    if (!yes && st?.connected && !window.confirm("Stop reading from Transparent Classroom? The students already copied stay in your records.")) return;
    await tcApi.setUses(schoolId, yes);
  })();
  const connect = run("connect", async () => {
    const access = how === "signin" ? { email: f.email.trim(), password: f.password } : { token: f.token.trim() };
    const r = await tcApi.connect(schoolId, { ...access, tcSchoolId: pick || undefined });
    if (r.choose) { setChoose(r.choose); setPick(String(r.choose[0]?.id ?? "")); return; }
    setF({ email: "", password: "", token: "" }); setChoose(null);
    const s = await tcApi.sync(schoolId);
    setNote(`Connected. ${s.counts.students} students, ${s.counts.incoming} starting next year and ${s.counts.applications} applications are in Families now.`);
  });
  const sync = run("sync", async () => {
    const s = await tcApi.sync(schoolId);
    const held = s.counts.leftHeld
      ? ` ${s.counts.leftHeld} children enrolled here are missing from this year's class in Transparent Classroom. That is most of the class, so nobody was marked withdrawn: check the current session in Transparent Classroom, then sync again.`
      : "";
    setNote(`Synced: ${s.counts.students} students, ${s.counts.incoming} starting next year, ${s.counts.applications} applications.${held}`);
  });
  const unlink = run("unlink", () => tcApi.disconnect(schoolId));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <Card>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Icon type="link" variant="primary" />
          <Typography variant="h4" bold>Transparent Classroom</Typography>
        </Stack>
        {!st ? (error ? <Alert severity="error">{error}</Alert> : <Skeleton height={120} />) : (
          <>
            {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
            {note ? <Alert severity="success" onClose={() => setNote(null)}>{note}</Alert> : null}
            <Typography variant="bodyRegular" bold>Does your school use Transparent Classroom?</Typography>
            <RadioGroup row value={st.usesTc === true ? "yes" : st.usesTc === false ? "no" : ""} onChange={(e) => answer(e.target.value === "yes")}>
              <FormControlLabel value="yes" control={<Radio disabled={!!busy} />} label="Yes" />
              <FormControlLabel value="no" control={<Radio disabled={!!busy} />} label="No" />
            </RadioGroup>
            {st.usesTc !== true ? null : st.connected ? (
              <>
                <Typography variant="bodyRegular">
                  Connected to <b>{st.tcSchoolName || "your school"}</b>
                  {st.how === "wildflower" ? " through Wildflower's account" : ""}. Last synced {syncedWhen(st.syncedAt)}.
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
                  Connect it, and your students, families and applications show in Families. MyWildflower only reads from Transparent Classroom;
                  it never changes anything there.
                </Typography>
                {st.canUseOwnToken ? (
                  <>
                    <RadioGroup row value={how} onChange={(e) => { setHow(e.target.value); setChoose(null); }}>
                      <FormControlLabel value="signin" control={<Radio size="small" />} label="Sign in to Transparent Classroom" />
                      <FormControlLabel value="token" control={<Radio size="small" />} label="Paste an API token" />
                    </RadioGroup>
                    {how === "signin" ? (
                      <>
                        <Typography variant="bodySmall">
                          Use the sign-in of someone who is an administrator of your school in Transparent Classroom. MyWildflower sends it to
                          Transparent Classroom once, to get that person's API token, and keeps only the token (encrypted). The password is not kept.
                        </Typography>
                        <TextField size="small" label="Transparent Classroom email" value={f.email} onChange={set("email")} autoComplete="off" />
                        <TextField size="small" type="password" label="Password" value={f.password} onChange={set("password")} autoComplete="new-password" />
                      </>
                    ) : (
                      <TextField size="small" type="password" label="Transparent Classroom API token" value={f.token} onChange={set("token")} autoComplete="off"
                        helperText="MyWildflower keeps it encrypted, and nobody can read it back." />
                    )}
                    {choose ? (
                      <TextField size="small" select label="Which Transparent Classroom school is yours?" value={pick} onChange={(e) => setPick(e.target.value)}>
                        {choose.map((c) => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}
                      </TextField>
                    ) : null}
                    <Stack direction="row">
                      <Button small disabled={!!busy || (how === "signin" ? !f.email.trim() || !f.password : f.token.trim().length < 10)} onClick={connect}>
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
          </>
        )}
      </Stack>
    </Card>
  );
}
