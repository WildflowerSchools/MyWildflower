// The Library map: a stage rail on top, the jobs on the left, and the chosen job's sub-jobs with their
// best resources on the right. Stage and job are kept in the address, so a view can be shared.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert, Box, ButtonBase, Chip } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import LibraryFilters from "@components/library/LibraryFilters";
import ItemCard from "@components/library/ItemCard";
import { useLibraryFilters, filterKey } from "@lib/libraryFilters";
import { libraryApi, NOT_RUNNING } from "@lib/library";

const q1 = (v) => (typeof v === "string" ? v : "");

function RailButton({ on, title, note, onClick }) {
  return (
    <ButtonBase
      onClick={onClick}
      aria-pressed={on}
      sx={{
        display: "block",
        textAlign: "left",
        px: 2,
        py: 1.25,
        borderRadius: 2,
        border: 1,
        borderColor: on ? "primary.main" : "divider",
        bgcolor: on ? "primary.main" : "background.paper",
        color: on ? "primary.contrastText" : "text.primary",
        "&:hover": { borderColor: "primary.main" },
      }}
    >
      <Typography variant="bodyRegular" bold sx={{ color: "inherit", display: "block" }}>
        {title}
      </Typography>
      <Typography variant="bodySmall" sx={{ color: "inherit", opacity: 0.8 }}>
        {note}
      </Typography>
    </ButtonBase>
  );
}

const MapPage = () => {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  const router = useRouter();
  const fk = filterKey(filters);
  const [map, setMap] = useState(null);
  const [job, setJob] = useState(null);
  const [error, setError] = useState(null);

  const stages = map?.stages || [];
  const stage = stages.some((s) => s.key === q1(router.query.stage)) ? q1(router.query.stage) : "";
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

  const counts = map?.stageCounts || {};
  const stageName = (k) => stages.find((s) => s.key === k)?.name || k;
  const visibleSubs = (job?.job?.key === jobKey ? job.subjobs : []).filter((s) => !stage || (s.stages || []).includes(stage));

  return (
    <LibraryPage tab="map" crumbs={[{ label: "Map" }]}>
      <Stack spacing={1}>
        <Typography variant="h3" bold>
          {stage ? `What is in front of you in ${stageName(stage)}` : "Everything, organized by the job in front of you"}
        </Typography>
        <Typography variant="bodyRegular" lightened>
          Pick a stage to narrow the map to what applies now. Pick a job to see its sub-jobs with the best resources in
          each.
        </Typography>
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!map && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {map ? (
        <>
          <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", md: `repeat(${stages.length + 1}, minmax(0, 1fr))` } }}>
            <RailButton on={!stage} title="All stages" note="every resource" onClick={() => set({ stage: "" })} />
            {stages.map((s) => (
              <RailButton
                key={s.key}
                on={stage === s.key}
                title={s.name}
                note={`${counts[s.key] || 0} resources`}
                onClick={() => set({ stage: s.key })}
              />
            ))}
          </Box>
          <LibraryFilters ready={ready} />
          <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "260px minmax(0, 1fr)" }, alignItems: "start" }}>
            <Box component="nav" aria-label="Jobs" sx={{ position: { md: "sticky" }, top: { md: 16 } }}>
            <Card size="small">
              <Stack spacing={0.5}>
                <Typography variant="bodySmall" lightened bold sx={{ px: 1, pb: 0.5 }}>
                  Jobs
                </Typography>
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
                        px: 1,
                        py: 0.75,
                        borderRadius: 1,
                        bgcolor: on ? "action.selected" : "transparent",
                        "&:hover": { bgcolor: "action.hover" },
                      }}
                    >
                      <Typography variant="bodySmall" bold={on}>
                        {j.name}
                      </Typography>
                      <Typography variant="bodySmall" lightened>
                        {n}
                      </Typography>
                    </ButtonBase>
                  );
                })}
              </Stack>
            </Card>
            </Box>
            <Stack spacing={3}>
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
                        <Stack direction="row" spacing={1} alignItems="baseline" flexWrap="wrap">
                          <Link href={`/library/subjob/${s.key}`}>
                            <Typography variant="bodyLarge" bold>
                              {s.name}
                            </Typography>
                          </Link>
                          {s.stages?.length ? (
                            <Typography variant="bodySmall" lightened>
                              {s.stages.map(stageName).join(" · ")}
                            </Typography>
                          ) : null}
                        </Stack>
                        <Link href={`/library/subjob/${s.key}`}>
                          <Typography variant="bodySmall" sx={{ whiteSpace: "nowrap" }}>
                            All {s.itemCount} →
                          </Typography>
                        </Link>
                      </Stack>
                      {s.items.length ? (
                        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "repeat(3, minmax(0, 1fr))" } }}>
                          {s.items.map((it) => (
                            <ItemCard key={it.id} item={it} context={{ from: "map", subjob: s.key }} showWhy={false} />
                          ))}
                        </Box>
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
        </>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default MapPage;
