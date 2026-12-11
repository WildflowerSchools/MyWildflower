// The roadmap: the big pieces of WildflowerOS, one item per capability, grouped by area. Program staff
// and administrators vote items up or down and comment on them; administrators also add and change
// items. Feedback notes from the App feedback queue can be linked to an item. TLs and ETLs don't see it.
// The same roadmap is on the Claude connector (roadmap_list, roadmap_get, roadmap_vote, roadmap_comment).
import { useEffect, useMemo, useState, useCallback } from "react";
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
  Skeleton,
  Alert,
  Divider,
  IconButton,
  Tooltip,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { roadmapApi, useRoadmapAccess, ROADMAP_PRIORITIES, ROADMAP_STATUSES } from "@lib/roadmap";
import { FEEDBACK_STATUSES } from "@lib/appFeedback";

const label = (list, value) => list.find((x) => x.value === value)?.label ?? value;
const when = (d) =>
  d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const priorityColor = { now: "primary", next: "info", later: "default" };
const statusColor = { idea: "default", planned: "default", building: "warning", testing: "info", live: "success", paused: "default" };

const Votes = ({ item, onVote, busy }) => {
  const mine = item.votes.mine;
  return (
    <Stack alignItems="center" spacing={0} sx={{ minWidth: 48 }}>
      <Tooltip title={mine === 1 ? "Take back your up vote" : "Vote up"}>
        <span>
          <IconButton
            size="small"
            aria-label="Vote up"
            disabled={busy}
            onClick={(e) => { e.stopPropagation(); onVote(item, mine === 1 ? 0 : 1); }}
            sx={{ color: mine === 1 ? "success.main" : "text.secondary", fontSize: 16 }}
          >
            ▲
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={`${item.votes.up} up, ${item.votes.down} down`}>
        <span style={{ fontWeight: 700 }}>{item.votes.score}</span>
      </Tooltip>
      <Tooltip title={mine === -1 ? "Take back your down vote" : "Vote down"}>
        <span>
          <IconButton
            size="small"
            aria-label="Vote down"
            disabled={busy}
            onClick={(e) => { e.stopPropagation(); onVote(item, mine === -1 ? 0 : -1); }}
            sx={{ color: mine === -1 ? "error.main" : "text.secondary", fontSize: 16 }}
          >
            ▼
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  );
};

