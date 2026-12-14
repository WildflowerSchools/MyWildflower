// Families (Matt, Dec 13-14 2026): the school's families and students in one place, in three tabs.
//   Students: every current student by year in the class (infants and toddlers by age), with re-enrollment as a filter
//     and a likelihood on each student who isn't in their final year.
//   Admissions: the pipeline as a kanban, inquiry to enrolled.
//   Families: every family, from first inquiry to alumni, each opening to the family's own page.
// Families are grouped from the enrollment records (children who share a main parent or guardian). Tuition and next
// year's projected class are in Finance, Tuition; the enrollment forms set-up is in School settings. For a school that
// uses Transparent Classroom, the records come from TC (components/tc/TcSyncBar.js syncs them).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Chip, Skeleton, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { PageContainer, Card, Stack, Typography, Link, Button } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { enrollmentApi, stageLabel } from "@lib/enrollment";
import { planApi } from "@lib/plan";
import { reenrollment, schoolYears, seatsFrom } from "@lib/enrollmentOutlook";
import { FAMILY_STATUS, familiesFrom } from "@lib/families";
import StudentsTab from "@components/families/StudentsTab";
import AdmissionsBoard from "@components/families/AdmissionsBoard";
import TcSyncBar from "@components/tc/TcSyncBar";

const TABS = [["students", "Students"], ["admissions", "Admissions"], ["families", "Families"]];

function FamilyList({ schoolId, all }) {
  const [show, setShow] = useState("current");
  const [find, setFind] = useState("");
  const counts = Object.fromEntries(Object.keys(FAMILY_STATUS).map((k) => [k, all.filter((f) => f.status === k).length]));
  const q = find.trim().toLowerCase();
  const list = all.filter((f) => (show === "all" || f.status === show || (show === "current" && f.status === "incoming"))
    && (!q || [f.name, f.guardian2Name, ...f.children.map((c) => c.childName)].some((x) => (x || "").toLowerCase().includes(q))));
  return (
    <Stack spacing={3}>
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
        <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}>
          <ToggleButton value="current">Enrolled ({(counts.current || 0) + (counts.incoming || 0)})</ToggleButton>
          <ToggleButton value="applying">In admissions ({counts.applying || 0})</ToggleButton>
          <ToggleButton value="alumni">Alumni ({counts.alumni || 0})</ToggleButton>
          <ToggleButton value="all">All ({all.length})</ToggleButton>
        </ToggleButtonGroup>
        <TextField size="small" placeholder="Find a family or child" value={find} onChange={(e) => setFind(e.target.value)} sx={{ minWidth: 240 }} />
      </Stack>
      {!list.length ? <Typography variant="bodySmall" lightened>No families here yet.</Typography> : (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "1fr 1fr 1fr" }, gap: 2, alignItems: "start" }}>
          {list.map((f) => (
            <Link key={f.id} href={`/school/${schoolId}/families/${f.id}`}>
              <Card size="small" sx={{ p: 2, cursor: "pointer" }}>
                <Stack spacing={0.75}>
                  <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                    <Typography variant="bodyRegular" bold highlight>{f.name}</Typography>
                    <Chip size="small" label={FAMILY_STATUS[f.status].label} color={FAMILY_STATUS[f.status].color} variant={f.status === "current" ? "filled" : "outlined"} />
                  </Stack>
                  {f.guardian2Name ? <Typography variant="bodySmall" lightened>and {f.guardian2Name}</Typography> : null}
                  {f.children.map((c) => (
                    <Typography key={c.id} variant="bodySmall">
                      {c.childName}{c.program ? ` · ${c.program.split(":")[0]}` : ""}{c.stage !== "enrolled" ? ` · ${stageLabel(c.stage)}` : ""}
                    </Typography>
                  ))}
                </Stack>
              </Card>
            </Link>
          ))}
        </Box>
      )}
    </Stack>
  );
}

export default function Families() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const tab = TABS.some(([k]) => k === router.query.tab) ? router.query.tab : "students";
  const setTab = (t) => router.replace({ pathname: router.pathname, query: { schoolId, tab: t } }, undefined, { shallow: true });
  const [board, setBoard] = useState(null);
  const [adopted, setAdopted] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try { setBoard(await enrollmentApi.board(schoolId)); } catch (e) { setError(e.message); }
    planApi.adopted(schoolId).then(setAdopted, () => setAdopted({ years: [] }));
  }, [schoolId]);
  useEffect(() => { load(); }, [load]);

  const kids = board?.children || [];
  const all = useMemo(() => familiesFrom(kids), [kids]);
  const familyOf = (childId) => all.find((f) => f.children.some((c) => c.id === childId));
  const re = reenrollment(kids);
  const seats = seatsFrom(adopted, schoolYears().nextFallYear);

  const setPct = async (id, pct) => {
    setBoard((b) => ({ ...b, children: b.children.map((c) => (c.id === id ? { ...c, reenrollPct: pct } : c)) }));
    try { await enrollmentApi.updateChild(id, { reenrollPct: pct }); } catch (e) { setError(e.message); load(); }
  };

  return (
    <PageContainer title="Families">
      <Stack spacing={3}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} flexWrap="wrap">
          <Typography variant="h3" bold>Families</Typography>
          <Stack direction="row" spacing={1}>
            <Link href={`/school/${schoolId}/finance/tuition?view=families`}>
              <Button small variant="light"><Typography variant="bodySmall" bold>Tuition and next year's class</Typography></Button>
            </Link>
            <Link href={`/school/${schoolId}/settings`}>
              <Button small variant="light"><Typography variant="bodySmall" bold>Application settings</Typography></Button>
            </Link>
          </Stack>
        </Stack>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {board?.settings?.admissions === "transparent_classroom" ? <TcSyncBar schoolId={schoolId} onSynced={load} /> : null}
        <Tabs value={tab} onChange={(_, t) => setTab(t)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: "1px solid #E5E5E5" }}>
          {TABS.map(([k, l]) => <Tab key={k} value={k} label={l} />)}
        </Tabs>
        {!board ? <Skeleton height={300} /> : tab === "students" ? (
          <StudentsTab schoolId={schoolId} re={re} seats={seats} onPct={setPct} familyOf={familyOf} />
        ) : tab === "admissions" ? (
          <AdmissionsBoard schoolId={schoolId} board={board} />
        ) : (
          <FamilyList schoolId={schoolId} all={all} />
        )}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
