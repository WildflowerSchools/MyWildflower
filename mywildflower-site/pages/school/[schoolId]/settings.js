// School settings: how the school has set up MyWildflower, one tab per area (Matt, Dec 14 2026). Each tab is the same
// settings the area's own page shows in its Settings tab (components/settings): built once, shown in both places.
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import useSchool from "@hooks/useSchool";
import useAuth from "@lib/utils/useAuth";
import AreaPage from "@components/AreaPage";
import SupportAccess from "@components/settings/SupportAccess";
import { AREA_SETTINGS, OLD_TAB } from "@components/settings";

export default function SchoolSettings() {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const asked = OLD_TAB[router.query.tab] || router.query.tab;
  const tab = AREA_SETTINGS.some((a) => a.key === asked) ? asked : AREA_SETTINGS[0].key;
  const setTab = (t) => router.replace({ pathname: router.pathname, query: { schoolId, tab: t } }, undefined, { shallow: true });
  const area = AREA_SETTINGS.find((a) => a.key === tab);
  return (
    <AreaPage
      title="School settings"
      intro={`How ${schoolName || "your school"} has set up MyWildflower. Each tab is also the Settings tab on that area's own page.`}
      tabs={AREA_SETTINGS.map((a) => [a.key, a.label])}
      tab={tab}
      onTab={setTab}
    >
      {schoolId && tab === "staff" ? <SupportAccess key={schoolId} schoolId={schoolId} /> : null}
      {schoolId ? <area.Panel key={tab} schoolId={schoolId} /> : null}
    </AreaPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