const Roadmap = () => {
  const { currentUser } = useUserContext();
  const router = useRouter();
  useAuth("/login?next=/roadmap");
  const { access, loading: accessLoading } = useRoadmapAccess();

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [priority, setPriority] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("plan");
  const [search, setSearch] = useState("");
  const [voting, setVoting] = useState(null);
  const selectedId = typeof router.query.id === "string" ? router.query.id : null;
  const adding = router.query.new === "1";

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await roadmapApi.list());
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (access?.canView) load();
  }, [access?.canView, load]);

  const select = (id) =>
    router.push({ pathname: "/roadmap", query: id ? { id } : {} }, undefined, { shallow: true });
  const startAdding = () => router.push({ pathname: "/roadmap", query: { new: "1" } }, undefined, { shallow: true });

  const replaceItem = (item) =>
    setData((d) => (d ? { ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, ...item } : i)) } : d));

  const vote = async (item, value) => {
    setVoting(item.id);
    try {
      replaceItem(await roadmapApi.vote(item.id, value));
    } catch (e) {
      setError(e.message);
    } finally {
      setVoting(null);
    }
  };

  const groups = useMemo(() => {
    if (!data) return [];
    const words = search.trim().toLowerCase();
    const shown = data.items.filter(
      (i) =>
        (!priority || i.priority === priority) &&
        (!status || i.status === status) &&
        (!words || `${i.code ?? ""} ${i.title} ${i.summary}`.toLowerCase().includes(words))
    );
    if (sort === "votes") {
      const sorted = [...shown].sort((a, b) => b.votes.score - a.votes.score || b.votes.up - a.votes.up);
      return [{ code: "all", name: "Most votes", items: sorted }];
    }
    return data.areas
      .map((a) => ({ ...a, items: shown.filter((i) => i.area === a.code) }))
      .filter((g) => g.items.length);
  }, [data, priority, status, sort, search]);

  if (!currentUser || accessLoading) {
    return (
      <PageContainer title="Roadmap">
        <Skeleton height={200} />
      </PageContainer>
    );
  }
  if (!access?.canView) {
    return (
      <PageContainer title="Roadmap">
        <Alert severity="info">The roadmap is for Wildflower program staff and administrators.</Alert>
      </PageContainer>
    );
  }

  const canManage = !!data?.canManage;
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <PageContainer title="Roadmap">
      <Stack spacing={4}>
        <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" alignItems={{ md: "center" }} spacing={2}>
          <Box>
            <Typography variant="h3" bold>
              Roadmap
            </Typography>
            <Typography variant="bodyRegular" lightened>
              The big pieces we plan to build. Vote up what matters most to the schools you support, vote down what
              matters least, and comment with what you know.
            </Typography>
          </Box>
          {canManage ? (
            <Button variant="contained" onClick={startAdding} sx={{ flexShrink: 0 }}>
              Add an item
            </Button>
          ) : null}
        </Stack>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField select size="small" label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} sx={{ minWidth: 150 }}>
            <MenuItem value="">Any priority</MenuItem>
            {ROADMAP_PRIORITIES.map((p) => (
              <MenuItem key={p.value} value={p.value}>
                {p.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 150 }}>
            <MenuItem value="">Any status</MenuItem>
            {ROADMAP_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                {s.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField select size="small" label="Order" value={sort} onChange={(e) => setSort(e.target.value)} sx={{ minWidth: 170 }}>
            <MenuItem value="plan">By area (plan order)</MenuItem>
            <MenuItem value="votes">Most votes first</MenuItem>
          </TextField>
          <TextField size="small" label="Search" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ flexGrow: 1 }} />
        </Stack>

        {error ? <Alert severity="error">{error}</Alert> : null}
        {!data && !error ? <Skeleton height={300} /> : null}
        {data && !total ? (
          <Typography variant="bodyRegular" lightened>
            Nothing matches.
          </Typography>
        ) : null}

        {groups.map((g) => (
          <Stack key={g.code} spacing={1}>
            <Typography variant="h4" bold>
              {g.code !== "all" && g.code !== "X" ? `${g.code}. ` : ""}
              {g.name}
            </Typography>
            <Card>
              {g.items.map((item, i) => (
                <Box key={item.id}>
                  {i > 0 ? <Divider /> : null}
                  <Stack
                    direction="row"
                    spacing={2}
                    alignItems="flex-start"
                    onClick={() => select(item.id)}
                    sx={{
                      p: 2,
                      cursor: "pointer",
                      bgcolor: item.id === selectedId ? "action.selected" : undefined,
                      "&:hover": { bgcolor: "action.hover" },
                    }}
                  >
                    <Votes item={item} onVote={vote} busy={voting === item.id} />
                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        {item.code ? <Chip size="small" variant="outlined" label={item.code} /> : null}
                        <span style={{ fontWeight: 600 }}>{item.title}</span>
                        <Chip size="small" color={priorityColor[item.priority]} label={label(ROADMAP_PRIORITIES, item.priority)} />
                        {item.status !== "planned" ? (
                          <Chip size="small" color={statusColor[item.status]} variant="outlined" label={label(ROADMAP_STATUSES, item.status)} />
                        ) : null}
                      </Stack>
                      <Typography variant="bodySmall" lightened>
                        {item.summary.length > 220 ? `${item.summary.slice(0, 220)}…` : item.summary}
                      </Typography>
                      <Typography variant="bodySmall" lightened>
                        {item.commentCount} {item.commentCount === 1 ? "comment" : "comments"}
                        {item.feedbackCount ? ` · ${item.feedbackCount} feedback ${item.feedbackCount === 1 ? "note" : "notes"}` : ""}
                      </Typography>
                    </Box>
                  </Stack>
                </Box>
              ))}
            </Card>
          </Stack>
        ))}
      </Stack>
      <ItemDetail
        id={selectedId}
        canManage={canManage}
        areas={data?.areas ?? []}
        onClose={() => select(null)}
        onChanged={(item) => replaceItem(item)}
        onVote={vote}
        voting={voting}
      />
      {canManage ? (
        <NewItem
          open={adding}
          areas={data?.areas ?? []}
          onClose={() => select(null)}
          onCreated={async (item) => {
            await load();
            select(item.id);
          }}
        />
      ) : null}
    </PageContainer>
  );
};

