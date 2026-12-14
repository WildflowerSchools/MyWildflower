// The Support@ queue: every school's requests for help, for Wildflower's support team (staff,
// program staff and MyWildflower administrators). Open a request to read the conversation, reply
// to the school or leave an internal note, set its status and assign it. Administrators also set
// who owns each topic; that person is emailed when a new request comes in.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import {
  Alert,
  Box,
  Card,
  Chip,
  Divider,
  Drawer,
  FormControlLabel,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Pagination,
  Skeleton,
  Stack,
  Switch,
  TextField,
  Button,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { supportApi, SUPPORT_STATUSES, statusColor, statusLabel, when, useSupportMe } from "@lib/support";
import Conversation from "@components/support/Conversation";

const PER_PAGE = 25;

const AdminSupport = () => {
  const { currentUser } = useUserContext();
  const router = useRouter();
  useAuth("/login?next=/admin/support");
  const me = useSupportMe();
  const myEmail = (currentUser?.attributes?.email || "").toLowerCase();

  const [status, setStatus] = useState("open");
  const [topic, setTopic] = useState("");
  const [assigned, setAssigned] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showOwners, setShowOwners] = useState(false);
  const selectedId = typeof router.query.id === "string" ? router.query.id : null;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await supportApi.list({
          status: status === "open" ? undefined : status,
          topic,
          assigned: assigned === "me" ? myEmail : assigned,
          search: query,
          page,
          limit: PER_PAGE,
        })
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [status, topic, assigned, query, page, myEmail]);

  useEffect(() => {
    if (me?.isTeam) load();
  }, [load, me?.isTeam]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setQuery(search.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const select = (id) =>
    router.push({ pathname: "/admin/support", query: id ? { id } : {} }, undefined, { shallow: true });

  if (!currentUser || me === null) {
    return (
      <PageContainer title="Support@ queue">
        <Skeleton height={200} />
      </PageContainer>
    );
  }
  if (!me.isTeam) {
    return (
      <PageContainer title="Support@ queue">
        <Alert severity="info">
          The Support@ queue is for Wildflower's support team. To ask Wildflower for help, open your school and choose
          Support@.
        </Alert>
      </PageContainer>
    );
  }

  const resetPage = (fn) => (e) => {
    setPage(1);
    fn(e.target.value);
  };

  return (
    <PageContainer isAdmin={me.isAdmin} title="Support@ queue">
      <Stack spacing={4}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
          <Typography variant="h3" bold>
            Support@ queue
          </Typography>
          <Stack direction="row" spacing={2} alignItems="center">
            {data ? (
              <Typography variant="bodyRegular" lightened>
                {data.total} {data.total === 1 ? "request" : "requests"}
              </Typography>
            ) : null}
            <Button size="small" variant="outlined" onClick={() => setShowOwners((v) => !v)}>
              {showOwners ? "Hide topic owners" : "Topic owners"}
            </Button>
          </Stack>
        </Stack>

        {showOwners ? <Owners /> : null}

        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField select size="small" label="Status" value={status} onChange={resetPage(setStatus)} sx={{ minWidth: 190 }}>
            <MenuItem value="open">Not done yet</MenuItem>
            {SUPPORT_STATUSES.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                {s.label}
              </MenuItem>
            ))}
            <MenuItem value="all">All</MenuItem>
          </TextField>
          <TextField select size="small" label="Topic" value={topic} onChange={resetPage(setTopic)} sx={{ minWidth: 170 }}>
            <MenuItem value="">All topics</MenuItem>
            {me.topics.map((t) => (
              <MenuItem key={t.key} value={t.key}>
                {t.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField select size="small" label="Assigned" value={assigned} onChange={resetPage(setAssigned)} sx={{ minWidth: 160 }}>
            <MenuItem value="">Anyone</MenuItem>
            <MenuItem value="me">Me</MenuItem>
            <MenuItem value="none">Nobody yet</MenuItem>
          </TextField>
          <TextField
            size="small"
            label="Search"
            placeholder="Title, message, school or person"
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
              {data.items.map((r, i) => (
                <Box key={r.id}>
                  {i > 0 ? <Divider /> : null}
                  <ListItemButton selected={r.id === selectedId} onClick={() => select(r.id)}>
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Chip size="small" color={statusColor(r.status)} label={statusLabel(r.status)} />
                          <Chip size="small" variant="outlined" label={r.topicLabel} />
                          <span style={{ fontWeight: 600 }}>
                            #{r.number} {r.title}
                          </span>
                        </Stack>
                      }
                      secondary={[
                        r.schoolName || r.schoolKey,
                        r.requester.name || r.requester.email,
                        r.assignedEmail ? `Assigned to ${r.assignedEmail}` : "Not assigned",
                        `${r.replies} ${r.replies === 1 ? "reply" : "replies"}`,
                        `Last activity ${when(r.lastActivityAt)}`,
                      ].join(" · ")}
                    />
                  </ListItemButton>
                </Box>
              ))}
            </List>
          ) : (
            <Box p={3}>
              <Typography variant="bodyRegular" lightened>
                Nothing here{status === "open" ? ": every request is done." : "."}
              </Typography>
            </Box>
          )}
        </Card>
        {data && data.total > PER_PAGE ? (
          <Pagination count={Math.ceil(data.total / PER_PAGE)} page={page} onChange={(_e, p) => setPage(p)} />
        ) : null}
      </Stack>
      <RequestDrawer id={selectedId} myEmail={myEmail} onClose={() => select(null)} onSaved={load} />
    </PageContainer>
  );
};

