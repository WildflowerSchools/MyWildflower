// Library home: every job and its sub-jobs (with how many resources each holds), and search.
// Behind the "library" beta switch.
import { useEffect, useState } from "react";
import { Stack, Grid, Skeleton, Alert, Button } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { libraryApi, NOT_RUNNING, shortDate } from "@lib/library";

const statusText = { pending: "waiting for review", declined: "declined" };
const roleWords = { wrote: "you wrote it", added: "you added it", submitted: "you submitted it", steward: "you are its steward" };
const roleText = (roles = []) => roles.map((r) => roleWords[r] || r).join(", ");
const SHOWN = 6;

/** A card listing some of the reader's own resources, with "Show all" past the first few. */
function MyList({ title, empty, load, ready, note, linked }) {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!ready) return;
    load().then(setRows).catch(() => setFailed(true));
  }, [ready]);
  const shown = rows ? (all ? rows : rows.slice(0, SHOWN)) : [];
  return (
    <Card sx={{ height: "100%" }}>
      <Stack spacing={2}>
        <Typography variant="bodyLarge" bold>
          {title}
          {rows?.length ? ` (${rows.length})` : ""}
        </Typography>
        {failed ? (
          <Typography variant="bodySmall" lightened>
            This could not be loaded just now.
          </Typography>
        ) : !rows ? (
          <Skeleton variant="rounded" height={80} />
        ) : !rows.length ? (
          <Typography variant="bodySmall" lightened>
            {empty}
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {shown.map((r) => (
              <Stack key={r.id} spacing={0.25}>
                {linked(r) ? (
                  <Link href={`/library/item/${r.id}`}>
                    <Typography variant="bodyRegular">{r.title}</Typography>
                  </Link>
                ) : (
                  <Typography variant="bodyRegular">{r.title}</Typography>
                )}
                {note(r) ? (
                  <Typography variant="bodySmall" lightened>
                    {note(r)}
                  </Typography>
                ) : null}
              </Stack>
            ))}
            {rows.length > SHOWN ? (
              <Button size="small" onClick={() => setAll(!all)} sx={{ alignSelf: "flex-start" }}>
                {all ? "Show fewer" : `Show all ${rows.length}`}
              </Button>
            ) : null}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

const Library = () => {
  const { ready } = useLibraryAccess();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!ready) return;
    libraryApi.map().then(setData).catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message));
  }, [ready]);

  return (
    <LibraryPage>
      <Stack spacing={1}>
        <Typography variant="h3" bold>
          Explore Wildflower's Knowledge Library
        </Typography>
        <Typography variant="bodyRegular" lightened>
          Wildflower Wisdom: guides, templates and examples from across the network, organized by the jobs of
          starting and running a school. You are seeing this because you are testing it. Tell us what you think
          with App feedback in the menu.
        </Typography>
      </Stack>
      <Grid container spacing={3}>
        <Grid item xs={12} md={6}>
          <MyList
            title="My resources"
            empty="Resources you wrote, submitted or look after as steward will show here."
            load={() => libraryApi.myResources().then((d) => d.resources)}
            ready={ready}
            note={(r) => [roleText(r.roles), r.status !== "published" ? statusText[r.status] || r.status : null].filter(Boolean).join(" · ")}
            linked={(r) => r.status === "published"}
          />
        </Grid>
        <Grid item xs={12} md={6}>
          <MyList
            title="Bookmarks"
            empty="Bookmark a resource from its page and it will show here."
            load={() => libraryApi.bookmarks().then((d) => d.bookmarks)}
            ready={ready}
            note={(r) => [r.isSeries ? "Series" : r.contentType, shortDate(r.dated || r.updatedAt)].filter(Boolean).join(" · ")}
            linked={() => true}
          />
        </Grid>
      </Grid>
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
