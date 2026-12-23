// One Library resource: its text, files and linked Google files; the series it belongs to; where it
// sits on the map; "Was this helpful?" with counts; a flag for staff; bookmarks; and details.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert, Button, Box, TextField } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link, Chip as UiChip } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { ItemGrid } from "@components/library/ItemCard";
import { useIsStaff } from "@components/library/StaffPage";
import { StaffItemBar } from "@components/library/StaffKit";
import { resolutionsApi } from "@lib/resolutions";
import { libraryApi, fullDate, kindLabel } from "@lib/library";

const mb = (b) => (b ? ` · ${(b / 1024 / 1024).toFixed(1)} MB` : "");
const docLabel = (k) => (k === "spreadsheets" ? "Google Sheet" : k === "presentation" ? "Google Slides" : "Google Doc");
const embedUrl = (d) => {
  const id = d.url.match(/\/d\/([A-Za-z0-9_-]+)/)?.[1] || "";
  return d.kind === "presentation"
    ? `https://docs.google.com/presentation/d/${id}/embed?start=false&loop=false`
    : `https://docs.google.com/${d.kind}/d/${id}/preview`;
};

const docSx = {
  lineHeight: 1.6,
  overflowWrap: "anywhere",
  "& img, & video": { maxWidth: "100%", height: "auto", borderRadius: 1 },
  "& iframe": { width: "100%", minHeight: 480, border: 0, borderRadius: 1 },
  "& figure": { m: 0, my: 2 },
  "& figcaption": { fontSize: 13, color: "text.secondary", mt: 0.5 },
  "& table": { borderCollapse: "collapse", width: "100%", my: 2 },
  "& td, & th": { border: "1px solid #ddd", p: 1, verticalAlign: "top" },
  "& a": { color: "primary.main" },
  "& h1, & h2, & h3": { mt: 3, mb: 1 },
};

/** "Originally created by A; stewarded by B", with the author linked to their Network profile when known. */
function Credit({ author, personId, steward }) {
  if (!author) return steward ? `Stewarded by ${steward}` : null;
  const name = personId ? (
    <Link href={`/network/people/${personId}`} style={{ color: "inherit", textDecoration: "underline" }}>
      {author}
    </Link>
  ) : (
    author
  );
  return steward ? (
    <>
      Originally created by {name}; stewarded by {steward}
    </>
  ) : (
    name
  );
}

/** Live or snapshot, in a few words for the line under the title. */
function provenanceLabel(p) {
  if (!p) return null;
  const when = p.at ? fullDate(p.at) : null;
  if (p.mode === "live") return `Live from ${p.app}${when ? `, updated ${when}` : ""}`;
  if (p.mode === "snapshot")
    return `Snapshot${p.from ? ` copied from ${p.from}` : ""}${when ? ` on ${when}` : ""}, kept in Wisdom`;
  if (p.mode === "held") return "Written in Wisdom";
  if (p.mode === "file") return when ? `File, added ${when}` : "File";
  return null;
}

/** Where a series sits in its course (a series of series): its module number and the modules either side. */
function courseSpot(nav) {
  const c = nav?.course;
  if (!c) return null;
  const m = c.modules.findIndex((x) => x.id === nav.seriesId);
  if (m < 0) return null;
  // The next module that has lessons, and the last lesson of the module before.
  const nextModule = c.modules.slice(m + 1).find((x) => x.parts.length) || null;
  const prevModule = [...c.modules.slice(0, m)].reverse().find((x) => x.parts.length) || null;
  return { course: c, m, count: c.modules.length, nextModule, prevModule };
}

/** Where this part sits in its series: "Part 3 of 6 in <series>", with the previous part (or the series) and the next.
 * In a course the next link runs on into the next module, and the line names the module and the course. */
