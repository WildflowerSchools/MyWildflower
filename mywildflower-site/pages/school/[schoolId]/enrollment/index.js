// A school's enrollment, in five tabs (Matt, Dec 13 2026): Re-enrollments (every current child, who ages out, and
// how likely the rest are to come back), Admissions (families by stage, from first inquiry to enrolled, the same
// steps as the Transparent Classroom workflow), and next year's projected class (returners plus the pipeline,
// weighted by stage), Tuition (what each family pays against the tuition plan) and Set-up (the documents families fill
// out to enroll). Only the school's own people see it.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, IconButton, Skeleton, Tab, Tabs, Tooltip } from "@mui/material";
import { PageContainer, Card, Grid, Stack, Typography, Button, Link, Icon } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi, STAGES, CLOSED_STAGES, ageOn, when } from "@lib/enrollment";
import { planApi } from "@lib/plan";
import { DEFAULT_WEIGHTS, projectedClass, schoolYears, seatsFrom } from "@lib/enrollmentOutlook";
import ReenrollTab from "@components/enrollment/ReenrollTab";
import ProjectedTab from "@components/enrollment/ProjectedTab";
import TuitionTab from "@components/enrollment/TuitionTab";
import SetupTab from "@components/enrollment/SetupTab";
import AddFamilyPanel from "@components/enrollment/AddFamilyPanel";

export default function Enrollment() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const [board, setBoard] = useState(null);
  const [error, setError] = useState(null);
  const [addingTo, setAddingTo] = useState(null); // the stage whose + was pressed
  const [showClosed, setShowClosed] = useState(false);
  const [adopted, setAdopted] = useState(null);
  const [weights, setWeights] = useState(null);
  const [saving, setSaving] = useState("");
  const timer = useRef(null);
  const TABS = ["reenrollments", "admissions", "projected", "tuition", "setup"];
  const tab = TABS.includes(router.query.tab) ? router.query.tab : "reenrollments";
  const setTab = (t) => router.replace({ pathname: router.pathname, query: { ...router.query, tab: t } }, undefined, { shallow: true });

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const b = await enrollmentApi.board(schoolId);
      setBoard(b); setWeights({ ...DEFAULT_WEIGHTS, ...(b.settings?.stageWeights || {}) });
    } catch (e) { setError(e.message); }
    planApi.adopted(schoolId).then(setAdopted, () => setAdopted({ years: [] }));
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const setPct = async (id, pct) => {
    setBoard((b) => ({ ...b, children: b.children.map((c) => (c.id === id ? { ...c, reenrollPct: pct } : c)) }));
    try { await enrollmentApi.updateChild(id, { reenrollPct: pct }); } catch (e) { setError(e.message); load(); }
  };
  const setWeight = (key, value) => {
    const v = value === "" ? 0 : Math.max(0, Math.min(100, Number(value)));
    const next = { ...weights, [key]: Number.isFinite(v) ? v : 0 };
    setWeights(next); setSaving("Not saved yet…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try { await enrollmentApi.saveWeights(schoolId, next); setSaving("Saved"); } catch (e) { setSaving(""); setError(e.message); }
    }, 700);
  };

  const settings = board?.settings;
  const kids = board?.children || [];
  const projection = projectedClass(kids, weights || DEFAULT_WEIGHTS);
  const seats = seatsFrom(adopted, schoolYears().nextFallYear);
  const applyLink = settings?.slug && typeof window !== "undefined" ? `${window.location.origin}/apply/${settings.slug}` : null;

  const column = (s) => {
    // This school year's enrolled children are on Re-enrollments; Admissions is the pipeline for new families.
    const list = kids.filter((c) => c.stage === s.key && !(c.stage === "enrolled" && c.session === schoolYears().now));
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
          <Tabs value={tab} onChange={(_, t) => setTab(t)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: "1px solid #E5E5E5" }}>
            <Tab value="reenrollments" label="Re-enrollments" />
            <Tab value="admissions" label="Admissions" />
            <Tab value="projected" label={`Next year's projected class`} />
            <Tab value="tuition" label="Tuition" />
            <Tab value="setup" label="Set-up" />
          </Tabs>
        </Grid>
        {!board ? <Grid item xs={12}><Skeleton height={200} /></Grid> : tab === "reenrollments" ? (
          <Grid item xs={12}><ReenrollTab schoolId={schoolId} re={projection.re} seats={seats} onPct={setPct} /></Grid>
        ) : tab === "tuition" ? (
          <Grid item xs={12}><TuitionTab schoolId={schoolId} kids={kids} adopted={adopted} /></Grid>
        ) : tab === "setup" ? (
          <Grid item xs={12}><SetupTab schoolId={schoolId} settings={settings} onSaved={(formDocs) => setBoard((b) => ({ ...b, settings: { ...(b.settings || {}), formDocs } }))} /></Grid>
        ) : tab === "projected" ? (
          <Grid item xs={12}><ProjectedTab schoolId={schoolId} projection={projection} seats={seats} onWeight={setWeight} saving={saving} /></Grid>
        ) : (<>
        <Grid item xs={12}>
          <Alert severity="info">
            {settings?.admissions === "transparent_classroom" ? (
              <>Your school takes applications in Transparent Classroom. You can still track families here if it helps.</>
            ) : settings?.admissions === "other" ? (
              <>Your school takes applications in {settings.admissionsOther || "another system"}. Track families here as they move along.</>
            ) : settings?.admissions === "mywildflower" ? (
              applyLink && settings?.accepting ? (
                <>Families apply at <Link href={applyLink}>{applyLink}</Link> and show up here under Applied. This year&apos;s enrolled children are on Re-enrollments.</>
              ) : (
                <>Your application page isn't taking applications right now. Turn it on in <Link href={`/school/${schoolId}/settings`}>School settings</Link>.</>
              )
            ) : (
              <>Choose where families apply (Transparent Classroom, MyWildflower or something else) in <Link href={`/school/${schoolId}/settings`}>School settings</Link>.</>
            )}
          </Alert>
        </Grid>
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
        </>)}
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
