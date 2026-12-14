// One staff person: their role, dates, hours and contact details, their shifts on the schedule, and a link to them in
// the school's payroll system. Field Guide is the record of who works at the school: name, contact details, kind of
// role and dates are saved there (by a teacher leader); job title, hours, payroll link and notes are the school's own.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Grid, MenuItem, Skeleton, TextField } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Link, Button, Icon } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { staffApi, payrollLinkFor, DAY_LABEL } from "@lib/staff";
import { CATEGORY_LABEL } from "@components/staff/StaffList";

const FIELDS = ["name", "role", "category", "email", "phone", "status", "startOn", "endOn", "hours", "payrollLink", "notes"];

export default function StaffPerson() {
  const router = useRouter();
  const { schoolId, staffId } = router.query;
  useAuth("/login");
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!schoolId || !staffId) return;
    staffApi.one(schoolId, staffId).then((r) => { setD(r); setF(Object.fromEntries(FIELDS.map((k) => [k, r.person[k] ?? ""]))); }, (e) => setError(e.message));
  }, [schoolId, staffId]);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setSaved(false); };

  const save = async () => {
    setSaving(true); setError(null);
    try {
      const r = await staffApi.save(schoolId, staffId, { ...f, category: CATEGORY_LABEL[f.category] ? f.category : undefined, startOn: f.startOn || null, endOn: f.endOn || null });
      setD({ ...d, person: { ...d.person, ...r } }); setSaved(true);
      if (String(staffId).startsWith("fg:") && r.id) router.replace(`/school/${schoolId}/staff/${r.id}`, undefined, { shallow: true });
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${d.person.name}? To keep their record, mark them former instead.`)) return;
    try { await staffApi.remove(schoolId, d.person.id); router.push(`/school/${schoolId}/staff`); } catch (e) { setError(e.message); }
  };

  const back = <Link href={`/school/${schoolId}/staff`}><Typography variant="bodySmall">← Staff</Typography></Link>;
  if (!d || !f) return <PageContainer title="Staff"><Stack spacing={2}>{back}{error ? <Alert severity="error">{error}</Alert> : <Skeleton height={300} />}</Stack></PageContainer>;
  const p = d.person;
  const home = d.payrollHome;
  const payUrl = payrollLinkFor({ payrollLink: f.payrollLink }, home);

  return (
    <PageContainer title={p.name}>
      <Stack spacing={3}>
        {back}
        <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between" flexWrap="wrap">
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="h3" bold>{p.name}</Typography>
            <Chip size="small" label={p.status === "current" ? "Current" : "Former"} color={p.status === "current" ? "success" : "default"} />
            {p.inFieldGuide ? <Chip size="small" variant="outlined" label="In Field Guide" /> : null}
          </Stack>
          {payUrl ? (
            <Link href={payUrl} target="_blank" rel="noopener noreferrer">
              <Button small><Stack direction="row" spacing={1} alignItems="center"><Typography variant="bodySmall" bold light>{f.payrollLink && /^https:/.test(f.payrollLink) ? `Open in ${home?.label || "payroll"}` : `Open ${home?.label || "payroll"}`}</Typography><Icon type="linkExternal" size="small" variant="lightened" /></Stack></Button>
            </Link>
          ) : (
            <Link href={`/school/${schoolId}/staff?tab=settings`}><Button small variant="light"><Typography variant="bodySmall" bold>Set up your payroll system</Typography></Button></Link>
          )}
        </Stack>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {saved ? <Alert severity="success" onClose={() => setSaved(false)}>Saved.</Alert> : null}
        <Grid container spacing={3}>
          <Grid item xs={12} md={7}>
            <Card>
              <Stack spacing={2}>
                <Typography variant="h4" bold>Details</Typography>
                {p.teacherLeader ? <Typography variant="bodySmall" lightened>{p.name} is a teacher leader. Wildflower records teacher leaders' roles and dates; ask Support@ to change them.</Typography>
                  : p.inFieldGuide ? <Typography variant="bodySmall" lightened>Field Guide lists {p.name} at your school. Name, email, kind of role and dates are saved to Field Guide; job title, hours, payroll and notes stay with your school.</Typography>
                  : p.status === "current" && d.fieldGuide?.linked ? <Alert severity="warning">Not in Field Guide yet{p.fgError ? ` (${p.fgError})` : ""}. It's sent the next time a teacher leader opens Staff.</Alert>
                  : null}
                <Stack direction="row" spacing={2}>
                  <TextField label="Name" value={f.name} onChange={set("name")} fullWidth />
                  <TextField label="Job title" value={f.role} onChange={set("role")} fullWidth />
                </Stack>
                <Stack direction="row" spacing={2}>
                  <TextField label="Email" value={f.email} onChange={set("email")} fullWidth />
                  <TextField label="Phone" value={f.phone} onChange={set("phone")} fullWidth />
                </Stack>
                <Stack direction="row" spacing={2}>
                  <TextField select label="Current or former" value={f.status} onChange={set("status")} fullWidth>
                    <MenuItem value="current">Current</MenuItem>
                    <MenuItem value="former">Former</MenuItem>
                  </TextField>
                  <TextField label="Hours a week" value={f.hours} onChange={set("hours")} fullWidth />
                </Stack>
                {!p.teacherLeader ? (
                  <TextField select label="Kind of role" value={f.category || ""} onChange={set("category")} helperText="How Field Guide records them.">
                    {Object.entries(CATEGORY_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
                  </TextField>
                ) : null}
                <Stack direction="row" spacing={2}>
                  <TextField type="date" label="Started" InputLabelProps={{ shrink: true }} value={f.startOn} onChange={set("startOn")} fullWidth />
                  <TextField type="date" label="Left" InputLabelProps={{ shrink: true }} value={f.endOn} onChange={set("endOn")} fullWidth />
                </Stack>
                <TextField label={`Their page in ${home?.label || "payroll"}, or their employee id there`} value={f.payrollLink} onChange={set("payrollLink")}
                  helperText="Paste the address of their page in the payroll system to open it straight from here." />
                <TextField label="Notes" multiline minRows={3} value={f.notes} onChange={set("notes")} />
                <Stack direction="row" justifyContent="space-between">
                  <Button disabled={saving || !String(f.name).trim()} onClick={save}><Typography variant="bodySmall" bold light>{saving ? "Saving…" : "Save"}</Typography></Button>
                  {!p.inFieldGuide && !String(p.id).startsWith("fg:") ? <Button variant="text" small onClick={remove}><Typography variant="bodySmall">Remove</Typography></Button> : null}
                </Stack>
              </Stack>
            </Card>
          </Grid>
          <Grid item xs={12} md={5}>
            <Stack spacing={3}>
              <Card>
                <Stack spacing={1.5}>
                  <Typography variant="h4" bold>Schedule</Typography>
                  {!d.shifts.length ? (
                    <Typography variant="bodySmall" lightened>Not on the schedule yet. <Link href={`/school/${schoolId}/staff?tab=schedule`}>Open the schedule</Link>.</Typography>
                  ) : (
                    <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                      {d.shifts.map((s, i) => <li key={i}><Typography variant="bodySmall">{DAY_LABEL[s.day]} · {s.classroom} · {s.shift}</Typography></li>)}
                    </Box>
                  )}
                </Stack>
              </Card>
              <Card>
                <Stack spacing={1.5}>
                  <Typography variant="h4" bold>Payroll</Typography>
                  {home ? (
                    <Typography variant="bodySmall">Your school runs payroll in {home.label}.{payUrl ? <> <Link href={payUrl} target="_blank" rel="noopener noreferrer">Open it</Link>.</> : null} Pay, tax forms and direct deposit stay there.</Typography>
                  ) : (
                    <Typography variant="bodySmall">Choose your payroll system in <Link href={`/school/${schoolId}/staff?tab=settings`}>Staff settings</Link> to link each person to it.</Typography>
                  )}
                </Stack>
              </Card>
            </Stack>
          </Grid>
        </Grid>
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
