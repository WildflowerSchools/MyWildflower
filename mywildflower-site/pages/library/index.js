// Library home: every job and its sub-jobs (with how many resources each holds), and search.
// Behind the "library" beta switch.
import { useEffect, useState } from "react";
import { Stack, Grid, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { libraryApi, NOT_RUNNING } from "@lib/library";

const Library = () => {
  const { ready } = useLibraryAccess();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!ready) return;
    libraryApi.map().then(setData).catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message));
  }, [ready]);

  return (
    <LibraryPage title="Library">
      <Stack spacing={1}>
        <Typography variant="h3" bold>
          Library
        </Typography>
        <Typography variant="bodyRegular" lightened>
          Wildflower Wisdom: guides, templates and examples from across the network, organized by the jobs of
          starting and running a school. You are seeing this because you are testing it. Tell us what you think
          with App feedback in the menu.
        </Typography>
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={240} /> : null}
      <Grid container spacing={3}>
        {(data?.jobs || []).map((job) => {
          const total = job.subjobs.reduce((n, s) => n + s.itemCount, 0);
          return (
            <Grid item xs={12} md={6} key={job.id}>
              <Card sx={{ height: "100%" }}>
                <Stack spacing={2}>
                  <Stack spacing={0.5}>
                    <Typography variant="bodyLarge" bold>
                      {job.name}
                    </Typography>
                    {job.description ? (
                      <Typography variant="bodySmall" lightened>
                        {job.description}
                      </Typography>
                    ) : null}
                  </Stack>
                  <Stack spacing={1}>
                    {job.subjobs.map((s) => (
                      <Stack key={s.id} direction="row" justifyContent="space-between" spacing={2}>
                        <Link href={`/library/subjob/${s.key}`}>
                          <Typography variant="bodyRegular">{s.name}</Typography>
                        </Link>
                        <Typography variant="bodySmall" lightened>
                          {s.itemCount}
                        </Typography>
                      </Stack>
                    ))}
                  </Stack>
                  <Typography variant="bodySmall" lightened>
                    {total} {total === 1 ? "resource" : "resources"}
                  </Typography>
                </Stack>
              </Card>
            </Grid>
          );
        })}
      </Grid>
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Library;
