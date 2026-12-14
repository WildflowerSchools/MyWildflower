// A school's public application page (no sign-in): a family applies, and the application lands in the
// school's enrollment in MyWildflower as "Applied".
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Checkbox, FormControlLabel, FormGroup, MenuItem, Skeleton, TextField } from "@mui/material";
import { Grid, Stack, Typography, Button } from "@ui";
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
      if (school?.afterSubmitUrl && /^https:\/\//.test(school.afterSubmitUrl)) {
        window.location.assign(school.afterSubmitUrl);
        return;
      }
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

  // A numbered section of the form.
  const Section = ({ n, title, sub, children }) => (
    <Box sx={{ bgcolor: "white", borderRadius: 3, border: "1px solid #E6ECEB", p: { xs: 3, sm: 4 } }}>
      <Stack spacing={2.5}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Box sx={{ width: 32, height: 32, borderRadius: "50%", bgcolor: "#E6F6F5", color: "#00807A", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, flexShrink: 0 }}>
            {n}
          </Box>
          <Stack spacing={0.25}>
            <Typography variant="h4" bold>{title}</Typography>
            {sub ? <Typography variant="bodySmall" lightened>{sub}</Typography> : null}
          </Stack>
        </Stack>
        {children}
      </Stack>
    </Box>
  );

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "#F6F8F7" }}>
      <Box sx={{ background: "linear-gradient(135deg, #00A69C 0%, #00807A 100%)", color: "white", px: 2, pt: 5, pb: 9 }}>
        <Box sx={{ maxWidth: 760, mx: "auto" }}>
          <Stack spacing={2}>
            <Box sx={{ fontSize: 13, letterSpacing: 1.5, textTransform: "uppercase", opacity: 0.85 }}>Application</Box>
            <Box component="h1" sx={{ m: 0, fontSize: { xs: 30, sm: 38 }, fontWeight: 700, lineHeight: 1.15 }}>
              {school ? `Apply to ${school.schoolName || "our school"}` : "Apply"}
            </Box>
            {school?.intro ? (
              <Box sx={{ fontSize: 17, lineHeight: 1.55, whiteSpace: "pre-wrap", opacity: 0.95, maxWidth: 640 }}>{school.intro}</Box>
            ) : null}
            {school && !done && school.accepting ? (
              <Box sx={{ fontSize: 14, opacity: 0.85 }}>About 10 minutes. Fields marked * are needed.</Box>
            ) : null}
          </Stack>
        </Box>
      </Box>
      <Box sx={{ maxWidth: 760, mx: "auto", px: 2, mt: -6, pb: 8 }}>
      <Stack spacing={3}>
        {!school && !error ? <Skeleton variant="rounded" height={300} /> : null}
        {error && !school ? <Alert severity="error">{error}</Alert> : null}
        {school ? (
          <>
            {done ? (
              <Box sx={{ bgcolor: "white", borderRadius: 3, border: "1px solid #E6ECEB", p: 5, textAlign: "center" }}>
                <Stack spacing={1.5} alignItems="center">
                  <Box sx={{ width: 56, height: 56, borderRadius: "50%", bgcolor: "#E6F6F5", color: "#00807A", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28 }}>✓</Box>
                  <Typography variant="h4" bold>Thank you. Your application is in.</Typography>
                  <Typography variant="bodyRegular" lightened>{school.schoolName || "The school"} will be in touch soon.</Typography>
                </Stack>
              </Box>
            ) : !school.accepting ? (
              <Alert severity="info" sx={{ bgcolor: "white" }}>This school isn't taking applications right now. Please check back later or contact the school.</Alert>
            ) : (
              <form onSubmit={submit}>
                <Stack spacing={3}>
                  {error ? <Alert severity="error">{error}</Alert> : null}
                  <Section n={1} title="Your child">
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
                  </Section>
                  <Section n={2} title="Parents or guardians" sub="The school will use this to reach you.">
                      {guardianFields(g1, setG1, true)}
                      <Typography variant="bodyRegular" bold>Second parent or guardian (optional)</Typography>
                      {guardianFields(g2, setG2, false)}
                  </Section>
                  <Section n={3} title="A little more" sub="Optional.">
                      {askRace ? (
                        <>
                          <Typography variant="bodyRegular" bold>About your family</Typography>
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
                  </Section>
                  <Typography variant="bodySmall" lightened>{school.nonDiscrimination}</Typography>
                  <Stack direction="row" justifyContent="flex-end">
                    <Button type="submit" disabled={sending} sx={{ px: 5, py: 1.5 }}><Typography variant="bodyLarge" bold light>{sending ? "Sending…" : "Send application"}</Typography></Button>
                  </Stack>
                </Stack>
              </form>
            )}
          </>
        ) : null}
      </Stack>
      </Box>
      <Box sx={{ textAlign: "center", pb: 4, fontSize: 13, color: "#8A9593" }}>A Wildflower school</Box>
    </Box>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