function SeriesTop({ nav, idx }) {
  const spot = courseSpot(nav);
  const prev = idx > 0 ? nav.posts[idx - 1] : null;
  const next = nav.posts[idx + 1] || null;
  const prevLesson = !prev && spot?.prevModule ? spot.prevModule.parts[spot.prevModule.parts.length - 1] : null;
  const nextLesson = !next && spot?.nextModule ? spot.nextModule.parts[0] : null;
  return (
    <Stack spacing={0.75}>
      {spot ? (
        <Typography variant="bodySmall" lightened>
          Module {spot.m + 1} of {spot.count} in{" "}
          <Link href={`/library/item/${spot.course.id}`}>{spot.course.title}</Link>
        </Typography>
      ) : null}
      <Typography variant="bodyRegular">
        <Box component="span" sx={{ color: "primary.main", fontWeight: 700 }}>
          Part {idx + 1} of {nav.posts.length}
        </Box>{" "}
        in {spot ? "the module" : "the series"} <Link href={`/library/item/${nav.seriesId}`}>{nav.seriesTitle}</Link>
      </Typography>
      <Stack direction="row" spacing={2} justifyContent="space-between" flexWrap="wrap" useFlexGap>
        {prev ? (
          <Link href={`/library/item/${prev.id}`}>
            <Typography variant="bodySmall">
              ← Part {idx}: {prev.title}
            </Typography>
          </Link>
        ) : prevLesson ? (
          <Link href={`/library/item/${prevLesson.id}`}>
            <Typography variant="bodySmall">← Previous module: {prevLesson.title}</Typography>
          </Link>
        ) : (
          <Link href={`/library/item/${nav.seriesId}`}>
            <Typography variant="bodySmall">← {spot ? "Module overview" : "Series overview"}</Typography>
          </Link>
        )}
        {next ? (
          <Link href={`/library/item/${next.id}`}>
            <Typography variant="bodySmall">
              Part {idx + 2}: {next.title} →
            </Typography>
          </Link>
        ) : nextLesson ? (
          <Link href={`/library/item/${nextLesson.id}`}>
            <Typography variant="bodySmall">
              Next module, {spot.nextModule.title}: {nextLesson.title} →
            </Typography>
          </Link>
        ) : null}
      </Stack>
    </Stack>
  );
}

/** A course's contents: each module with its lessons, numbered, so the whole course reads as one outline. */
function CourseContents({ modules }) {
  return (
    <Stack spacing={2} component="ol" sx={{ pl: 0, m: 0, listStyle: "none" }}>
      {modules.map((mod, i) => (
        <Box component="li" key={mod.id} sx={{ border: 1, borderColor: "grey.200", borderRadius: 2, p: 2 }}>
          <Typography variant="bodyRegular" bold>
            {mod.lessons?.length ? `Module ${modules.slice(0, i + 1).filter((x) => x.lessons?.length).length}: ` : ""}
            <Link href={`/library/item/${mod.id}`}>{mod.title}</Link>
          </Typography>
          {mod.description && mod.description !== mod.title ? (
            <Typography variant="bodySmall" lightened>
              {mod.description}
            </Typography>
          ) : null}
          {mod.lessons?.length ? (
            <Box component="ol" sx={{ mt: 1, mb: 0, pl: 3 }}>
              {mod.lessons.map((l) => (
                <li key={l.id}>
                  <Link href={`/library/item/${l.id}`}>
                    <Typography variant="bodySmall" component="span">
                      {l.title}
                    </Typography>
                  </Link>
                </li>
              ))}
            </Box>
          ) : null}
        </Box>
      ))}
    </Stack>
  );
}

/** A numbered link for every part of the series; the part on screen is highlighted and not a link. */
function SeriesPager({ nav, idx }) {
  const spot = courseSpot(nav);
  const box = {
    minWidth: 36,
    height: 36,
    px: 1,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 1,
    border: 1,
    fontSize: 14,
  };
  return (
    <Card>
      <Stack spacing={1.5}>
        <Typography variant="bodyRegular">
          <b>{spot ? `Parts in module ${spot.m + 1}` : "Parts in this series"}</b> ·{" "}
          <Link href={`/library/item/${nav.seriesId}`}>{nav.seriesTitle}</Link>
        </Typography>
        <Stack component="nav" aria-label="Parts in this series" direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {nav.posts.map((p, i) =>
            i === idx ? (
              <Box
                key={p.id}
                aria-current="page"
                title={p.title}
                sx={{ ...box, borderColor: "primary.main", bgcolor: "primary.main", color: "#fff", fontWeight: 700 }}
              >
                {i + 1}
              </Box>
            ) : (
              <Link
                key={p.id}
                href={`/library/item/${p.id}`}
                title={`Part ${i + 1}: ${p.title}`}
                style={{ textDecoration: "none" }}
              >
                <Box
                  sx={{
                    ...box,
                    borderColor: "grey.300",
                    color: "text.primary",
                    "&:hover": { borderColor: "primary.main", color: "primary.main" },
                  }}
                >
                  {i + 1}
                </Box>
              </Link>
            ),
          )}
        </Stack>
        {nav.posts[idx + 1] ? (
          <Link href={`/library/item/${nav.posts[idx + 1].id}`}>
            <Typography variant="bodySmall">
              Next: Part {idx + 2}, {nav.posts[idx + 1].title} →
            </Typography>
          </Link>
        ) : spot?.nextModule ? (
          <Link href={`/library/item/${spot.nextModule.parts[0].id}`}>
            <Typography variant="bodySmall">
              Next module, {spot.nextModule.title}: {spot.nextModule.parts[0].title} →
            </Typography>
          </Link>
        ) : (
          <Typography variant="bodySmall" lightened>
            {spot ? "This is the last part of the course." : "This is the last part."}
          </Typography>
        )}
      </Stack>
    </Card>
  );
}

