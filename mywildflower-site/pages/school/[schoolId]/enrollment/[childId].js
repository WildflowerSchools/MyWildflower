// One family's enrollment record: where they are, the child's and guardians' details, the enrollment forms
// once accepted, and a timeline of every step and note.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Chip, MenuItem, Skeleton, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi, STAGES, CLOSED_STAGES, FORM_STATUSES, stageLabel, ageOn, when } from "@lib/enrollment";

const NEXT = { inquiry: "visit", visit: "applied", applied: "accepted", waitlist: "accepted", accepted: "enrolled" };

const Field = ({ label, value }) =>
  value ? (
    <Stack spacing={0.25}>
      <Typography variant="bodySmall" lightened>{label}</Typography>
      <Typography variant="bodyRegular">{value}</Typography>
    </Stack>
  ) : null;

const Guardian = ({ title, g }) =>
  g && Object.keys(g).length ? (
    <Stack spacing={1}>
      <Typography variant="bodyRegular" bold>{title}</Typography>
      <Field label="Name" value={[g.name, g.pronouns && `(${g.pronouns})`].filter(Boolean).join(" ")} />
      <Field label="Relationship" value={g.relationship} />
      <Field label="Email" value={g.email} />
      <Field label="Phone" value={g.phone} />
      <Field label="Address" value={g.address} />
    </Stack>
  ) : null;

