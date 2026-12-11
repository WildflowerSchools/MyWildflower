// "Get feedback on a draft": pick the kind of document, see the reader's drafts, and manage the school
// documents reviews and drafts draw on.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { SchoolMaterials, DraftsSection, TypeList } from "@components/library/Materials";
import { libraryApi, NOT_RUNNING } from "@lib/library";

const Materials = () => {
  const { ready } = useLibraryAccess();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ready) return;
    libraryApi.types().then(setData).catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message));
  }, [ready]);
  return (
    <LibraryPage
      tab="materials"
      heading="Get feedback on a draft"
      intro="See what good looks like, write or upload a draft, and get a review against Wildflower's guidance."
      search={false}
    >
      {ready ? <SchoolMaterials compact /> : null}
      {ready ? <DraftsSection /> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={200} /> : null}
      {data ? (
        <Stack spacing={2}>
          <Typography variant="bodyLarge" bold>
            Pick the kind of document
          </Typography>
          <TypeList data={data} href={(t) => `/library/materials/${t.key}`} />
        </Stack>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Materials;