const ItemFields = ({ value, onChange, areas }) => (
  <Stack spacing={2}>
    <TextField label="Title" value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} inputProps={{ maxLength: 200 }} />
    <TextField
      label="Summary"
      multiline
      minRows={3}
      value={value.summary}
      onChange={(e) => onChange({ ...value, summary: e.target.value })}
      inputProps={{ maxLength: 5000 }}
    />
    <Stack direction="row" spacing={2}>
      <TextField select size="small" label="Area" value={value.area} onChange={(e) => onChange({ ...value, area: e.target.value })} sx={{ flex: 1 }}>
        {areas.map((a) => (
          <MenuItem key={a.code} value={a.code}>
            {a.code === "X" ? a.name : `${a.code}. ${a.name}`}
          </MenuItem>
        ))}
      </TextField>
      <TextField select size="small" label="Priority" value={value.priority} onChange={(e) => onChange({ ...value, priority: e.target.value })} sx={{ flex: 1 }}>
        {ROADMAP_PRIORITIES.map((p) => (
          <MenuItem key={p.value} value={p.value}>
            {p.label}
          </MenuItem>
        ))}
      </TextField>
      <TextField select size="small" label="Status" value={value.status} onChange={(e) => onChange({ ...value, status: e.target.value })} sx={{ flex: 1 }}>
        {ROADMAP_STATUSES.map((s) => (
          <MenuItem key={s.value} value={s.value}>
            {s.label}
          </MenuItem>
        ))}
      </TextField>
    </Stack>
  </Stack>
);

