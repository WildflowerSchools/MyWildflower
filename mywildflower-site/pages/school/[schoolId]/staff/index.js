// Staff (Dec 14 2026), in three tabs:
//   Staff: current and former staff. Field Guide's staff list shows as is; the school adds details and other people.
//   Schedule: who works in which classroom on which shift, Monday to Friday.
//   Hiring: the people the school is hiring, from application through screening, interviews and references to hired.
//   Roles: how the teacher leaders divide the work of running the school (Wildflower's roles and responsibilities).
//   Settings: the school's payroll system (the same settings as School settings > Staff).
// Each person opens to their own page, which links to them in the school's payroll system.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Skeleton } from "@mui/material";
import { Typography, Link, Button } from "@ui";
import AreaPage from "@components/AreaPage";
import { AreaSettings } from "@components/settings";
import useAuth from "@lib/utils/useAuth";
import { staffApi } from "@lib/staff";
import StaffList from "@components/staff/StaffList";
import ScheduleTab from "@components/staff/ScheduleTab";
import HiringBoard from "@components/staff/HiringBoard";
import RolesTab from "@components/staff/RolesTab";
import WaitNotice from "@components/WaitNotice";

const TABS = [["staff", "Staff"], ["roles", "Roles"], ["schedule", "Schedule"], ["hiring", "Hiring"], ["settings", "Settings"]];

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
    <AreaPage
      title="Staff"
      actions={home?.url ? (
        <Link href={home.url} target="_blank" rel="noopener noreferrer">
          <Button small variant="light"><Typography variant="bodySmall" bold>Open {home.label}</Typography></Button>
        </Link>
      ) : null}
      tabs={TABS}
      tab={tab}
      onTab={setTab}
    >
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      {tab === "hiring" ? <WaitNotice schoolId={schoolId} area="hiring" /> : null}
      {tab === "settings" ? <AreaSettings area="staff" schoolId={schoolId} />
        : tab === "roles" ? <RolesTab schoolId={schoolId} />
        : tab === "schedule" ? <ScheduleTab schoolId={schoolId} />
        : tab === "hiring" ? <HiringBoard schoolId={schoolId} onHired={load} />
        : !data ? <Skeleton height={300} /> : <StaffList schoolId={schoolId} data={data} onChanged={load} />}
    </AreaPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