export default function EnrollmentChild() {
  const router = useRouter();
  const { schoolId, childId } = router.query;
  useAuth("/login");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!childId) return;
    try { setData(await enrollmentApi.child(childId)); } catch (e) { setError(e.message); }
  }, [childId]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn) => {
    setBusy(true); setError(null);
    try { await fn(); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const c = data?.child;
  const next = c && NEXT[c.stage];

  return (
    <PageContainer title={c ? c.childName : "Enrollment"}>
      <Grid container spacing={4}>
        <Grid item xs={12}>
          <Link href={`/school/${schoolId}/families?tab=admissions`}><Typography variant="bodySmall" highlight>← Families</Typography></Link>
        </Grid>
        {error ? <Grid item xs={12}><Alert severity="error" onClose={() => setError(null)}>{error}</Alert></Grid> : null}
        {!c ? <Grid item xs={12}><Skeleton height={200} /></Grid> : (
          <>
            <Grid item xs={12}>
              <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={2}>
                <Stack spacing={1}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography variant="h3" bold>{c.childName}</Typography>
                    <Chip label={stageLabel(c.stage)} color="primary" />
                  </Stack>
                  <Typography variant="bodyRegular" lightened>
                    {[ageOn(c.birthday), c.program, c.session, c.cameFrom === "application" ? "Applied online" : null, c.fromTc ? "From Transparent Classroom" : null].filter(Boolean).join(" · ")}
                  </Typography>
                </Stack>
                {c.fromTc ? (
                  <Typography variant="bodySmall" lightened sx={{ maxWidth: 320 }}>
                    The stage and the child's and parents' details come from Transparent Classroom. Change them there; MyWildflower picks them up on the next sync.
                  </Typography>
                ) : (
                <Stack direction="row" spacing={1} alignItems="flex-start" flexWrap="wrap">
                  {next ? (
                    <Button small disabled={busy} onClick={() => run(() => enrollmentApi.updateChild(childId, { stage: next }))}>
                      <Typography variant="bodySmall" bold light>Move to {stageLabel(next)}</Typography>
                    </Button>
                  ) : null}
                  <TextField select size="small" label="Stage" value={c.stage} disabled={busy} sx={{ minWidth: 160 }}
                    onChange={(e) => run(() => enrollmentApi.updateChild(childId, { stage: e.target.value }))}>
                    {[...STAGES, ...CLOSED_STAGES].map((s) => <MenuItem key={s.key} value={s.key}>{s.label}</MenuItem>)}
                  </TextField>
                </Stack>
                )}
              </Stack>
            </Grid>

            {c.stage === "visit" || c.stage === "inquiry" ? (
              <Grid item xs={12} md={6}>
                <Card>
                  <Stack spacing={2}>
                    <Typography variant="h4" bold>Visit</Typography>
                    <TextField size="small" type="date" label="Visit date" InputLabelProps={{ shrink: true }} defaultValue={c.visitOn || ""}
                      onBlur={(e) => e.target.value !== (c.visitOn || "") && run(() => enrollmentApi.updateChild(childId, { visitOn: e.target.value || null }))} />
                  </Stack>
                </Card>
              </Grid>
            ) : null}

            {data.forms.length ? (
              <Grid item xs={12}>
                <Card>
                  <Stack spacing={2}>
                    <Typography variant="h4" bold>Enrollment forms</Typography>
                    <Typography variant="bodySmall" lightened>
                      Send these to the family once they accept. Mark each one as it comes back; anything that doesn't apply can be marked not needed.
                    </Typography>
                    {data.forms.map((f) => (
                      <Stack key={f.formKey} direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1}
                        sx={{ borderTop: "1px solid #EAEAEA", pt: 1.5 }}>
                        <Typography variant="bodyRegular">{f.label}</Typography>
                        <ToggleButtonGroup size="small" exclusive value={f.status}
                          onChange={(_e, v) => v && run(() => enrollmentApi.setForm(childId, f.formKey, v))}>
                          {FORM_STATUSES.map((s) => <ToggleButton key={s.value} value={s.value}>{s.label}</ToggleButton>)}
                        </ToggleButtonGroup>
                      </Stack>
                    ))}
                    <TextField size="small" type="date" label="Start date" InputLabelProps={{ shrink: true }} defaultValue={c.startOn || ""} sx={{ maxWidth: 220 }}
                      onBlur={(e) => e.target.value !== (c.startOn || "") && run(() => enrollmentApi.updateChild(childId, { startOn: e.target.value || null }))} />
                  </Stack>
                </Card>
              </Grid>
            ) : null}

            <Grid item xs={12} md={6}>
              <Card>
                <Stack spacing={2}>
                  <Typography variant="h4" bold>Child</Typography>
                  <Field label="Name" value={[c.childName, c.childPronouns && `(${c.childPronouns})`].filter(Boolean).join(" ")} />
                  <Field label="Birthday" value={c.birthday ? `${when(c.birthday)} (${ageOn(c.birthday)})` : null} />
                  <Field label="Gender" value={c.childGender} />
                  <Field label="Program" value={c.program} />
                  <Field label="Session" value={c.session} />
                  <Field label="Home language" value={c.homeLanguage} />
                  <Field label="Race and ethnicity" value={(c.raceEthnicity || []).join(", ")} />
                  <Field label="Heard about the school from" value={c.heardFrom} />
                </Stack>
              </Card>
            </Grid>
            <Grid item xs={12} md={6}>
              <Card>
                <Stack spacing={3}>
                  <Guardian title="Parent or guardian" g={c.guardian1} />
                  <Guardian title="Second parent or guardian" g={c.guardian2} />
                  {!Object.keys(c.guardian1 || {}).length ? <Typography variant="bodyRegular" lightened>No family contact yet.</Typography> : null}
                </Stack>
              </Card>
            </Grid>

            <Grid item xs={12}>
              <Card>
                <Stack spacing={2}>
                  <Typography variant="h4" bold>Notes and timeline</Typography>
                  <Stack direction="row" spacing={1}>
                    <TextField fullWidth size="small" multiline placeholder="Add a note (a call, a visit, a question the family asked)" value={note} onChange={(e) => setNote(e.target.value)} />
                    <Button small variant="light" disabled={!note.trim() || busy} onClick={() => run(async () => { await enrollmentApi.addNote(childId, note); setNote(""); })}>
                      <Typography variant="bodySmall" bold>Add</Typography>
                    </Button>
                  </Stack>
                  {c.notes ? <Typography variant="bodyRegular" sx={{ whiteSpace: "pre-wrap" }}>{c.notes}</Typography> : null}
                  {data.events.map((e, i) => (
                    <Stack key={i} spacing={0.25} sx={{ borderTop: "1px solid #EAEAEA", pt: 1 }}>
                      <Typography variant="bodyRegular" sx={{ whiteSpace: "pre-wrap" }}>{e.detail}</Typography>
                      <Typography variant="bodySmall" lightened>{when(e.at)}{e.byEmail ? ` · ${e.byEmail}` : ""}</Typography>
                    </Stack>
                  ))}
                </Stack>
              </Card>
            </Grid>
          </>
        )}
      </Grid>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
