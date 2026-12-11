// "Get feedback on a draft": pick the kind of document, see the reader's drafts, and manage the school
// documents reviews and drafts draw on.
import { useEffect, useState } from "react";
import { Stack, Alert, Skeleton, Box } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { SchoolMaterials, DraftsSection, TypeTile, groupTypes } from "@components/library/Materials";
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
      intro="Pick the kind of document you are working on to see what good looks like, write or upload a draft, and get a review against Wildflower's guidance."
      search={false}
    >
      {ready ? <SchoolMaterials compact /> : null}
      {ready ? <DraftsSection /> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={200} /> : null}
      {data
        ? groupTypes(data).map((g) => (
            <Stack key={g.job.key} spacing={1.5}>
              <Typography variant="bodyLarge" bold>
                {g.job.name}
              </Typography>
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" } }}>
                {g.types.map((t) => (
                  <TypeTile key={t.id} t={t} href={`/library/materials/${t.key}`} />
                ))}
              </Box>
            </Stack>
          ))
        : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Materials;