const RequestDrawer = ({ id, myEmail, onClose, onSaved }) => {
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [assignee, setAssignee] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setR(null);
    setError(null);
    setReply("");
    setInternal(false);
    if (!id) return;
    supportApi
      .get(id)
      .then((x) => {
        if (!live) return;
        setR(x);
        setAssignee(x.assignedEmail || "");
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [id]);

  const act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      const x = await fn();
      setR(x);
      setAssignee(x.assignedEmail || "");
      onSaved();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (await act(() => supportApi.reply(id, reply.trim(), internal))) setReply("");
  };

  return (
    <Drawer anchor="right" open={!!id} onClose={onClose} PaperProps={{ sx: { width: { xs: "100%", md: 680 } } }}>
      <Box p={4}>
        <Stack spacing={3}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="h4" bold>
              {r ? `#${r.number} ${r.title}` : "Request"}
            </Typography>
            <IconButton onClick={onClose} aria-label="Close">
              ✕
            </IconButton>
          </Stack>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {!r && !error ? <Skeleton height={200} /> : null}
          {r ? (
            <>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
                <Chip size="small" color={statusColor(r.status)} label={statusLabel(r.status)} />
                <Chip size="small" variant="outlined" label={r.topicLabel} />
                {r.shareWithNetwork ? <Chip size="small" variant="outlined" color={r.shareWithNetwork === "yes" ? "success" : "default"} label={`Share with network: ${r.shareWithNetwork === "yes" ? "yes" : r.shareWithNetwork === "no" ? "no" : "not sure"}`} /> : null}
                <Typography variant="bodySmall" lightened>
                  {r.schoolName || r.schoolKey}
                  {r.schoolKey ? (
                    <>
                      {" · "}
                      <a href={`/school/${r.schoolKey}`}>School home</a>
                    </>
                  ) : null}
                  {r.pagePath ? ` · asked from ${r.pagePath}` : ""}
                </Typography>
              </Stack>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  select
                  size="small"
                  label="Status"
                  value={r.status}
                  disabled={busy}
                  onChange={(e) => act(() => supportApi.update(id, { status: e.target.value }))}
                  sx={{ minWidth: 200 }}
                >
                  {SUPPORT_STATUSES.map((s) => (
                    <MenuItem key={s.value} value={s.value}>
                      {s.label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  size="small"
                  label="Assigned to (email)"
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                  sx={{ flexGrow: 1 }}
                />
                <Button
                  variant="outlined"
                  size="small"
                  disabled={busy || (assignee || "") === (r.assignedEmail || "")}
                  onClick={() => act(() => supportApi.update(id, { assignedEmail: assignee.trim() || null }))}
                >
                  Assign
                </Button>
                {myEmail && r.assignedEmail !== myEmail ? (
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => act(() => supportApi.update(id, { assignedEmail: myEmail }))}
                  >
                    Take it
                  </Button>
                ) : null}
              </Stack>
              <Divider />
              <Conversation request={r} />
              <TextField
                label={internal ? "Internal note (the team only)" : `Reply to ${r.requester.name || r.requester.email}`}
                multiline
                minRows={4}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                inputProps={{ maxLength: 20000 }}
                helperText={
                  internal
                    ? "Only the support team sees this. Nobody is emailed."
                    : "The school sees this and is emailed a link to the request."
                }
              />
              <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between">
                <FormControlLabel
                  control={<Switch checked={internal} onChange={(e) => setInternal(e.target.checked)} />}
                  label="Internal note"
                />
                <Button variant="contained" disabled={busy || !reply.trim()} onClick={send}>
                  {busy ? "Saving…" : internal ? "Add note" : "Send reply"}
                </Button>
              </Stack>
              <Typography variant="bodySmall" lightened>
                Asked by {r.requester.name ? `${r.requester.name} (${r.requester.email})` : r.requester.email} on{" "}
                {when(r.createdAt)}
                {r.doneAt ? ` · done ${when(r.doneAt)}` : ""}
              </Typography>
            </>
          ) : null}
        </Stack>
      </Box>
    </Drawer>
  );
};

// Who is emailed when a request comes in, by topic. The team can read; administrators change it.
const Owners = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(null);

  useEffect(() => {
    supportApi
      .owners()
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  const save = async (topic) => {
    setSaving(topic);
    setError(null);
    try {
      const value = (draft[topic] ?? "").trim();
      setData(await supportApi.setOwner(topic, value || null));
      setDraft((d) => {
        const n = { ...d };
        delete n[topic];
        return n;
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <Card>
      <Box p={3}>
        <Stack spacing={2}>
          <Typography variant="bodyLarge" bold>
            Topic owners
          </Typography>
          <Typography variant="bodySmall" lightened>
            The owner of a topic is emailed when a school asks about it. Topics with no owner go to the owner of "Anything
            without its own owner".{data && !data.canEdit ? " MyWildflower administrators change these." : ""}
          </Typography>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {!data ? <Skeleton height={120} /> : null}
          {data?.owners.map((o) => {
            const value = draft[o.topic] ?? o.email ?? "";
            const changed = value.trim().toLowerCase() !== (o.email || "");
            return (
              <Stack key={o.topic} direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
                <Box sx={{ minWidth: 240 }}>
                  <Typography variant="bodyRegular">{o.label}</Typography>
                </Box>
                {data.canEdit ? (
                  <>
                    <TextField
                      size="small"
                      placeholder="Email"
                      value={value}
                      onChange={(e) => setDraft((d) => ({ ...d, [o.topic]: e.target.value }))}
                      sx={{ flexGrow: 1 }}
                    />
                    <Button size="small" variant="outlined" disabled={!changed || saving === o.topic} onClick={() => save(o.topic)}>
                      {saving === o.topic ? "Saving…" : "Save"}
                    </Button>
                  </>
                ) : (
                  <Typography variant="bodyRegular" lightened>
                    {o.email || "Nobody yet"}
                  </Typography>
                )}
              </Stack>
            );
          })}
        </Stack>
      </Box>
    </Card>
  );
};

export async function getServerSideProps({ locale }) {
  return {
    props: {
      ...(await serverSideTranslations(locale, ["common"])),
    },
  };
}

export default AdminSupport;
