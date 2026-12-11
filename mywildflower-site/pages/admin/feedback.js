// The App feedback review queue: notes people send with the "App feedback" button in MyWildflower
// and in facilities. Administrators read them (with the page and screenshot), set a status, keep
// admin notes and link a note to the roadmap item it belongs to. Program staff can read the queue.
// The same queue is on the Claude connector (feedback_list / feedback_get / feedback_update).
import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/router";
import {
  Box,
  Card,
  Stack,
  Chip,
  Drawer,
  Button,
  TextField,
  MenuItem,
  List,
  ListItemButton,
  ListItemText,
  Pagination,
  Skeleton,
  Alert,
  Divider,
  IconButton,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import {
  feedbackApi,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  FEEDBACK_SOURCES,
} from "@lib/appFeedback";
import { roadmapApi, useRoadmapAccess } from "@lib/roadmap";

const label = (list, value) => list.find((x) => x.value === value)?.label ?? value;
const when = (d) =>
  d
    ? new Date(d).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
const statusColor = { open: "warning", in_progress: "info", resolved: "success", dismissed: "default" };
const PER_PAGE = 25;

const AdminFeedback = () => {
  const { currentUser } = useUserContext();
  const router = useRouter();
  useAuth("/login?next=/admin/feedback");
  const { access, loading: accessLoading } = useRoadmapAccess();
  const canView = !!access?.canView;
  const isAdmin = !!access?.isAdmin;

  const [status, setStatus] = useState("open,in_progress");
  const [source, setSource] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const selectedId = typeof router.query.id === "string" ? router.query.id : null;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await feedbackApi.list({ status, source, category, search: query, page, limit: PER_PAGE })
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [status, source, category, query, page]);

  useEffect(() => {
    if (canView) load();
  }, [load, canView]);

  // search after a pause in typing
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setQuery(search.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const select = (id) =>
    router.push({ pathname: "/admin/feedback", query: id ? { id } : {} }, undefined, { shallow: true });

  if (!currentUser || accessLoading) {
    return (
      <PageContainer title="App feedback">
        <Skeleton height={200} />
      </PageContainer>
    );
  }
  if (!canView) {
    return (
      <PageContainer title="App feedback">
        <Alert severity="info">The feedback queue is for Wildflower program staff and administrators.</Alert>
      </PageContainer>
    );
  }

  return (
    <PageContainer isAdmin={isAdmin} title="App feedback">
      <Stack spacing={4}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h3" bold>
            App feedback
          </Typography>
          {data ? (
            <Typography variant="bodyRegular" lightened>
              {data.total} {data.total === 1 ? "note" : "notes"}
            </Typography>
          ) : null}
        </Stack>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField
            select
            size="small"
            label="Status"
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            sx={{ minWidth: 180 }}
          >
            <MenuItem value="open,in_progress">Open + in progress</MenuItem>
            {FEEDBACK_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                {s.label}
              </MenuItem>
            ))}
            <MenuItem value="all">All</MenuItem>
          </TextField>
          <TextField
            select
            size="small"
            label="Where"
            value={source}
            onChange={(e) => {
              setPage(1);
              setSource(e.target.value);
            }}
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="">Everywhere</MenuItem>
            {FEEDBACK_SOURCES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                {s.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Kind"
            value={category}
            onChange={(e) => {
              setPage(1);
              setCategory(e.target.value);
            }}
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="">All kinds</MenuItem>
            {FEEDBACK_CATEGORIES.map((c) => (
              <MenuItem key={c.value} value={c.value}>
                {c.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            label="Search"
            placeholder="Note, page, sender or admin notes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ flexGrow: 1 }}
          />
        </Stack>

        {error ? <Alert severity="error">{error}</Alert> : null}

        <Card>
          {loading && !data ? (
            <Box p={3}>
              <Skeleton height={48} />
              <Skeleton height={48} />
              <Skeleton height={48} />
            </Box>
          ) : data?.items?.length ? (
            <List disablePadding>
              {data.items.map((f, i) => (
                <Box key={f.id}>
                  {i > 0 ? <Divider /> : null}
                  <ListItemButton selected={f.id === selectedId} onClick={() => select(f.id)}>
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Chip size="small" color={statusColor[f.status]} label={label(FEEDBACK_STATUSES, f.status)} />
                          <Chip size="small" variant="outlined" label={label(FEEDBACK_CATEGORIES, f.category)} />
                          <Chip size="small" variant="outlined" label={label(FEEDBACK_SOURCES, f.source)} />
                          {f.hasScreenshot ? <Chip size="small" variant="outlined" label="Screenshot" /> : null}
                          {f.roadmapItem ? (
                            <Chip size="small" variant="outlined" color="primary" label={`Roadmap: ${f.roadmapItem.code || f.roadmapItem.title}`} />
                          ) : null}
                          <span style={{ fontWeight: 600 }}>
                            {f.message.length > 140 ? `${f.message.slice(0, 140)}…` : f.message}
                          </span>
                        </Stack>
                      }
                      secondary={`${f.reporter.name || f.reporter.email} · ${when(f.createdAt)}${f.pageTitle || f.pagePath ? ` · ${f.pageTitle || f.pagePath}` : ""}`}
                    />
                  </ListItemButton>
                </Box>
              ))}
            </List>
          ) : (
            <Box p={3}>
              <Typography variant="bodyRegular" lightened>
                Nothing here{status === "open,in_progress" ? ": no open feedback." : "."}
              </Typography>
            </Box>
          )}
        </Card>
        {data && data.total > PER_PAGE ? (
          <Pagination
            count={Math.ceil(data.total / PER_PAGE)}
            page={page}
            onChange={(_e, p) => setPage(p)}
          />
        ) : null}
      </Stack>
      <FeedbackDetail id={selectedId} canManage={isAdmin} onClose={() => select(null)} onSaved={load} />
    </PageContainer>
  );
};

const FeedbackDetail = ({ id, canManage, onClose, onSaved }) => {
  const [item, setItem] = useState(null);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState("open");
  const [notes, setNotes] = useState("");
  const [roadmapItemId, setRoadmapItemId] = useState("");
  const [roadmapItems, setRoadmapItems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [bigShot, setBigShot] = useState(false);

  useEffect(() => {
    let live = true;
    setItem(null);
    setError(null);
    setSaved(false);
    setBigShot(false);
    if (!id) return;
    feedbackApi
      .get(id)
      .then((f) => {
        if (!live) return;
        setItem(f);
        setStatus(f.status);
        setNotes(f.adminNotes || "");
        setRoadmapItemId(f.roadmapItem?.id || "");
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [id]);

  // The roadmap items a note can be linked to (administrators only), loaded once.
  useEffect(() => {
    if (!canManage || !id || roadmapItems.length) return;
    roadmapApi
      .list()
      .then((r) => setRoadmapItems(r.items))
      .catch(() => {});
  }, [canManage, id, roadmapItems.length]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const f = await feedbackApi.update(id, { status, adminNotes: notes, roadmapItemId: roadmapItemId || null });
      setItem((prev) => ({ ...prev, ...f }));
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const changed =
    item &&
    (status !== item.status ||
      (notes || "") !== (item.adminNotes || "") ||
      (roadmapItemId || "") !== (item.roadmapItem?.id || ""));

  return (
    <Drawer anchor="right" open={!!id} onClose={onClose} PaperProps={{ sx: { width: { xs: "100%", md: 640 } } }}>
      <Box p={4}>
        <Stack spacing={3}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h4" bold>
              Feedback
            </Typography>
            <IconButton onClick={onClose} aria-label="Close">
              ✕
            </IconButton>
          </Stack>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {!item && !error ? <Skeleton height={200} /> : null}
          {item ? (
            <>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip size="small" color={statusColor[item.status]} label={label(FEEDBACK_STATUSES, item.status)} />
                <Chip size="small" variant="outlined" label={label(FEEDBACK_CATEGORIES, item.category)} />
                <Chip size="small" variant="outlined" label={label(FEEDBACK_SOURCES, item.source)} />
              </Stack>
              <Typography variant="bodyLarge" style={{ whiteSpace: "pre-wrap" }}>
                {item.message}
              </Typography>
              <Box>
                <Typography variant="bodySmall" lightened>
                  From {item.reporter.name ? `${item.reporter.name} (${item.reporter.email})` : item.reporter.email} · {when(item.createdAt)}
                </Typography>
                {item.pageUrl ? (
                  <Typography variant="bodySmall" lightened>
                    Page:{" "}
                    <a href={item.pageUrl} target="_blank" rel="noreferrer">
                      {item.pageTitle || item.pagePath || item.pageUrl}
                    </a>
                    {item.pagePath ? ` (${item.pagePath})` : ""}
                  </Typography>
                ) : null}
                {item.context?.viewport ? (
                  <Typography variant="bodySmall" lightened>
                    Screen {item.context.viewport}
                    {item.context.userAgent ? ` · ${item.context.userAgent}` : ""}
                  </Typography>
                ) : null}
                {item.resolvedAt ? (
                  <Typography variant="bodySmall" lightened>
                    Closed {when(item.resolvedAt)}
                  </Typography>
                ) : null}
              </Box>
              {item.screenshot ? (
                <Box>
                  <img
                    src={item.screenshot}
                    alt="Screenshot the person sent"
                    onClick={() => setBigShot(true)}
                    style={{ width: "100%", border: "1px solid #ddd", borderRadius: 4, cursor: "zoom-in" }}
                  />
                  <Typography variant="bodySmall" lightened>
                    Click the screenshot to see it full size.
                  </Typography>
                </Box>
              ) : (
                <Typography variant="bodySmall" lightened>
                  No screenshot.
                </Typography>
              )}
              <Divider />
              {!canManage ? (
                <>
                  {item.roadmapItem ? (
                    <Typography variant="bodySmall">
                      Roadmap: <a href={`/roadmap?id=${item.roadmapItem.id}`}>{item.roadmapItem.code ? `${item.roadmapItem.code}. ` : ""}{item.roadmapItem.title}</a>
                    </Typography>
                  ) : null}
                  {item.adminNotes ? (
                    <Box>
                      <Typography variant="bodySmall" bold>Admin notes</Typography>
                      <Typography variant="bodySmall" style={{ whiteSpace: "pre-wrap" }}>{item.adminNotes}</Typography>
                    </Box>
                  ) : null}
                  <Typography variant="bodySmall" lightened>Administrators set the status and notes.</Typography>
                </>
              ) : (
              <>
              <TextField select size="small" label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setSaved(false); }}>
                {FEEDBACK_STATUSES.map((s) => (
                  <MenuItem key={s.value} value={s.value}>
                    {s.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Admin notes"
                multiline
                minRows={3}
                value={notes}
                onChange={(e) => { setNotes(e.target.value); setSaved(false); }}
                inputProps={{ maxLength: 10000 }}
                helperText="Program staff and administrators can read these."
              />
              <TextField
                select
                size="small"
                label="Roadmap item"
                value={roadmapItemId}
                onChange={(e) => { setRoadmapItemId(e.target.value); setSaved(false); }}
                helperText="Link this note to the part of the roadmap it is about."
              >
                <MenuItem value="">None</MenuItem>
                {item.roadmapItem && !roadmapItems.some((r) => r.id === item.roadmapItem.id) ? (
                  <MenuItem value={item.roadmapItem.id}>{item.roadmapItem.code ? `${item.roadmapItem.code}. ` : ""}{item.roadmapItem.title}</MenuItem>
                ) : null}
                {roadmapItems.map((r) => (
                  <MenuItem key={r.id} value={r.id}>
                    {r.code ? `${r.code}. ` : ""}{r.title}
                  </MenuItem>
                ))}
              </TextField>
              <Stack direction="row" spacing={2} alignItems="center">
                <Button variant="contained" disabled={!changed || saving} onClick={save}>
                  {saving ? "Saving…" : "Save"}
                </Button>
                {saved ? <Typography variant="bodySmall" lightened>Saved.</Typography> : null}
              </Stack>
              </>
              )}
            </>
          ) : null}
        </Stack>
      </Box>
      {item?.screenshot && bigShot ? (
        <Box
          onClick={() => setBigShot(false)}
          sx={{ position: "fixed", inset: 0, zIndex: 2000, bgcolor: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", p: 2, cursor: "zoom-out" }}
        >
          <img src={item.screenshot} alt="Screenshot full size" style={{ maxWidth: "100%", maxHeight: "100%" }} />
        </Box>
      ) : null}
    </Drawer>
  );
};

export async function getServerSideProps({ locale }) {
  return {
    props: {
      ...(await serverSideTranslations(locale, ["common"])),
    },
  };
}

export default AdminFeedback;
