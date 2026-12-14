// Opens a worksheet from a Startup Journey step: starts it (a one-per-school worksheet already started opens as it is)
// and goes to it.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Skeleton } from "@mui/material";
import { PageContainer, Link, Typography } from "@ui";
import useAuth from "@lib/utils/useAuth";
import useSchool from "@hooks/useSchool";
import { worksheetsApi } from "@lib/worksheets";

export default function NewWorksheet() {
  const router = useRouter();
  const { schoolId, kind } = router.query;
  useAuth("/login");
  const { data: school } = useSchool(schoolId);
  const schoolName = school?.data?.attributes?.name;
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!router.isReady || !schoolId || !kind) return;
    let live = true;
    worksheetsApi
      .start({ schoolKey: schoolId, schoolName, kind })
      .then((r) => live && router.replace(`/school/${schoolId}/documents/worksheets/${r.worksheet.id}`))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [router.isReady, schoolId, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PageContainer title="Worksheet">
      {error ? (
        <Alert severity="error">
          {error}{" "}
          <Link href={`/school/${schoolId}/documents`}>
            <Typography variant="bodySmall" highlight>
              Go to School documents
            </Typography>
          </Link>
        </Alert>
      ) : (
        <Skeleton height={300} />
      )}
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
