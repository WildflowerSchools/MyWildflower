// Staff (Dec 14 2026), in three tabs:
//   Staff: current and former staff. Field Guide's staff list shows as is; the school adds details and other people.
//   Schedule: who works in which classroom on which shift, Monday to Friday.
//   Hiring: the people the school is hiring, from application through screening, interviews and references to hired.
//   Roles: how the teacher leaders divide the work of running the school (Wildflower's roles and responsibilities).
// Each person opens to their own page, which links to them in the school's payroll system (set in School settings).
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Skeleton, Tab, Tabs } from "@mui/material";
import { PageContainer, Stack, Typography, Link, Button } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { staffApi } from "@lib/staff";
import StaffList from "@components/staff/StaffList";
import ScheduleTab from "@components/staff/ScheduleTab";
import HiringBoard from "@components/staff/HiringBoard";
import RolesTab from "@components/staff/RolesTab";

const TABS = [["staff", "Staff"], ["roles", "Roles"], ["schedule", "Schedule"], ["hiring", "Hiring"]];

export default function Staff() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const tab = TABS.some(([k]) => k === router.query.tab) ? router.query.tab : "staff";
  const setTab = (t) => router.replace({ pathname: router.pathname, query: { schoolId, tab: t } }, undefined, { shallow: true });
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => { if (schoolId) staffApi.list(schoolId).then(setData, (e) => setError(e.message)); }, [schoolId]);
  useEffect(() => { load(); }, [load]);
  const home = data?.payrollHome;

  return (
    <PageContainer title="Staff">
      <Stack spacing={3}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} flexWrap="wrap">
          <Typography variant="h3" bold>Staff</Typography>
          <Stack direction="row" spacing={1}>
            {home?.url ? (
              <Link href={home.url} target="_blank" rel="noopener noreferrer">
                <Button small variant="light"><Typography variant="bodySmall" bold>Open {home.label}</Typography></Button>
              </Link>
            ) : null}
            <Link href={`/school/${schoolId}/settings?tab=staff`}>
              <Button small variant="light"><Typography variant="bodySmall" bold>{home ? "Payroll settings" : "Set up payroll"}</Typography></Button>
            </Link>
          </Stack>
        </Stack>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        <Tabs value={tab} onChange={(_, t) => setTab(t)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: "1px solid #E5E5E5" }}>
          {TABS.map(([k, l]) => <Tab key={k} value={k} label={l} />)}
        </Tabs>
        {tab === "roles" ? <RolesTab schoolId={schoolId} />
          : tab === "schedule" ? <ScheduleTab schoolId={schoolId} />
          : tab === "hiring" ? <HiringBoard schoolId={schoolId} onHired={load} />
          : !data ? <Skeleton height={300} /> : <StaffList schoolId={schoolId} data={data} onChanged={load} />}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
