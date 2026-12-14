// Wisdom's Documents tab (the map): the filter row (Stage starts at the reader's school's stage), the jobs on the left,
// and the chosen job's sub-jobs with their best resources on the right. The job is kept in the address.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert, Box, ButtonBase, Chip } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import LibraryFilters from "@components/library/LibraryFilters";
import { ItemGrid } from "@components/library/ItemCard";
import { useLibraryFilters, filterKey } from "@lib/libraryFilters";
import { libraryApi, NOT_RUNNING } from "@lib/library";
import MyShelf from "@components/library/MyShelf";

const q1 = (v) => (typeof v === "string" ? v : "");

const MapPage = () => {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  const router = useRouter();
  const fk = filterKey(filters);
  const [map, setMap] = useState(null);
  const [job, setJob] = useState(null);
  const [error, setError] = useState(null);

  const stage = filters.stage || "";
  const jobs = (map?.jobs || []).filter((j) => !stage || j.subjobs.some((s) => (s.stages || []).includes(stage)));
  const jobKey = jobs.some((j) => j.key === q1(router.query.job)) ? q1(router.query.job) : jobs[0]?.key || "";

  useEffect(() => {
    if (!ready || !filters.loaded) return;
    libraryApi
      .map(filters)
      .then(setMap)
      .catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message));
  }, [ready, filters.loaded, fk]);

  useEffect(() => {
    if (!jobKey) return;
    let live = true;
    libraryApi
      .job(jobKey, filters)
      .then((d) => live && setJob(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [jobKey, fk]);

  const set = (patch) => {
    const query = { ...router.query, ...patch };
    Object.keys(query).forEach((k) => !query[k] && delete query[k]);
    router.replace({ pathname: router.pathname, query }, undefined, { shallow: true, scroll: false });
  };

  const visibleSubs = (job?.job?.key === jobKey ? job.subjobs : []).filter((s) => !stage || (s.stages || []).includes(stage));

  return (
    <LibraryPage tab="map" heading="Documents, organized by the job in front of you">
      <LibraryFilters ready={ready} stage />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!map && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {map ? (
        <>
          <Box sx={{ display: "grid", gap: 4, gridTemplateColumns: { xs: "1fr", md: "240px minmax(0, 1fr)" }, alignItems: "start" }}>
            <Box component="nav" aria-label="Jobs" sx={{ position: { md: "sticky" }, top: { md: 16 } }}>
              <Stack spacing={0.25}>
                {jobs.map((j) => {
                  const n = j.subjobs.filter((s) => !stage || (s.stages || []).includes(stage)).reduce((a, s) => a + s.itemCount, 0);
                  const on = j.key === jobKey;
                  return (
                    <ButtonBase
                      key={j.key}
                      onClick={() => set({ job: j.key })}
                      aria-current={on ? "true" : undefined}
                      sx={{
                        justifyContent: "space-between",
                        textAlign: "left",
                        gap: 1,
                        px: 1.5,
                        py: 1,
                        borderRadius: 2,
                        bgcolor: on ? "action.selected" : "transparent",
                        "&:hover": { bgcolor: "action.hover" },
                      }}
                    >
                      <Typography variant="bodyRegular" bold={on}>
                        {j.name}
                      </Typography>
                      <Typography variant="bodySmall" lightened>
                        {n}
                      </Typography>
                    </ButtonBase>
                  );
                })}
                {!jobs.length ? (
                  <Typography variant="bodySmall" lightened>
                    No jobs apply in this stage.
                  </Typography>
                ) : null}
              </Stack>
            </Box>
            <Stack spacing={4}>
              {!job || job.job.key !== jobKey ? (
                <Skeleton variant="rounded" height={320} />
              ) : (
                <>
                  <Stack spacing={0.5}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="h4" bold>
                        {job.job.name}
                      </Typography>
                      {job.job.staffOnly ? <Chip size="small" label="Foundation partners" /> : null}
                    </Stack>
                    {job.job.description ? (
                      <Typography variant="bodyRegular" lightened>
                        {job.job.description}
                      </Typography>
                    ) : null}
                  </Stack>
                  {visibleSubs.map((s) => (
                    <Stack key={s.key} spacing={1.5}>
                      <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={2}>
                        <Link href={`/library/subjob/${s.key}`}>
                          <Typography variant="bodyLarge" bold>
                            {s.name}
                          </Typography>
                        </Link>
                        <Link href={`/library/subjob/${s.key}`}>
                          <Typography variant="bodySmall" sx={{ whiteSpace: "nowrap" }}>
                            All {s.itemCount} →
                          </Typography>
                        </Link>
                      </Stack>
                      {s.items.length ? (
                        <ItemGrid items={s.items} context={{ from: "map", subjob: s.key }} showWhy={false} seriesAs="group" />
                      ) : (
                        <Typography variant="bodySmall" lightened>
                          Nothing placed here yet.
                        </Typography>
                      )}
                    </Stack>
                  ))}
                  {!visibleSubs.length ? (
                    <Typography variant="bodyRegular" lightened>
                      No sub-jobs of this job apply in this stage.
                    </Typography>
                  ) : null}
                </>
              )}
            </Stack>
          </Box>
          <MyShelf ready={ready} />
        </>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default MapPage;