const NewItem = ({ open, areas, onClose, onCreated }) => {
  const blank = { title: "", summary: "", area: "X", priority: "later", status: "idea" };
  const [value, setValue] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (open) {
      setValue(blank);
      setError(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      onCreated(await roadmapApi.create(value));
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer anchor="right" open={open} onClose={onClose} PaperProps={{ sx: { width: { xs: "100%", md: 640 } } }}>
      <Box p={4}>
        <Stack spacing={3}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h4" bold>
              Add a roadmap item
            </Typography>
            <IconButton onClick={onClose} aria-label="Close">
              ✕
            </IconButton>
          </Stack>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <ItemFields value={value} onChange={setValue} areas={areas} />
          <Box>
            <Button variant="contained" disabled={!value.title.trim() || saving} onClick={save}>
              {saving ? "Adding…" : "Add"}
            </Button>
          </Box>
        </Stack>
      </Box>
    </Drawer>
  );
};

const ItemDetail = ({ id, canManage, areas, onClose, onChanged, onVote, voting }) => {
  const [item, setItem] = useState(null);
  const [error, setError] = useState(null);
  const [comment, setComment] = useState("");
  const [posting, setPosting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  const fetchItem = useCallback(async () => {
    if (!id) return;
    try {
      setItem(await roadmapApi.get(id));
    } catch (e) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => {
    setItem(null);
    setError(null);
    setComment("");
    setEditing(false);
    fetchItem();
  }, [fetchItem]);

  const vote = async (it, value) => {
    await onVote(it, value);
    fetchItem();
  };

  const post = async () => {
    setPosting(true);
    setError(null);
    try {
      const c = await roadmapApi.comment(id, comment);
      setComment("");
      setItem((prev) => ({ ...prev, comments: [...prev.comments, c], commentCount: prev.commentCount + 1 }));
      onChanged({ id, commentCount: item.commentCount + 1 });
    } catch (e) {
      setError(e.message);
    } finally {
      setPosting(false);
    }
  };

  const remove = async (c) => {
    if (!window.confirm("Delete this comment?")) return;
    try {
      await roadmapApi.deleteComment(c.id);
      setItem((prev) => ({ ...prev, comments: prev.comments.filter((x) => x.id !== c.id), commentCount: prev.commentCount - 1 }));
      onChanged({ id, commentCount: item.commentCount - 1 });
    } catch (e) {
      setError(e.message);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await roadmapApi.update(id, draft);
      setItem((prev) => ({ ...prev, ...updated }));
      onChanged(updated);
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer anchor="right" open={!!id} onClose={onClose} PaperProps={{ sx: { width: { xs: "100%", md: 640 } } }}>
      <Box p={4}>
        <Stack spacing={3}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h4" bold>
              {item ? `${item.code ? `${item.code}. ` : ""}${item.title}` : "Roadmap item"}
            </Typography>
            <IconButton onClick={onClose} aria-label="Close">
              ✕
            </IconButton>
          </Stack>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {!item && !error ? <Skeleton height={200} /> : null}
          {item ? (
            <>
              {editing ? (
                <>
                  <ItemFields value={draft} onChange={setDraft} areas={areas} />
                  <Stack direction="row" spacing={2}>
                    <Button variant="contained" disabled={!draft.title.trim() || saving} onClick={save}>
                      {saving ? "Saving…" : "Save"}
                    </Button>
                    <Button onClick={() => setEditing(false)}>Cancel</Button>
                  </Stack>
                </>
              ) : (
                <>
                  <Stack direction="row" spacing={2} alignItems="center">
                    <Votes item={item} onVote={vote} busy={voting === item.id} />
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      <Chip size="small" color={priorityColor[item.priority]} label={`Priority: ${label(ROADMAP_PRIORITIES, item.priority)}`} />
                      <Chip size="small" color={statusColor[item.status]} variant="outlined" label={label(ROADMAP_STATUSES, item.status)} />
                      <Chip size="small" variant="outlined" label={`${item.votes.up} up · ${item.votes.down} down`} />
                    </Stack>
                  </Stack>
                  <Typography variant="bodyLarge" style={{ whiteSpace: "pre-wrap" }}>
                    {item.summary}
                  </Typography>
                  {canManage ? (
                    <Box>
                      <Button
                        size="small"
                        onClick={() => {
                          setDraft({ title: item.title, summary: item.summary, area: item.area, priority: item.priority, status: item.status });
                          setEditing(true);
                        }}
                      >
                        Edit item
                      </Button>
                    </Box>
                  ) : null}
                </>
              )}

              <Divider />
              <Typography variant="h5" bold>
                Comments
              </Typography>
              {item.comments.length ? (
                <Stack spacing={2}>
                  {item.comments.map((c) => (
                    <Box key={c.id}>
                      <Typography variant="bodyRegular" style={{ whiteSpace: "pre-wrap" }}>
                        {c.body}
                      </Typography>
                      <Typography variant="bodySmall" lightened>
                        {c.author.name || c.author.email} · {when(c.createdAt)}
                        {c.mine || canManage ? (
                          <>
                            {" · "}
                            <a href="#" onClick={(e) => { e.preventDefault(); remove(c); }}>
                              Delete
                            </a>
                          </>
                        ) : null}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              ) : (
                <Typography variant="bodySmall" lightened>
                  No comments yet.
                </Typography>
              )}
              <TextField
                label="Add a comment"
                multiline
                minRows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                inputProps={{ maxLength: 5000 }}
                helperText="Program staff and administrators can read comments."
              />
              <Box>
                <Button variant="contained" disabled={!comment.trim() || posting} onClick={post}>
                  {posting ? "Posting…" : "Post comment"}
                </Button>
              </Box>

              <Divider />
              <Typography variant="h5" bold>
                Linked app feedback
              </Typography>
              {item.feedback.length ? (
                <Stack spacing={1}>
                  {item.feedback.map((f) => (
                    <Typography key={f.id} variant="bodySmall">
                      <a href={`/admin/feedback?id=${f.id}`}>{f.message}</a>{" "}
                      <span style={{ opacity: 0.7 }}>
                        ({label(FEEDBACK_STATUSES, f.status)}, {when(f.createdAt)})
                      </span>
                    </Typography>
                  ))}
                </Stack>
              ) : (
                <Typography variant="bodySmall" lightened>
                  No feedback notes linked yet.{canManage ? " Link one from the App feedback queue." : ""}
                </Typography>
              )}
            </>
          ) : null}
        </Stack>
      </Box>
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

export default Roadmap;
