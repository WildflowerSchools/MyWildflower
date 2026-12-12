import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";

import useSchool from "@hooks/useSchool";
import useSelectedWorkflow from "@hooks/useSelectedWorkflow";
import OpenSchoolHome from "@components/school/OpenSchoolHome";
import { PageContainer } from "@ui";

// The open school's home at its checklist's own address. /school/[schoolId] shows the same page
// for an open school; this address stays for links made before that.
const OpenSchool = () => {
  const router = useRouter();
  const { workflow, schoolId } = router.query;
  const { data: school, isLoading } = useSchool(schoolId);
  // The school's Startup Journey (the workflow that does not repeat), for looking back at it.
  const { selectedWorkflow: ssj } = useSelectedWorkflow(school?.data?.attributes?.workflowIds, false);

  if (isLoading && !school) return <PageContainer isLoading={true} />;
  return (
    <PageContainer>
      <OpenSchoolHome schoolId={schoolId} workflow={workflow} ssjWorkflowId={ssj?.id} school={school?.data} />
    </PageContainer>
  );
};

export default OpenSchool;

export async function getServerSideProps({ locale }) {
  return {
    props: {
      ...(await serverSideTranslations(locale, ["common"])),
    },
  };
}
