// A school's public application page (no sign-in): a family applies, and the application lands in the
// school's enrollment in MyWildflower as "Applied".
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Checkbox, FormControlLabel, FormGroup, MenuItem, Skeleton, TextField } from "@mui/material";
import { Card, Grid, Stack, Typography, Button } from "@ui";
import { publicRequest } from "@lib/enrollment";

const emptyGuardian = { name: "", relationship: "", pronouns: "", email: "", phone: "", address: "" };

export default function Apply() {
  const router = useRouter();
  const { slug } = router.query;
  const [school, setSchool] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);
  const [f, setF] = useState({ childName: "", childPronouns: "", childGender: "", birthday: "", program: "", session: "", homeLanguage: "", raceEthnicity: [], heardFrom: "", website: "" });
  const [g1, setG1] = useState(emptyGuardian);
  const [g2, setG2] = useState(emptyGuardian);

  useEffect(() => {
    if (!slug) return;
    publicRequest(`/${encodeURIComponent(slug)}`).then(setSchool, (e) => setError(e.message));
  }, [slug]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const gset = (g, setG, k) => (e) => setG({ ...g, [k]: e.target.value });
  const race = (r) => (e) => setF({ ...f, raceEthnicity: e.target.checked ? [...f.raceEthnicity, r] : f.raceEthnicity.filter((x) => x !== r) });

  const submit = async (e) => {
    e.preventDefault();
    setSending(true); setError(null);
    try {
      await publicRequest(`/${encodeURIComponent(slug)}/apply`, { method: "POST", body: JSON.stringify({ ...f, guardian1: g1, guardian2: g2 }) });
      setDone(true);
      window.scrollTo(0, 0);
    } catch (err) { setError(err.message); } finally { setSending(false); }
  };

  const guardianFields = (g, setG, required) => (
    <Grid container spacing={2}>
      <Grid item xs={12} sm={6}><TextField fullWidth required={required} label="Name" value={g.name} onChange={gset(g, setG, "name")} /></Grid>
      <Grid item xs={6} sm={3}><TextField fullWidth label="Relationship" value={g.relationship} onChange={gset(g, setG, "relationship")} /></Grid>
      <Grid item xs={6} sm={3}><TextField fullWidth label="Pronouns" value={g.pronouns} onChange={gset(g, setG, "pronouns")} /></Grid>
      <Grid item xs={12} sm={6}><TextField fullWidth required={required} type="email" label="Email" value={g.email} onChange={gset(g, setG, "email")} /></Grid>
      <Grid item xs={12} sm={6}><TextField fullWidth label="Phone" value={g.phone} onChange={gset(g, setG, "phone")} /></Grid>
      <Grid item xs={12}><TextField fullWidth label="Address" value={g.address} onChange={gset(g, setG, "address")} /></Grid>
    </Grid>
  );

  const askRace = school?.askEquity && !school?.charter;

  return (
    <Box sx={{ maxWidth: 820, mx: "auto", px: 2, py: 6 }}>
      <Stack spacing={4}>
        {!school && !error ? <Skeleton height={300} /> : null}
        {error && !school ? <Alert severity="error">{error}</Alert> : null}
        {school ? (
          <>
            <Stack spacing={1}>
              <Typography variant="h3" bold>Apply to {school.schoolName || "our school"}</Typography>
              {school.intro ? <Typography variant="bodyLarge" sx={{ whiteSpace: "pre-wrap" }}>{school.intro}</Typography> : null}
            </Stack>
            {done ? (
              <Alert severity="success">Thank you. Your application is in, and the school will be in touch.</Alert>
            ) : !school.accepting ? (
              <Alert severity="info">This school isn't taking applications right now. Please check back later or contact the school.</Alert>
            ) : (
              <form onSubmit={submit}>
                <Stack spacing={3}>
                  {error ? <Alert severity="error">{error}</Alert> : null}
                  <Card>
                    <Stack spacing={2}>
                      <Typography variant="h4" bold>Your child</Typography>
                      <Grid container spacing={2}>
                        <Grid item xs={12} sm={6}><TextField fullWidth required label="Child's name" value={f.childName} onChange={set("childName")} /></Grid>
                        <Grid item xs={12} sm={6}><TextField fullWidth required type="date" label="Birthday" InputLabelProps={{ shrink: true }} value={f.birthday} onChange={set("birthday")} /></Grid>
                        <Grid item xs={6}><TextField fullWidth label="Pronouns" value={f.childPronouns} onChange={set("childPronouns")} /></Grid>
                        <Grid item xs={6}><TextField fullWidth label="Gender" value={f.childGender} onChange={set("childGender")} /></Grid>
                        {school.programs?.length ? (
                          <Grid item xs={12} sm={6}>
                            <TextField fullWidth select label="Program" value={f.program} onChange={set("program")}>
                              {school.programs.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
                            </TextField>
                          </Grid>
                        ) : null}
                        {school.sessions?.length ? (
                          <Grid item xs={12} sm={6}>
                            <TextField fullWidth select label="Starting" value={f.session} onChange={set("session")}>
                              {school.sessions.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
                            </TextField>
                          </Grid>
                        ) : null}
                        <Grid item xs={12} sm={6}>
                          <TextField fullWidth select label="Language spoken at home" value={f.homeLanguage} onChange={set("homeLanguage")}>
                            {school.languages.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
                          </TextField>
                        </Grid>
                      </Grid>
                    </Stack>
                  </Card>
                  <Card>
                    <Stack spacing={2}>
                      <Typography variant="h4" bold>Parent or guardian</Typography>
                      {guardianFields(g1, setG1, true)}
                      <Typography variant="bodyRegular" bold>Second parent or guardian (optional)</Typography>
                      {guardianFields(g2, setG2, false)}
                    </Stack>
                  </Card>
                  <Card>
                    <Stack spacing={2}>
                      {askRace ? (
                        <>
                          <Typography variant="h4" bold>About your family (optional)</Typography>
                          <Typography variant="bodySmall" lightened>
                            This helps the school see who it serves. It is optional and is never used to decide admission.
                          </Typography>
                          <FormGroup>
                            {school.raceEthnicity.map((r) => (
                              <FormControlLabel key={r} control={<Checkbox checked={f.raceEthnicity.includes(r)} onChange={race(r)} />} label={r} />
                            ))}
                          </FormGroup>
                        </>
                      ) : null}
                      <TextField fullWidth label="How did you hear about the school?" value={f.heardFrom} onChange={set("heardFrom")} />
                      {/* Left empty by people; form-filling bots fill it in. */}
                      <Box sx={{ position: "absolute", left: "-10000px" }} aria-hidden="true">
                        <TextField label="Website" tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} />
                      </Box>
                    </Stack>
                  </Card>
                  <Typography variant="bodySmall" lightened>{school.nonDiscrimination}</Typography>
                  <Stack direction="row">
                    <Button type="submit" disabled={sending}><Typography variant="bodyRegular" bold light>{sending ? "Sending…" : "Send application"}</Typography></Button>
                  </Stack>
                </Stack>
              </form>
            )}
          </>
        ) : null}
      </Stack>
    </Box>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