const Body = ({ html }) => (
  // Sanitized by the Library server when the resource was stored.
  <Box sx={docSx} dangerouslySetInnerHTML={{ __html: html }} />
);

/** A file shown in place: picture, video, sound or document, with Open in Google and Download. */
function Media({ a }) {
  return (
    <Box component="figure" sx={{ ...docSx, m: 0 }}>
      {a.kind === "image" ? (
        <img src={a.src} alt={a.name} loading="lazy" />
      ) : a.kind === "video" ? (
        <video src={a.src} controls preload="metadata" style={{ width: "100%" }} />
      ) : a.kind === "audio" ? (
        <audio src={a.src} controls preload="metadata" style={{ width: "100%" }} />
      ) : a.kind === "document" ? (
        <iframe src={a.src} title={a.name} loading="lazy" />
      ) : null}
      <Stack component="figcaption" direction="row" spacing={1.5} flexWrap="wrap" useFlexGap alignItems="baseline">
        <Typography variant="bodySmall" bold>
          {a.name}
        </Typography>
        <Typography variant="bodySmall" lightened>
          {a.kind}
          {mb(a.bytes)}
        </Typography>
        {a.openUrl ? (
          <a href={a.openUrl} target="_blank" rel="noopener noreferrer">
            <Typography variant="bodySmall">Open in Google</Typography>
          </a>
        ) : null}
        <a href={`${a.src}?download=1`}>
          <Typography variant="bodySmall">Download</Typography>
        </a>
      </Stack>
    </Box>
  );
}

/** Why a page has nothing on it: empty at the source, an unanswered question, or a failed import. */
function EmptyBody({ item }) {
  const external = item.url && !item.url.startsWith("/");
  const why = item.importError
    ? `The last attempt to bring this across failed: ${item.importError}`
    : item.kind === "question"
      ? "This question was asked in Connected but carries no explanation of its own, and nobody has answered it yet."
      : "There is nothing stored for this beyond its title: no text, files or links. It is empty at the source rather than having failed to come across.";
  return (
    <Alert severity="info">
      <Typography variant="bodyRegular" bold>
        Nothing to show here yet
      </Typography>
      <Typography variant="bodySmall">
        {why}{" "}
        {external ? (
          <a href={item.url} target="_blank" rel="noopener noreferrer">
            Open it at the source
          </a>
        ) : null}
      </Typography>
    </Alert>
  );
}

/** True when the body already says the description (most imported posts open with it). */
const bodyRepeats = (it) => {
  if (!it.bodyHtml || !it.description) return false;
  const norm = (t) =>
    t
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z#0-9]+;/gi, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  return norm(it.bodyHtml).includes(norm(it.description).slice(0, 80));
};

const Side = ({ title, children }) => (
  <Stack spacing={1}>
    <Typography variant="bodyRegular" bold>
      {title}
    </Typography>
    {children}
  </Stack>
);

