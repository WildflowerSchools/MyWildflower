// Share your materials: what the reader has already shared (where it sits on the map, how it is doing,
// and edit / refresh / retire), and a "Share yours" form for each kind of material plus "Something else".
import { Fragment, useEffect, useRef, useState } from "react";
import {
  Stack,
  Alert,
  Skeleton,
  Box,
  Button,
  TextField,
  Chip,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  Select,
  MenuItem,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import { groupTypes } from "@components/library/Materials";
import { RubricBar } from "@components/library/Markdown";
import { libraryApi, fullDate, NOT_RUNNING } from "@lib/library";

/** A Google link or an upload, with an optional title and note for staff. */
function ShareForm({ typeKey, typeName, onDone }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);
  const canSend = !!file || /^https?:\/\/(docs|drive)\.google\.com\//.test(url.trim());
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData();
    if (file) fd.set("file", file);
    else fd.set("url", url.trim());
    if (title.trim()) fd.set("title", title.trim());
    if (note.trim()) fd.set("note", note.trim());
    if (typeKey) fd.set("materialTypeKey", typeKey);
    try {
      await libraryApi.contribute(fd);
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Stack component="form" spacing={1.5} onSubmit={send} sx={{ mt: 2 }}>
      <Typography variant="bodySmall" lightened>
        Share your <strong>{typeName.toLowerCase()}</strong>. The best way is a Google Doc, Sheet or Slides link shared
        with anyone with the link; it stays yours to edit and the Library picks up changes. A Word, PowerPoint or PDF
        upload works too.
      </Typography>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
        <TextField
          size="small"
          fullWidth
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (e.target.value) setFile(null);
          }}
          placeholder="Paste a Google link"
          inputProps={{ "aria-label": "Google link" }}
        />
        <Typography variant="bodySmall" lightened>
          or
        </Typography>
        <Button size="small" variant="outlined" onClick={() => fileRef.current?.click()} sx={{ flexShrink: 0 }}>
          {file ? file.name : "Upload a file"}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".docx,.doc,.pdf,.pptx,.xlsx,.md,.txt,.png,.jpg,.jpeg"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0] || null;
            setFile(f);
            if (f) setUrl("");
            e.target.value = "";
          }}
        />
      </Stack>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <TextField
          size="small"
          fullWidth
          label="Title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Leave blank to use the document's own title"
          inputProps={{ maxLength: 200 }}
        />
        <TextField
          size="small"
          fullWidth
          label="A note for staff (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What it is, when you used it, anything to know"
          inputProps={{ maxLength: 400 }}
        />
      </Stack>
      {error ? <Alert severity="error">Could not share that: {error}</Alert> : null}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} justifyContent="space-between" alignItems={{ sm: "center" }}>
        <Typography variant="bodySmall" lightened>
          Staff review it, place it on the map, and it appears with your name as the author.
        </Typography>
        <Button type="submit" variant="contained" disabled={!canSend || busy}>
          {busy ? "Sharing…" : "Share it"}
        </Button>
      </Stack>
    </Stack>
  );
}

const STATUS = {
  pending: ["Waiting for staff review", "warning"],
  published: ["On the map", "success"],
  declined: ["Not added", "error"],
  retired: ["Retired", "default"],
};

