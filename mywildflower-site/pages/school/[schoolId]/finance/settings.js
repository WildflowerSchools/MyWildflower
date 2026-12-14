// Finance > Settings: the school's QuickBooks, Stripe and Gusto connections and where tuition billing is set. The same
// settings are in School settings > Finance (components/settings/FinanceSettings.js).
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import FinanceFrame from "@components/finance/FinanceFrame";
import { AreaSettings } from "@components/settings";
import WaitNotice from "@components/WaitNotice";

export default function FinanceSettingsPage() {
  const { schoolId } = useRouter().query;
  return (
    <FinanceFrame tab="/settings" sample={false}>
      <WaitNotice schoolId={schoolId} area="finance" />
      <AreaSettings area="finance" schoolId={schoolId} />
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
