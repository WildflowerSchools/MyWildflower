// A school's enrollment, for schools that don't use Transparent Classroom: families by stage, from first
// inquiry to enrolled, the same steps as the Transparent Classroom workflow. Only the school's own people see it.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Skeleton, TextField, MenuItem } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link } from "@ui";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi, STAGES, CLOSED_STAGES, ageOn, when } from "@lib/enrollment";
import EnrollmentPlan from "@components/enrollment/EnrollmentPlan";

const blank = { childName: "", birthday: "", program: "", guardianName: "", guardianEmail: "", guardianPhone: "", notes: "" };

export default function Enrollment() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [board, setBoard] = useState(null);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try { setBoard(await enrollmentApi.board(schoolId)); } catch (e) { setError(e.message); }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    setSaving(true); setError(null);
    try {
      const r = await enrollmentApi.addChild(schoolId, {
        childName: form.childName, birthday: form.birthday || null, program: form.program || null, notes: form.notes || null,
        guardian1: { name: form.guardianName, email: form.guardianEmail, phone: form.guardianPhone },
      });
      setForm(blank); setAdding(false);
      router.push(`/school/${schoolId}/enrollment/${r.id}`);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const settings = board?.settings;
  const kids = board?.children || [];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const applyLink = settings?.slug && typeof window !== "undefined" ? `${window.location.origin}/apply/${settings.slug}` : null;

  const column = (s) => {
    const list = kids.filter((c) => c.stage === s.key);
    return (
      <Box key={s.key} sx={{ minWidth: 220, flex: "1 0 220px" }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="bodyRegular" bold>{s.label}</Typography>
            <Chip size="small" label={list.length} />
          </Stack>
          {s.hint ? <Typography variant="bodySmall" lightened>{s.hint}</Typography> : null}
          {list.map((c) => (
            <Link key={c.id} href={`/school/${schoolId}/enrollment/${c.id}`}>
              <Card size="small" sx={{ p: 2, cursor: "pointer" }}>
                <Stack spacing={0.5}>
                  <Typography variant="bodyRegular" bold highlight>{c.childName}</Typography>
                  <Typography variant="bodySmall" lightened>
                    {[ageOn(c.birthday), c.program, c.guardianName].filter(Boolean).join(" · ") || " "}
                  </Typography>
                  {c.stage === "visit" && c.visitOn ? <Typography variant="bodySmall">Visit {when(c.visitOn)}</Typography> : null}
                  {c.formsTotal ? <Typography variant="bodySmall">Forms {c.formsDone} of {c.formsTotal}</Typography> : null}
                  {c.cameFrom === "application" && c.stage === "applied" ? <Chip size="small" color="primary" variant="outlined" label="Applied online" /> : null}
                </Stack>
              </Card>
            </Link>
          ))}
        </Stack>
      </Box>
    );
  };

  return (
    <PageContainer title="Enrollment">
      <Grid container spacing={4}>
        <Grid item xs={12}>
          <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={2}>
            <Stack spacing={1}>
              <Typography variant="h3" bold>Enrollment</Typography>
              <Typography variant="bodyLarge" lightened>
                {schoolName ? `${schoolName}'s` : "Your school's"} families, from first inquiry to enrolled. Only people at the school can see this.
              </Typography>
            </Stack>
            <Stack direction="row" spacing={1} alignItems="flex-start">
              <Link href={`/school/${schoolId}/enrollment/settings`}>
                <Button small variant="light"><Typography variant="bodySmall" bold>Settings and application page</Typography></Button>
              </Link>
              <Button small onClick={() => setAdding(!adding)}><Typography variant="bodySmall" bold light>Add an inquiry</Typography></Button>
            </Stack>
          </Stack>
        </Grid>
        {error ? <Grid item xs={12}><Alert severity="error" onClose={() => setError(null)}>{error}</Alert></Grid> : null}
        <Grid item xs={12}>
          <Alert severity="info">
            Using Transparent Classroom for admissions? Keep using it: this page is for schools that don't.
            {board && !settings ? " Set up your programs and online application under Settings." : ""}
            {applyLink && settings?.accepting ? <> Families apply at <Link href={applyLink}>{applyLink}</Link>.</> : null}
          </Alert>
        </Grid>
        {board ? <Grid item xs={12}><EnrollmentPlan schoolId={schoolId} kids={kids} /></Grid> : null}
        {adding ? (
          <Grid item xs={12}>
            <Card>
              <Stack spacing={2}>
                <Typography variant="h4" bold>A family got in touch</Typography>
                <Grid container spacing={2}>
                  <Grid item xs={12} sm={4}><TextField fullWidth size="small" label="Child's name" value={form.childName} onChange={set("childName")} /></Grid>
                  <Grid item xs={12} sm={4}><TextField fullWidth size="small" type="date" label="Birthday" InputLabelProps={{ shrink: true }} value={form.birthday} onChange={set("birthday")} /></Grid>
                  <Grid item xs={12} sm={4}>
                    <TextField fullWidth size="small" select={!!settings?.programs?.length} label="Program" value={form.program} onChange={set("program")}>
                      {(settings?.programs || []).map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
                    </TextField>
                  </Grid>
                  <Grid item xs={12} sm={4}><TextField fullWidth size="small" label="Parent or guardian" value={form.guardianName} onChange={set("guardianName")} /></Grid>
                  <Grid item xs={12} sm={4}><TextField fullWidth size="small" label="Email" value={form.guardianEmail} onChange={set("guardianEmail")} /></Grid>
                  <Grid item xs={12} sm={4}><TextField fullWidth size="small" label="Phone" value={form.guardianPhone} onChange={set("guardianPhone")} /></Grid>
                  <Grid item xs={12}><TextField fullWidth size="small" multiline minRows={2} label="Notes" value={form.notes} onChange={set("notes")} /></Grid>
                </Grid>
                <Stack direction="row" spacing={1}>
                  <Button small disabled={!form.childName.trim() || saving} onClick={add}><Typography variant="bodySmall" bold light>{saving ? "Adding…" : "Add"}</Typography></Button>
                  <Button small variant="text" onClick={() => setAdding(false)}><Typography variant="bodySmall">Cancel</Typography></Button>
                </Stack>
              </Stack>
            </Card>
          </Grid>
        ) : null}
        <Grid item xs={12}>
          {!board ? <Skeleton height={200} /> : (
            <Box sx={{ display: "flex", gap: 3, overflowX: "auto", pb: 2 }}>{STAGES.map(column)}</Box>
          )}
        </Grid>
        {board && kids.some((c) => CLOSED_STAGES.some((s) => s.key === c.stage)) ? (
          <Grid item xs={12}>
            <Button small variant="text" onClick={() => setShowClosed(!showClosed)}>
              <Typography variant="bodySmall">{showClosed ? "Hide" : "Show"} declined and withdrawn</Typography>
            </Button>
            {showClosed ? <Box sx={{ display: "flex", gap: 3, mt: 2 }}>{CLOSED_STAGES.map(column)}</Box> : null}
          </Grid>
        ) : null}
      </Grid>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