const Item = () => {
  const { ready } = useLibraryAccess();
  const { staff } = useIsStaff(ready);
  const { id } = useRouter().query;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);
  const [flagState, setFlagState] = useState(null);
  const [flagNote, setFlagNote] = useState("");

  useEffect(() => {
    if (!ready || !id) return;
    setData(null);
    setError(null);
    libraryApi
      .item(id)
      .then(setData)
      .catch((e) => setError(e.status === 404 ? "This resource was not found." : e.message));
    setSaved(null);
    setFlagState(null);
    window.scrollTo(0, 0);
    libraryApi
      .isBookmarked(id)
      .then((d) => setSaved(d.bookmarked))
      .catch(() => setSaved(null));
  }, [ready, id]);

  const toggleSaved = async () => {
    const next = !saved;
    setSaved(next);
    try {
      await libraryApi.setBookmark(id, next);
    } catch {
      setSaved(!next);
    }
  };

  const it = data?.item;
  const placements = data?.placements || [];
  const primary = placements.find((p) => p.isPrimary) || placements[0];
  const votes = data?.votes || { yes: 0, no: 0, mine: null };

  const rate = async (helpful) => {
    const kind = helpful ? "helpful_yes" : "helpful_no";
    if (votes.mine === kind) return;
    const before = data;
    setData({
      ...data,
      votes: {
        yes: votes.yes + (helpful ? 1 : 0) - (votes.mine === "helpful_yes" ? 1 : 0),
        no: votes.no + (helpful ? 0 : 1) - (votes.mine === "helpful_no" ? 1 : 0),
        mine: kind,
      },
    });
    try {
      await libraryApi.rate(it.id, helpful);
    } catch {
      setData(before);
    }
  };

  const sendFlag = async () => {
    setFlagState("sending");
    try {
      await libraryApi.flag(it.id, flagNote.trim());
      setData({ ...data, item: { ...it, flagged: true } });
      setFlagState(null);
      setFlagNote("");
    } catch (e) {
      setFlagState({ error: e.message });
    }
  };

  // Files shown inside the text, and the video at the top, are not repeated below it.
  const rest = it
    ? it.attachments.filter((a) => !(it.bodyHtml || "").includes(`"${a.src}"`) && a.key !== it.primaryVideo?.key)
    : [];
  const images = rest.filter((a) => a.kind === "image");
  const files = rest.filter((a) => a.kind !== "image");
  const linkedDocs = it?.linkedDocs || [];
  const isSeries = it && (it.isSeries || it.kind === "series" || it.native?.kind === "series");
  // The first series this resource is a part of (a resource is rarely in more than one).
  const nav = (it?.seriesNav || []).find((sn) => sn.posts.some((p) => p.current)) || null;
  const navIdx = nav ? nav.posts.findIndex((p) => p.current) : -1;
  const contents = (it?.contents || []).map((c, i, all) => ({
    ...c,
    partOf: { id: it.id, title: null, index: i + 1, count: all.length },
  }));
  const nativeStatus = it?.native?.status;

  return (
    <LibraryPage
      tab="map"
      heading={it?.title}
      search={false}
      actions={
        it ? (
          <>
            {it.native && (it.native.kind === "google" || it.native.kind === "file") && it.url ? (
              <Button size="small" variant="outlined" href={it.url} target="_blank" rel="noopener noreferrer">
                Open in Google
              </Button>
            ) : null}
            {it.canEdit && !staff ? (
              <Button size="small" variant="outlined" href={`/library/mine/${it.id}`}>
                Edit
              </Button>
            ) : null}
            {saved === null ? null : (
              <Button size="small" variant={saved ? "contained" : "outlined"} onClick={toggleSaved}>
                {saved ? "Bookmarked" : "Bookmark"}
              </Button>
            )}
          </>
        ) : null
      }
      crumbs={
        primary
          ? [
              { label: primary.jobName, href: `/library/map?job=${primary.jobKey}` },
              { label: primary.name, href: `/library/subjob/${primary.key}` },
            ]
          : [{ label: "Map", href: "/library/map" }]
      }
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {it ? (
        <>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: -1.5 }}>
            <Typography variant="bodySmall" lightened>
              {[
                kindLabel(it),
                <Credit
                  key="credit"
                  author={it.native?.author?.name || it.authorName || null}
                  personId={it.authorPersonId}
                  steward={it.steward}
                />,
                it.publishedAt ? `Published ${fullDate(it.publishedAt)}` : null,
                it.updatedAt && fullDate(it.updatedAt) !== fullDate(it.publishedAt)
                  ? `updated ${fullDate(it.updatedAt)}`
                  : null,
                provenanceLabel(it.provenance),
              ]
                .filter((x) => x && (typeof x === "string" || x.props.author || x.props.steward))
                .map((x, i) => (
                  <span key={i}>
                    {i ? " · " : ""}
                    {x}
                  </span>
                ))}
            </Typography>
            {it.curation === "essential" ? <UiChip size="small" variant="primary" label="Essential" /> : null}
            {it.curation === "recommended" ? <UiChip size="small" label="Staff pick" /> : null}
            {it.language === "es" ? <UiChip size="small" label="Español" /> : null}
            {(it.regions || []).map((r) => (
              <UiChip key={r} size="small" label={r.toUpperCase()} />
            ))}
          </Stack>

          {nativeStatus && nativeStatus !== "published" ? (
            <Alert severity="info">{nativeStatus === "pending" ? "Waiting for staff review" : "Not published"}</Alert>
          ) : null}

          <MovedToBoardCatalog item={it} />

          {staff ? <StaffItemBar item={it} /> : null}

          {staff && it.provenance?.sourceChangedAt ? (
            <Alert severity="warning">
              The Google Doc this was copied from has changed since the copy (last change{" "}
              {fullDate(it.provenance.sourceChangedAt)}).{" "}
              {it.provenance.sourceUrl ? (
                <a href={it.provenance.sourceUrl} target="_blank" rel="noreferrer">
                  Open the source
                </a>
              ) : null}{" "}
              and bring over anything that should be here. Only staff see this.
            </Alert>
          ) : null}

          {nav ? <SeriesTop nav={nav} idx={navIdx} /> : null}

          <Box
            sx={{
              display: "grid",
              gap: 3,
              gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 320px" },
              alignItems: "start",
            }}
          >
            <Stack spacing={3}>
              <Card>
                <Stack spacing={2}>
                  {it.primaryVideo ? <Media a={it.primaryVideo} /> : null}
                  {it.description && it.description !== it.title && !bodyRepeats(it) ? (
                    <Typography variant="bodyLarge">{it.description}</Typography>
                  ) : null}
                  {it.bodyHtml ? <Body html={it.bodyHtml} /> : null}
                  {images.map((a) => (
                    <Media key={a.key} a={a} />
                  ))}
                  {isSeries && contents.length ? (
                    contents.some((c) => c.lessons?.length) ? (
                      <Stack spacing={1.5}>
                        <Typography variant="bodyLarge" bold>
                          What this course covers, in order
                        </Typography>
                        <CourseContents modules={contents} />
                      </Stack>
                    ) : (
                      <Stack spacing={1.5}>
                        <Typography variant="bodyLarge" bold>
                          The {contents.length} parts of this series, in order
                        </Typography>
                        <ItemGrid items={contents} context={{ from: "series" }} />
                      </Stack>
                    )
                  ) : null}
                  {!it.bodyHtml && !it.attachments.length && !linkedDocs.length && !it.contents?.length ? (
                    it.linkOnly && it.url ? (
                      <Stack spacing={1} alignItems="flex-start">
                        <Typography variant="bodyRegular">This resource lives outside the Library.</Typography>
                        <Button variant="contained" href={it.url} target="_blank" rel="noopener noreferrer">
                          Open it
                        </Button>
                      </Stack>
                    ) : (
                      <EmptyBody item={it} />
                    )
                  ) : null}
                </Stack>
              </Card>
              {files.length ? (
                <Card>
                  <Stack spacing={2}>
                    <Typography variant="bodyLarge" bold>
                      Files
                    </Typography>
                    {files.map((a) => (
                      <Media key={a.key} a={a} />
                    ))}
                  </Stack>
                </Card>
              ) : null}
              {linkedDocs.length ? (
                <Card>
                  <Stack spacing={2}>
                    <Typography variant="bodyLarge" bold>
                      Linked Google files
                    </Typography>
                    {linkedDocs.map((d, i) => (
                      <Box component="figure" key={i} sx={{ ...docSx, m: 0 }}>
                        <iframe src={embedUrl(d)} title={docLabel(d.kind)} loading="lazy" allowFullScreen />
                        <figcaption>
                          <a href={d.url} target="_blank" rel="noopener noreferrer">
                            {docLabel(d.kind)} ↗
                          </a>
                          {d.status === "private" ? " · shared privately; you may need to request access" : null}
                        </figcaption>
                      </Box>
                    ))}
                  </Stack>
                </Card>
              ) : null}
              {nav ? <SeriesPager nav={nav} idx={navIdx} /> : null}
            </Stack>

            <Card sx={{ position: { lg: "sticky" }, top: { lg: 16 } }}>
              <Stack spacing={3}>
                {it.summary ? (
                  <Side title="At a glance">
                    <Typography variant="bodySmall">{it.summary}</Typography>
                  </Side>
                ) : null}
                <Side title="Was this helpful?">
                  <Stack direction="row" spacing={1}>
                    <Button
                      size="small"
                      variant={votes.mine === "helpful_yes" ? "contained" : "outlined"}
                      onClick={() => rate(true)}
                    >
                      Yes{votes.yes ? ` (${votes.yes})` : ""}
                    </Button>
                    <Button
                      size="small"
                      variant={votes.mine === "helpful_no" ? "contained" : "outlined"}
                      onClick={() => rate(false)}
                    >
                      Not really{votes.no ? ` (${votes.no})` : ""}
                    </Button>
                  </Stack>
                  <Typography variant="bodySmall" lightened>
                    Votes feed the ranking so the best resources rise.
                  </Typography>
                </Side>
                <Side title="Out of date or unclear?">
                  {it.flagged ? (
                    <Typography variant="bodySmall" lightened>
                      You flagged this. Foundation staff will take a look.
                    </Typography>
                  ) : flagState !== null && flagState !== undefined ? (
                    <Stack spacing={1}>
                      <TextField
                        multiline
                        minRows={3}
                        size="small"
                        value={flagNote}
                        onChange={(e) => setFlagNote(e.target.value)}
                        placeholder="What looks wrong or out of date? (optional)"
                        inputProps={{ maxLength: 1000, "aria-label": "What looks wrong" }}
                      />
                      {flagState?.error ? <Alert severity="error">{flagState.error}</Alert> : null}
                      <Stack direction="row" spacing={1}>
                        <Button size="small" variant="contained" disabled={flagState === "sending"} onClick={sendFlag}>
                          Send to staff
                        </Button>
                        <Button size="small" onClick={() => setFlagState(null)}>
                          Cancel
                        </Button>
                      </Stack>
                    </Stack>
                  ) : (
                    <Button
                      size="small"
                      variant="outlined"
                      sx={{ alignSelf: "flex-start" }}
                      onClick={() => setFlagState("open")}
                    >
                      Flag for review
                    </Button>
                  )}
                </Side>
                {(it.seriesNav || [])
                  .filter((sn) => sn !== nav)
                  .map((sn) => (
                    <Side key={sn.seriesId} title="In this series">
                      <Link href={`/library/item/${sn.seriesId}`}>
                        <Typography variant="bodySmall" bold>
                          {sn.seriesTitle}
                        </Typography>
                      </Link>
                      <Stack component="ol" spacing={0.25} sx={{ m: 0, pl: 2.5 }}>
                        {sn.posts.map((p) => (
                          <li key={p.id} aria-current={p.current ? "page" : undefined}>
                            {p.current ? (
                              <Typography variant="bodySmall" bold>
                                {p.title}
                              </Typography>
                            ) : (
                              <Link href={`/library/item/${p.id}`}>
                                <Typography variant="bodySmall">{p.title}</Typography>
                              </Link>
                            )}
                          </li>
                        ))}
                      </Stack>
                    </Side>
                  ))}
                {placements.length > 1 ? (
                  <Side title="Also on the map">
                    {placements
                      .filter((p) => p !== primary)
                      .map((p) => (
                        <Typography key={p.key} variant="bodySmall">
                          <Link href={`/library/subjob/${p.key}`}>
                            {p.jobName} › {p.name}
                          </Link>
                        </Typography>
                      ))}
                  </Side>
                ) : null}
                <Side title="Details">
                  <Typography variant="bodySmall" lightened>
                    {[
                      `${(it.views || 0).toLocaleString()} view${it.views === 1 ? "" : "s"}`,
                      it.categories?.length ? it.categories.join("; ") : null,
                      it.audiences?.length ? `For ${it.audiences.join("; ")}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Typography>
                  {it.url && !it.url.startsWith("/") && !it.native ? (
                    <a href={it.url} target="_blank" rel="noopener noreferrer">
                      <Typography variant="bodySmall">Open the original ↗</Typography>
                    </a>
                  ) : null}
                </Side>
              </Stack>
            </Card>
          </Box>
        </>
      ) : null}
    </LibraryPage>
  );
};

// A sample resolution that moved to the board tool's catalog points to its card there.
function MovedToBoardCatalog({ item }) {
  const [card, setCard] = useState(null);
  const post = item?.kind === "post" ? (String(item.url || "").match(/\/posts\/(\d+)/) || [])[1] : null;
  useEffect(() => {
    setCard(null);
    if (post) resolutionsApi.forPost(post).then((r) => setCard(r.templates?.[0] ?? null)).catch(() => setCard(null));
  }, [post]);
  if (!card) return null;
  return (
    <Alert severity="info">
      This sample now lives in the board tool's catalog, where it is kept up to date:{" "}
      <Link href={card.cardPath}>{card.title}</Link>. You can draft it for your board from there.
    </Alert>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Item;