function MyItemEditor({ item, subs, stages, onDone }) {
  const [title, setTitle] = useState(item.title);
  const [desc, setDesc] = useState(item.description || "");
  const [url, setUrl] = useState("");
  const [chosen, setChosen] = useState(item.placements.map((p) => p.key));
  const [st, setSt] = useState(item.stages || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await libraryApi.updateMyItem(item.id, { title, description: desc || null, url: url.trim() || undefined, subjobKeys: chosen, stages: st });
      onDone(true);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <Stack spacing={1.5} sx={{ py: 1 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <TextField size="small" fullWidth label="Title" value={title} onChange={(e) => setTitle(e.target.value)} inputProps={{ maxLength: 200 }} />
        <TextField size="small" fullWidth label="One-line description" value={desc} onChange={(e) => setDesc(e.target.value)} inputProps={{ maxLength: 600 }} />
      </Stack>
      {item.nativeKind === "google" ? (
        <TextField
          size="small"
          label="Point at a different Google file (optional)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Paste a new Google link to replace the current one"
        />
      ) : null}
      <Stack spacing={0.75}>
        <Typography variant="bodySmall" bold>
          Where it lives on the map (first pick is primary)
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
          {chosen.map((k) => (
            <Chip key={k} size="small" label={subs.find((s) => s.key === k)?.name || k} onDelete={() => setChosen(chosen.filter((x) => x !== k))} />
          ))}
          <Select
            size="small"
            value=""
            displayEmpty
            onChange={(e) => e.target.value && setChosen([...chosen, e.target.value])}
            renderValue={() => "Add to…"}
            sx={{ minWidth: 160 }}
          >
            {subs
              .filter((s) => !chosen.includes(s.key))
              .map((s) => (
                <MenuItem key={s.key} value={s.key} dense>
                  {s.jobName} › {s.name}
                </MenuItem>
              ))}
          </Select>
        </Stack>
      </Stack>
      <Stack spacing={0.75}>
        <Typography variant="bodySmall" bold>
          Stages
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {stages.map((s) => (
            <Chip
              key={s.key}
              size="small"
              label={s.name}
              color={st.includes(s.key) ? "primary" : "default"}
              variant={st.includes(s.key) ? "filled" : "outlined"}
              onClick={() => setSt(st.includes(s.key) ? st.filter((x) => x !== s.key) : [...st, s.key])}
            />
          ))}
        </Stack>
      </Stack>
      {error ? <Alert severity="error">Could not save: {error}</Alert> : null}
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button size="small" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button size="small" variant="contained" disabled={busy || !title.trim()} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </Stack>
    </Stack>
  );
}

/** Everything this person has shared, with its standing and the levers to edit, refresh or retire it. */
function MyMaterials({ types, reloadKey }) {
  const [rows, setRows] = useState(null);
  const [map, setMap] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState(null);
  const load = () => libraryApi.myItems().then((d) => setRows(d.items)).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [reloadKey]);
  useEffect(() => {
    libraryApi.map({ language: "all", regions: [], types: [] }).then(setMap).catch(() => {});
  }, []);
  const act = async (id, action) => {
    setError(null);
    try {
      await libraryApi.myItemAction(id, action);
      await load();
    } catch (e) {
      setError(e.message);
    }
  };
  if (!rows) return error ? <Alert severity="error">{error}</Alert> : <Skeleton variant="rounded" height={80} />;
  if (!rows.length) return null;
  const subs = (map?.jobs || []).flatMap((j) => j.subjobs.map((s) => ({ key: s.key, name: s.name, jobName: j.name })));
  const stages = map?.stages || [];
  const stageName = (k) => stages.find((s) => s.key === k)?.name || k;
  return (
    <Card>
      <Stack spacing={1.5}>
        <Stack spacing={0.5}>
          <Typography variant="bodyLarge" bold>
            Your materials
          </Typography>
          <Typography variant="bodySmall" lightened>
            What you have shared, where it sits on the map, and how it is doing. Google files are re-read nightly; press
            Refresh to pull an edit in now.
          </Typography>
        </Stack>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Material</TableCell>
                <TableCell>Where it lives</TableCell>
                <TableCell>Helpfulness</TableCell>
                <TableCell>Use</TableCell>
                <TableCell>Status</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => {
                const [label, color] = STATUS[r.status] || [r.status, "default"];
                const open = openId === r.id;
                return (
                  <Fragment key={r.id}>
                    <TableRow>
                      <TableCell>
                        {r.status === "published" ? (
                          <Link href={`/library/item/${r.id}`}>
                            <Typography variant="bodySmall" bold>
                              {r.title}
                            </Typography>
                          </Link>
                        ) : (
                          <Typography variant="bodySmall" bold>
                            {r.title}
                          </Typography>
                        )}
                        <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                          {r.contentType || r.nativeKind}
                          {r.materialTypeKey ? ` · ${types.find((t) => t.key === r.materialTypeKey)?.name || ""}` : ""} · shared{" "}
                          {fullDate(r.createdAt)}
                          {r.versions > 1 ? ` · ${r.versions} versions` : ""}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        {r.placements.length ? (
                          r.placements.map((p) => (
                            <Typography key={p.key} variant="bodySmall" sx={{ display: "block" }}>
                              {p.jobName} › {p.isPrimary ? <strong>{p.name}</strong> : p.name}
                            </Typography>
                          ))
                        ) : (
                          <Typography variant="bodySmall" lightened>
                            Not placed yet
                          </Typography>
                        )}
                        {r.stages?.length ? (
                          <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                            {r.stages.map(stageName).join(", ")}
                          </Typography>
                        ) : null}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        <RubricBar score={Math.max(1, Math.min(5, Math.round((r.score || 0) / 20)))} />
                        <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                          {r.votes.yes} helpful · {r.votes.no} not
                          {r.curation ? ` · ${r.curation === "essential" ? "Essential" : "Staff pick"}` : ""}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="bodySmall">{r.clicks} opens</Typography>
                      </TableCell>
                      <TableCell>
                        <Chip size="small" color={color} label={label} />
                        {r.declineNote ? (
                          <Typography variant="bodySmall" lightened sx={{ display: "block" }}>
                            {r.declineNote}
                          </Typography>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5}>
                          <Button size="small" onClick={() => setOpenId(open ? null : r.id)}>
                            {open ? "Close" : "Edit"}
                          </Button>
                          {r.nativeKind === "google" || r.nativeKind === "file" ? (
                            <Button size="small" onClick={() => act(r.id, "refresh")}>
                              Refresh
                            </Button>
                          ) : null}
                          {r.status === "retired" ? (
                            <Button size="small" onClick={() => act(r.id, "restore")}>
                              Restore
                            </Button>
                          ) : r.status === "published" ? (
                            <Button
                              size="small"
                              onClick={() => {
                                if (window.confirm("Retire this from the map? You can restore it later.")) act(r.id, "retire");
                              }}
                            >
                              Retire
                            </Button>
                          ) : null}
                        </Stack>
                      </TableCell>
                    </TableRow>
                    {open ? (
                      <TableRow>
                        <TableCell colSpan={6} sx={{ bgcolor: "action.hover" }}>
                          <MyItemEditor
                            item={r}
                            subs={subs}
                            stages={stages}
                            onDone={(saved) => {
                              setOpenId(null);
                              if (saved) load();
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        {error ? <Alert severity="error">That did not work: {error}</Alert> : null}
      </Stack>
    </Card>
  );
}

const Share = () => {
  const { ready } = useLibraryAccess();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [thanks, setThanks] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!ready) return;
    libraryApi.types().then(setData).catch((e) => setError(e.status === 404 ? NOT_RUNNING : e.message));
  }, [ready]);
  const done = () => {
    setOpen(null);
    setThanks(true);
    setReloadKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggle = (k) => setOpen(open === k ? null : k);
  return (
    <LibraryPage tab="share" crumbs={[{ label: "Share your materials" }]} search={false}>
      <Stack spacing={1}>
        <Typography variant="h3" bold>
          Share your materials
        </Typography>
        <Typography variant="bodyRegular" lightened>
          Two ways to add to what the network knows: make something new with the Library's help, or share something you
          already use so other teacher leaders can learn from it.
        </Typography>
      </Stack>
      {thanks ? <Alert severity="success">Thank you. Staff will review it. You can see its status below.</Alert> : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
        <Card variant="lightened">
          <Stack spacing={1}>
            <Typography variant="bodyLarge" bold>
              Create something custom
            </Typography>
            <Typography variant="bodySmall">
              Pick a kind of document, write or draft it with help, and get feedback against Wildflower's guidance before
              you use it.
            </Typography>
            <Link href="/library/materials">
              <Typography variant="bodySmall">Get feedback on a draft →</Typography>
            </Link>
          </Stack>
        </Card>
        <Card variant="lightened">
          <Stack spacing={1}>
            <Typography variant="bodyLarge" bold>
              Share what you have made
            </Typography>
            <Typography variant="bodySmall">
              Below are the kinds of materials the Library keeps for the network. If you have one you are proud of, or one
              that simply works, would you share it? A Google link is best; uploads work too.
            </Typography>
          </Stack>
        </Card>
      </Box>
      {ready && data ? <MyMaterials types={data.types} reloadKey={reloadKey} /> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={200} /> : null}
      {data
        ? groupTypes(data).map((g) => (
            <Stack key={g.job.key} spacing={1.5}>
              <Typography variant="h4" bold>
                {g.job.name}
              </Typography>
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, alignItems: "start" }}>
                {g.types.map((t) => (
                  <Card key={t.id} sx={{ gridColumn: open === t.key ? "1 / -1" : undefined }}>
                    <Stack direction="row" justifyContent="space-between" spacing={2} alignItems="flex-start">
                      <Stack spacing={0.5}>
                        <Typography variant="bodyRegular" bold>
                          {t.name}
                        </Typography>
                        {t.shortDescription ? (
                          <Typography variant="bodySmall" lightened>
                            {t.shortDescription}
                          </Typography>
                        ) : null}
                      </Stack>
                      <Button size="small" variant={open === t.key ? "text" : "contained"} onClick={() => toggle(t.key)} sx={{ flexShrink: 0 }}>
                        {open === t.key ? "Close" : "Share yours"}
                      </Button>
                    </Stack>
                    {open === t.key ? <ShareForm typeKey={t.key} typeName={t.name} onDone={done} /> : null}
                  </Card>
                ))}
              </Box>
            </Stack>
          ))
        : null}
      {data ? (
        <Card>
          <Stack direction="row" justifyContent="space-between" spacing={2} alignItems="flex-start">
            <Stack spacing={0.5}>
              <Typography variant="bodyRegular" bold>
                Something else
              </Typography>
              <Typography variant="bodySmall" lightened>
                A resource that does not fit the types above is welcome too.
              </Typography>
            </Stack>
            <Button size="small" variant={open === "__other" ? "text" : "contained"} onClick={() => toggle("__other")} sx={{ flexShrink: 0 }}>
              {open === "__other" ? "Close" : "Share a resource"}
            </Button>
          </Stack>
          {open === "__other" ? <ShareForm typeKey={null} typeName="resource" onDone={done} /> : null}
        </Card>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Share;
