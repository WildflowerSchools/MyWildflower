// Pieces of "Get feedback on a draft": the reader's school documents (used by reviews, drafting and
// suggestions) and their drafts, grouped into version chains.
import { useEffect, useRef, useState } from "react";
import { Stack, Alert, Button, TextField, IconButton, Chip, Skeleton, Box, ButtonBase } from "@mui/material";
import NextLink from "next/link";
import { Card, Typography, Link, Icon } from "@ui";
import { libraryApi, fullDate } from "@lib/library";
import { verdictColor } from "@components/library/Markdown";

/** Documents and links about the writer's school. */
export function SchoolMaterials({ compact = false, onChange }) {
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(!compact);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);
  const load = () =>
    libraryApi
      .schoolMaterials()
      .then((d) => setItems(d.materials))
      .catch(() => setItems([]));
  useEffect(() => {
    load();
  }, []);
  const run = async (what, fn) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
      await load();
      onChange?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };
  const n = items?.length || 0;
  return (
    <Card>
      <Stack spacing={2}>
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
          <Stack spacing={0.5}>
            <Typography variant="bodyLarge" bold>
              About your school
            </Typography>
            <Typography variant="bodySmall" lightened>
              {n
                ? `${n} document${n === 1 ? "" : "s"} shape every review, draft and suggestion.`
                : "Share a few things about your school (vision, budget summary, website, enrollment plan). Reviews and drafts will use them."}
            </Typography>
          </Stack>
          {compact ? (
            <Button size="small" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? "Hide" : "Manage"}
            </Button>
          ) : null}
        </Stack>
        {open ? (
          <Stack spacing={1.5}>
            {(items || []).map((m) => (
              <Stack key={m.id} direction="row" spacing={1} alignItems="center">
                <Stack sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="bodyRegular" bold>
                    {m.title}
                  </Typography>
                  <Typography variant="bodySmall" lightened sx={{ overflowWrap: "anywhere" }}>
                    {m.kind === "link" ? m.url : m.filename} · {(m.charCount || 0).toLocaleString()} characters · added{" "}
                    {fullDate(m.createdAt)}
                    {m.status !== "ok" ? " · could not refresh" : ""}
                  </Typography>
                </Stack>
                <IconButton
                  aria-label={`Remove ${m.title}`}
                  size="small"
                  onClick={() => run("remove", () => libraryApi.removeSchoolMaterial(m.id))}
                >
                  <Icon type="close" size="small" />
                </IconButton>
              </Stack>
            ))}
            <Stack direction={{ xs: "column", md: "row" }} spacing={1} alignItems={{ md: "center" }}>
              <Button variant="outlined" size="small" disabled={!!busy} onClick={() => fileRef.current?.click()}>
                {busy === "file" ? "Reading…" : "Upload a document"}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".docx,.pdf,.pptx,.xlsx,.md,.txt"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) run("file", () => libraryApi.addSchoolFile(f));
                  e.target.value = "";
                }}
              />
              <Stack
                component="form"
                direction="row"
                spacing={1}
                sx={{ flex: 1 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (url.trim()) run("link", () => libraryApi.addSchoolLink(url.trim()).then(() => setUrl("")));
                }}
              >
                <TextField
                  size="small"
                  fullWidth
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="Paste a Google Doc, Sheet, Slides or website link"
                  inputProps={{ "aria-label": "Link about your school" }}
                />
                <Button type="submit" size="small" variant="outlined" disabled={!url.trim() || !!busy}>
                  {busy === "link" ? "Reading…" : "Add link"}
                </Button>
              </Stack>
            </Stack>
            {error ? <Alert severity="error">Could not add that: {error}</Alert> : null}
            <Typography variant="bodySmall" lightened>
              Only you and Wildflower staff can see these. Google links are re-read when you submit a draft, so edits in
              Google carry through.
            </Typography>
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}

