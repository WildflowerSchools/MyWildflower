// Library home ("Start here"): what staff mark essential for the reader's stage (the Stage filter starts
// at their school's stage), what the network opens most, their own resources and bookmarks, and the
// document types they can get feedback on.
// Behind the "library" beta switch.
import { useEffect, useState } from "react";
import { Stack, Box, Skeleton, Alert, Button, Chip } from "@mui/material";
import NextLink from "next/link";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { libraryApi, NOT_RUNNING, shortDate, kindLabel } from "@lib/library";
import { useLibraryFilters, filterKey } from "@lib/libraryFilters";
import LibraryFilters from "@components/library/LibraryFilters";
import { ItemGrid } from "@components/library/ItemCard";

const statusText = { pending: "waiting for review", declined: "declined" };
const roleWords = { wrote: "you wrote it", added: "you added it", submitted: "you submitted it", steward: "you are its steward" };
const roleText = (roles = []) => roles.map((r) => roleWords[r] || r).join(", ");
const SHOWN = 6;

/** A card listing some of the reader's own resources, with "Show all" past the first few. */
function MyList({ title, empty, load, ready, note, linked, href, hrefLabel }) {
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
        <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={1}>
          <Typography variant="bodyLarge" bold>
            {title}
            {rows?.length ? ` (${rows.length})` : ""}
          </Typography>
          {href && rows?.length ? (
            <Link href={href}>
              <Typography variant="bodySmall">{hrefLabel} →</Typography>
            </Link>
          ) : null}
        </Stack>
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

function SectionHead({ title, note, children }) {
  return (
    <Stack direction={{ xs: "column", md: "row" }} spacing={1} justifyContent="space-between" alignItems={{ md: "baseline" }}>
      <Stack direction="row" spacing={1.5} alignItems="baseline" flexWrap="wrap" useFlexGap>
        <Typography variant="bodyLarge" bold>
          {title}
        </Typography>
        {note ? (
          <Typography variant="bodySmall" lightened>
            {note}
          </Typography>
        ) : null}
      </Stack>
      {children}
    </Stack>
  );
}

const Library = () => {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [types, setTypes] = useState(null);
  const fk = filterKey(filters);

  const load = () =>
    libraryApi
      .home(filters)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message));

  useEffect(() => {
    if (ready) libraryApi.types().then((d) => setTypes(d.types)).catch(() => {});
  }, [ready]);

  useEffect(() => {
    if (!ready || !filters.loaded) return;
    load();
  }, [ready, filters.loaded, fk]);

  const stageName = data?.stages?.find((s) => s.key === data.stage)?.name;
  const isSchoolStage = data?.stage && data.stage === filters.schoolStage;

  return (
    <LibraryPage tab="home" heading="Explore Wildflower's Knowledge Library">
      <LibraryFilters ready={ready} stage />
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={240} /> : null}
      {data ? (
        <Stack spacing={5}>
          <Stack spacing={2}>
            <SectionHead
              title={data.stage ? `Start here for ${stageName}` : "Start here"}
              note={
                data.stage
                  ? `What staff mark essential${isSchoolStage ? " for your school's stage" : " for this stage"}.`
                  : null
              }
            >
              <Link href="/library/map">
                <Typography variant="bodySmall">Browse everything on the map →</Typography>
              </Link>
            </SectionHead>
            {data.stage ? (
              <ItemGrid
                items={data.startHere}
                context={{ from: "start_here", stage: data.stage }}
                empty="Nothing is curated for this stage yet. The map and search cover everything."
              />
            ) : (
              <Typography variant="bodyRegular" lightened>
                Choose a stage in the filter above to see where to start.
              </Typography>
            )}
          </Stack>

          <Stack spacing={2}>
            <SectionHead title="Most used" note="What the network is opening this month." />
            <ItemGrid items={data.mostUsed} context={{ from: "most_used" }} />
          </Stack>

          <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
            <MyList
                title="My resources"
                href="/library/mine"
                hrefLabel="Manage"
                empty="Resources you wrote, submitted or look after as steward will show here."
                load={() => libraryApi.myResources().then((d) => d.resources)}
                ready={ready}
                note={(r) => [roleText(r.roles), r.status !== "published" ? statusText[r.status] || r.status : null].filter(Boolean).join(" · ")}
                linked={(r) => r.status === "published"}
              />
            <MyList
                title="Bookmarks"
                empty="Bookmark a resource from its page and it will show here."
                load={() => libraryApi.bookmarks().then((d) => d.bookmarks)}
                ready={ready}
                note={(r) => [kindLabel(r), shortDate(r.dated || r.updatedAt)].filter(Boolean).join(" · ")}
                linked={() => true}
              />
          </Box>

          {types?.length ? (
            <Stack spacing={2}>
              <SectionHead title="Working on a document?" note="Get feedback on a draft against Wildflower's guidance." />
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {types.slice(0, 12).map((t) => (
                  <Chip key={t.key} label={t.name} component={NextLink} href={`/library/materials/${t.key}`} clickable variant="outlined" />
                ))}
                <Chip label={`All ${types.length} types →`} component={NextLink} href="/library/materials" clickable />
              </Stack>
            </Stack>
          ) : null}
        </Stack>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Library;
