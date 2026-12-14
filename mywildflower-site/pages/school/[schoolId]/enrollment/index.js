// A school's enrollment, for schools that don't use Transparent Classroom: families by stage, from first
// inquiry to enrolled, the same steps as the Transparent Classroom workflow. Only the school's own people see it.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, IconButton, Skeleton, Tooltip } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link, Icon } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi, STAGES, CLOSED_STAGES, ageOn, when } from "@lib/enrollment";
import EnrollmentPlan from "@components/enrollment/EnrollmentPlan";
import AddFamilyPanel from "@components/enrollment/AddFamilyPanel";

export default function Enrollment() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const [board, setBoard] = useState(null);
  const [error, setError] = useState(null);
  const [addingTo, setAddingTo] = useState(null); // the stage whose + was pressed
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try { setBoard(await enrollmentApi.board(schoolId)); } catch (e) { setError(e.message); }
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);

  const settings = board?.settings;
  const kids = board?.children || [];
  const applyLink = settings?.slug && typeof window !== "undefined" ? `${window.location.origin}/apply/${settings.slug}` : null;

  const column = (s) => {
    const list = kids.filter((c) => c.stage === s.key);
    return (
      <Box key={s.key} sx={{ minWidth: 220, flex: "1 0 220px" }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="bodyRegular" bold>{s.label}</Typography>
            <Chip size="small" label={list.length} />
            {STAGES.some((x) => x.key === s.key) ? (
              <Tooltip title={`Add a family at ${s.label}`}>
                <IconButton size="small" aria-label={`Add a family at ${s.label}`} onClick={() => setAddingTo(s.key)} sx={{ ml: "auto !important" }}>
                  <Icon type="plus" size="small" variant="primary" />
                </IconButton>
              </Tooltip>
            ) : null}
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
          <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
            <Typography variant="h3" bold>Enrollment</Typography>
            <Link href={`/school/${schoolId}/settings`}>
              <Button small variant="light"><Typography variant="bodySmall" bold>Application settings</Typography></Button>
            </Link>
          </Stack>
        </Grid>
        {error ? <Grid item xs={12}><Alert severity="error" onClose={() => setError(null)}>{error}</Alert></Grid> : null}
        <Grid item xs={12}>
          <Alert severity="info">
            {settings?.admissions === "transparent_classroom" ? (
              <>Your school takes applications in Transparent Classroom. You can still track families here if it helps.</>
            ) : settings?.admissions === "other" ? (
              <>Your school takes applications in {settings.admissionsOther || "another system"}. Track families here as they move along.</>
            ) : settings?.admissions === "mywildflower" ? (
              applyLink && settings?.accepting ? (
                <>Families apply at <Link href={applyLink}>{applyLink}</Link> and show up here under Applied.</>
              ) : (
                <>Your application page isn't taking applications right now. Turn it on in <Link href={`/school/${schoolId}/settings`}>School settings</Link>.</>
              )
            ) : (
              <>Choose where families apply (Transparent Classroom, MyWildflower or something else) in <Link href={`/school/${schoolId}/settings`}>School settings</Link>.</>
            )}
          </Alert>
        </Grid>
        {board ? <Grid item xs={12}><EnrollmentPlan schoolId={schoolId} kids={kids} /></Grid> : null}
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
      <AddFamilyPanel
        open={!!addingTo}
        stage={addingTo}
        schoolId={schoolId}
        settings={settings}
        applyLink={settings?.accepting ? applyLink : null}
        onClose={() => setAddingTo(null)}
        onAdded={(id) => { setAddingTo(null); router.push(`/school/${schoolId}/enrollment/${id}`); }}
      />
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