/** Version chains by following parent links; newest chain first. */
function chains(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rootOf = (r) => {
    let cur = r;
    const seen = new Set();
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parentId);
    }
    return cur.id;
  };
  const groups = new Map();
  for (const r of rows) {
    const k = rootOf(r);
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  return [...groups.values()]
    .map((g) => g.sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    .sort((a, b) => b[b.length - 1].createdAt.localeCompare(a[a.length - 1].createdAt));
}

const busyStatus = (s) => s === "queued" || s === "running";

/** The writer's drafts with their versions. Polls while a review is running. */
export function DraftsSection() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let timer;
    let live = true;
    const tick = () =>
      libraryApi
        .drafts()
        .then((d) => {
          if (!live) return;
          setData(d);
          if (d.submissions.some((s) => busyStatus(s.status))) timer = setTimeout(tick, 3000);
        })
        .catch((e) => live && setError(e.message));
    tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={80} />;
  const groups = chains(data.submissions);
  if (!groups.length) return null;
  const st = data.stats;
  const ready = groups.filter((g) => g[g.length - 1].verdict?.startsWith("Ready")).length;
  return (
    <Stack spacing={2} id="drafts">
      <Stack direction="row" spacing={1.5} alignItems="baseline" flexWrap="wrap" useFlexGap>
        <Typography variant="bodyLarge" bold>
          Your drafts
        </Typography>
        <Typography variant="bodySmall" lightened>
          {[
            `${groups.length - ready} in progress`,
            `${ready} ready to use`,
            `${st.reviewsThisMonth} review${st.reviewsThisMonth === 1 ? "" : "s"} this month`,
            `${st.reviewsLeftToday} left today`,
          ].join(" · ")}
          . Only you and Wildflower staff can see these.
        </Typography>
      </Stack>
      {groups.map((g) => {
        const last = g[g.length - 1];
        const first = g[0];
        const delta =
          first.objectivesTotal !== null && last.objectivesTotal !== null && g.length > 1 ? true : null;
        return (
          <Card key={last.id}>
            <Stack spacing={1.5}>
              <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2}>
                <Stack spacing={0.25}>
                  <Typography variant="bodySmall" lightened>
                    {last.typeName}
                  </Typography>
                  <Link href={`/library/drafts/${last.id}`}>
                    <Typography variant="bodyLarge" bold>
                      {last.title || "Untitled draft"}
                    </Typography>
                  </Link>
                </Stack>
                <Stack direction="row" spacing={1} alignItems="center">
                  {last.status === "done" ? (
                    <Link href={`/library/materials/${last.typeKey}?resubmit=${last.id}`}>
                      <Typography variant="bodySmall">Revise and resubmit</Typography>
                    </Link>
                  ) : null}
                  <Button size="small" variant="contained" href={`/library/drafts/${last.id}`}>
                    {last.status === "done" ? "Open latest review" : "Open"}
                  </Button>
                </Stack>
              </Stack>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
                {g.map((v, i) => (
                  <Chip
                    key={v.id}
                    component="a"
                    href={`/library/drafts/${v.id}`}
                    clickable
                    size="small"
                    variant="outlined"
                    color={verdictColor(v.verdict)}
                    label={`v${i + 1} · ${fullDate(v.createdAt)} · ${
                      v.status === "done" ? v.verdict : v.status === "failed" ? "Review failed" : "Reading your draft…"
                    }`}
                  />
                ))}
              </Stack>
              <Typography variant="bodySmall" lightened>
                {delta
                  ? `Objectives moved from ${first.objectivesTotal}/${first.objectivesMax} to ${last.objectivesTotal}/${last.objectivesMax}. `
                  : last.objectivesTotal !== null
                  ? `Objectives ${last.objectivesTotal}/${last.objectivesMax}. `
                  : ""}
                {last.openChanges ? `${last.openChanges} priority change${last.openChanges === 1 ? "" : "s"} suggested. ` : ""}
                {last.verifyCount ? `${last.verifyCount} thing${last.verifyCount === 1 ? "" : "s"} to verify with your Ops Guide.` : ""}
              </Typography>
            </Stack>
          </Card>
        );
      })}
    </Stack>
  );
}

export function TypeTile({ t, href, children }) {
  return (
    <ButtonBase
      component={href ? NextLink : "div"}
      href={href}
      sx={{
        display: "block",
        textAlign: "left",
        p: 2,
        borderRadius: 2,
        border: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        "&:hover": href ? { borderColor: "primary.main" } : {},
      }}
    >
      <Typography variant="bodyRegular" bold>
        {t.name}
      </Typography>
      {t.shortDescription ? (
        <Typography variant="bodySmall" lightened sx={{ display: "block", mt: 0.5 }}>
          {t.shortDescription}
        </Typography>
      ) : null}
      {children}
    </ButtonBase>
  );
}

/**
 * The kinds of documents as a tidy directory: one card per job, each kind a row with its name and a
 * one-line description. href(t): where a row goes (the whole row is a link). action(t): something on
 * the right of a row instead (Share), with below(t) shown under that row when it is open.
 */
export function TypeList({ data, href, action, below }) {
  return (
    <Box sx={{ columnCount: { xs: 1, md: 2 }, columnGap: "24px" }}>
      {groupTypes(data).map((g) => (
        <Card key={g.job.key} size="small" sx={{ breakInside: "avoid", mb: 3, display: "inline-block", width: "100%" }}>
          <Typography variant="bodyLarge" bold sx={{ display: "block", mb: 1 }}>
            {g.job.name}
          </Typography>
          <Stack divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
            {g.types.map((t) => {
              const text = (
                <Stack spacing={0.25} sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="bodyRegular" sx={{ color: href ? "primary.main" : undefined }}>
                    {t.name}
                  </Typography>
                  {t.shortDescription ? (
                    <Typography variant="bodySmall" lightened sx={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {t.shortDescription}
                    </Typography>
                  ) : null}
                </Stack>
              );
              return (
                <Box key={t.id}>
                  {href ? (
                    <ButtonBase
                      component={NextLink}
                      href={href(t)}
                      sx={{ display: "flex", width: "100%", textAlign: "left", py: 1.25, px: 1, mx: -1, borderRadius: 1, "&:hover": { bgcolor: "action.hover" } }}
                    >
                      {text}
                    </ButtonBase>
                  ) : (
                    <Stack direction="row" spacing={2} alignItems="center" sx={{ py: 1.25 }}>
                      {text}
                      {action ? action(t) : null}
                    </Stack>
                  )}
                  {below ? below(t) : null}
                </Box>
              );
            })}
          </Stack>
        </Card>
      ))}
    </Box>
  );
}

/** Material types grouped under their job, with "Other" last. */
export function groupTypes({ types, jobs }) {
  const groups = jobs.map((j) => ({ job: j, types: types.filter((t) => t.jobKey === j.key) })).filter((g) => g.types.length);
  const other = types.filter((t) => !jobs.some((j) => j.key === t.jobKey));
  return [...groups, ...(other.length ? [{ job: { key: "other", name: "Other" }, types: other }] : [])];
}

