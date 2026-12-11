// Library home ("Start here"): the reader's own resources and bookmarks, their stage of the journey,
// what staff mark essential for that stage, and what the network opens most.
// Behind the "library" beta switch.
import { useEffect, useState } from "react";
import { Stack, Grid, Skeleton, Alert, Button, Box, ButtonBase, Chip } from "@mui/material";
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

/** The stages of the journey as buttons; pressing the chosen one again clears it. */
function StagePicker({ stages, value, onChange, busy }) {
  return (
    <Box
      role="radiogroup"
      aria-label="Your stage"
      sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: `repeat(${stages.length}, minmax(0, 1fr))` } }}
    >
      {stages.map((s) => {
        const on = value === s.key;
        return (
          <ButtonBase
            key={s.key}
            role="radio"
            aria-checked={on}
            disabled={busy}
            onClick={() => onChange(on ? null : s.key)}
            sx={{
              display: "block",
              textAlign: "left",
              p: 2,
              borderRadius: 2,
              border: 1,
              borderColor: on ? "primary.main" : "divider",
              bgcolor: on ? "primary.main" : "background.paper",
              color: on ? "primary.contrastText" : "text.primary",
              transition: "background-color .15s",
              "&:hover": { borderColor: "primary.main" },
            }}
          >
            <Typography variant="bodyRegular" bold sx={{ color: "inherit" }}>
              {s.name}
            </Typography>
            <Typography variant="bodySmall" sx={{ color: "inherit", opacity: 0.8, display: "block", mt: 0.5 }}>
              {s.description}
            </Typography>
          </ButtonBase>
        );
      })}
    </Box>
  );
}

function SectionHead({ title, note, children }) {
  return (
    <Stack direction={{ xs: "column", md: "row" }} spacing={2} justifyContent="space-between" alignItems={{ md: "flex-end" }}>
      <Stack spacing={0.5}>
        <Typography variant="h4" bold>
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
  const [busy, setBusy] = useState(false);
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

  const chooseStage = async (stage) => {
    setBusy(true);
    try {
      await libraryApi.setStage(stage);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const stageName = data?.stages?.find((s) => s.key === data.stage)?.name;

  return (
    <LibraryPage tab="home">
      <Stack spacing={1}>
        <Typography variant="h3" bold>
          Explore Wildflower's Knowledge Library
        </Typography>
        <Typography variant="bodyRegular" lightened>
          Guides, templates and examples from across the network, organized by the jobs of starting and running a
          school. Search above, browse the <Link href="/library/map">map</Link>, or{" "}
          <Link href="/library/ask">ask a question</Link> and get an answer with sources.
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
            note={(r) => [kindLabel(r), shortDate(r.dated || r.updatedAt)].filter(Boolean).join(" · ")}
            linked={() => true}
          />
        </Grid>
      </Grid>

      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={240} /> : null}
      {data ? (
        <>
          <Stack spacing={2}>
            <SectionHead
              title={data.stage ? `You are in ${stageName}. Start with these.` : "Where are you in the journey?"}
              note={
                data.stage
                  ? "Staff mark these essential for your stage. The map has everything else. Change your stage any time."
                  : "Pick your stage and the Library will show you where to start. You can change it any time."
              }
            />
            <StagePicker stages={data.stages} value={data.stage} onChange={chooseStage} busy={busy} />
          </Stack>

          {data.stage ? (
            <Stack spacing={2}>
              <SectionHead title="Start here" note={`Staff-curated for ${stageName}.`}>
                <LibraryFilters ready={ready} />
              </SectionHead>
              <ItemGrid
                items={data.startHere}
                context={{ from: "start_here", stage: data.stage }}
                empty="Nothing is curated for this stage yet. The map and search cover everything."
              />
            </Stack>
          ) : null}

          <Stack spacing={2}>
            <SectionHead title="Most used" note="What the network is opening this month.">
              {!data.stage ? <LibraryFilters ready={ready} /> : null}
            </SectionHead>
            <ItemGrid items={data.mostUsed} context={{ from: "most_used" }} />
          </Stack>

          <Stack spacing={2}>
            <SectionHead
              title="Working on a document?"
              note="Write or upload a draft and get specific, kind feedback against what Wildflower's guidance expects."
            >
              <Button variant="contained" href="/library/materials" component={NextLink}>
                Get feedback on a draft
              </Button>
            </SectionHead>
            {types?.length ? (
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {types.slice(0, 12).map((t) => (
                  <Chip key={t.key} label={t.name} component={NextLink} href={`/library/materials/${t.key}`} clickable variant="outlined" />
                ))}
                <Chip label={`All ${types.length} types →`} component={NextLink} href="/library/materials" clickable />
              </Stack>
            ) : null}
          </Stack>

          <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
            <Button variant="outlined" href="/library/share" component={NextLink}>
              Share your materials
            </Button>
            <Button variant="outlined" href="/library/map" component={NextLink}>
              Browse the whole map
            </Button>
            <Button variant="outlined" href="/library/ask" component={NextLink}>
              Ask a question
            </Button>
          </Stack>
        </>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Library;
