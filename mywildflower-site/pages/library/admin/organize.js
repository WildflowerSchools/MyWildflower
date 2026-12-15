// Staff: the shape of the map (jobs and sub-jobs: rename, describe, reorder, move, merge, add, delete)
// and moving resources between sub-jobs (drag one onto a sub-job, or use its menu).
import { useCallback, useEffect, useState } from "react";
import {
  Stack,
  Alert,
  Skeleton,
  Button,
  Chip,
  TextField,
  MenuItem,
  Box,
  IconButton,
  Checkbox,
  FormControlLabel,
  Tabs,
  Tab,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
} from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link, Icon } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useAction, withoutSubjob } from "@components/library/StaffKit";
import { libraryApi } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const KEY_RE = /^[a-z][a-z0-9_]*$/;

function useMap(ready) {
  const [map, setMap] = useState(null);
  const [counts, setCounts] = useState({});
  const [error, setError] = useState(null);
  const reload = useCallback(
    () =>
      Promise.all([libraryApi.map({ language: "all", regions: [], types: [] }), staffApi.get("/subjob-counts")])
        .then(([m, c]) => {
          setMap(m);
          setCounts(c.counts || {});
        })
        .catch((e) => setError(e.message)),
    []
  );
  useEffect(() => {
    if (ready) reload();
  }, [ready, reload]);
  return { map, counts, error, reload };
}

/** The grip to drag a job or sub-job by. */
const Grip = ({ label, onDragStart, onDragEnd }) => (
  <Box
    draggable
    onDragStart={onDragStart}
    onDragEnd={onDragEnd}
    aria-label={label}
    title="Drag to move"
    sx={{ cursor: "grab", userSelect: "none", color: "text.secondary", px: 0.5, fontSize: 18, lineHeight: 1.4, "&:active": { cursor: "grabbing" } }}
  >
    ⠿
  </Box>
);

/** A list with `id` moved to just before `before` (or to the end when `before` is null). */
const placeBefore = (ids, id, before) => {
  const rest = ids.filter((x) => x !== id);
  const i = before ? rest.indexOf(before) : -1;
  return i < 0 ? [...rest, id] : [...rest.slice(0, i), id, ...rest.slice(i)];
};

function JobEditor({ job, onSave, onCancel }) {
  const [f, setF] = useState({ name: job.name, description: job.description || "", staffOnly: !!job.staffOnly, hidden: !!job.hidden });
  return (
    <Stack spacing={1} sx={{ flex: 1 }}>
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: "1fr 2fr" } }}>
        <TextField size="small" label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        <TextField size="small" label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Box>
      <Stack direction="row" flexWrap="wrap" useFlexGap alignItems="center">
        <FormControlLabel control={<Checkbox size="small" checked={f.staffOnly} onChange={(e) => setF({ ...f, staffOnly: e.target.checked })} />} label={<Typography variant="bodySmall">Foundation partner job (shown last, labeled)</Typography>} />
        <FormControlLabel control={<Checkbox size="small" checked={f.hidden} onChange={(e) => setF({ ...f, hidden: e.target.checked })} />} label={<Typography variant="bodySmall">Hidden from teacher leaders</Typography>} />
        <Button size="small" variant="contained" onClick={() => onSave(f)}>
          Save
        </Button>
        <Button size="small" onClick={onCancel}>
          Cancel
        </Button>
      </Stack>
    </Stack>
  );
}

function SubjobEditor({ sub, jobs, stages, onSave, onMerge, onCancel }) {
  const parent = jobs.find((j) => j.subjobs.some((s) => s.id === sub.id));
  const [f, setF] = useState({ name: sub.name, description: sub.description || "", jobId: parent.id, stages: sub.stages || [] });
  const [into, setInto] = useState("");
  return (
    <Stack spacing={1} sx={{ flex: 1 }}>
      <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: "1fr 2fr 1fr" } }}>
        <TextField size="small" label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        <TextField size="small" label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <TextField size="small" select label="In job" value={f.jobId} onChange={(e) => setF({ ...f, jobId: e.target.value })}>
          {jobs.map((j) => (
            <MenuItem key={j.id} value={j.id}>
              {j.name}
            </MenuItem>
          ))}
        </TextField>
      </Box>
      <Stack direction="row" flexWrap="wrap" useFlexGap>
        {stages.map((s) => (
          <FormControlLabel
            key={s.key}
            control={<Checkbox size="small" checked={f.stages.includes(s.key)} onChange={(e) => setF({ ...f, stages: e.target.checked ? [...f.stages, s.key] : f.stages.filter((x) => x !== s.key) })} />}
            label={<Typography variant="bodySmall">{s.name}</Typography>}
          />
        ))}
      </Stack>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
        <Button size="small" variant="contained" onClick={() => onSave(f)}>
          Save
        </Button>
        <Button size="small" onClick={onCancel}>
          Cancel
        </Button>
        <Box sx={{ flex: 1 }} />
        <TextField size="small" select label="Merge into…" value={into} onChange={(e) => setInto(e.target.value)} sx={{ minWidth: 220 }}>
          {jobs.flatMap((j) =>
            j.subjobs
              .filter((s) => s.id !== sub.id)
              .map((s) => (
                <MenuItem key={s.id} value={s.id} dense>
                  {j.name} › {s.name}
                </MenuItem>
              ))
          )}
        </TextField>
        <Button size="small" color="error" disabled={!into} onClick={() => onMerge(into)}>
          Merge and delete
        </Button>
      </Stack>
    </Stack>
  );
}

function Structure({ m, act }) {
  const { map, counts } = m;
  const [editing, setEditing] = useState(null);
  const [newJob, setNewJob] = useState({ key: "", name: "" });
  const [newSub, setNewSub] = useState(null);
  const jobs = map.jobs;
  // Drag and drop: a job onto another job puts it before that one; a sub-job onto another sub-job puts it
  // before that one (moving it to that job if it is in another); a sub-job onto a job's heading puts it last there.
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const start = (d) => (e) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", d.id);
    setDrag(d);
  };
  const end = () => {
    setDrag(null);
    setOver(null);
  };
  const allow = (target) => (e) => {
    if (!drag || drag.id === target.id) return;
    if (drag.kind === "job" && target.kind !== "job") return;
    e.preventDefault();
    if (over?.id !== target.id) setOver(target);
  };
  const dropOn = (target) => async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const d = drag;
    end();
    if (!d || d.id === target.id) return;
    if (d.kind === "job" && target.kind === "job") {
      act.call(() => staffApi.put("/reorder", { jobs: placeBefore(jobs.map((x) => x.id), d.id, target.id) }));
      return;
    }
    if (d.kind !== "subjob") return;
    const toJob = jobs.find((x) => x.id === target.jobId);
    if (!toJob) return;
    const before = target.kind === "subjob" ? target.id : null;
    const order = placeBefore(toJob.subjobs.map((x) => x.id), d.id, before);
    act.call(async () => {
      if (d.jobId !== toJob.id) await staffApi.patch(`/subjobs/${d.id}`, { jobId: toJob.id });
      await staffApi.put("/reorder", { subjobs: order });
    });
  };
  const hot = (id) => (over?.id === id ? { outline: 2, outlineColor: "primary.main", outlineStyle: "dashed", borderRadius: 1 } : {});
  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Drag a job or sub-job by its ⠿ grip to reorder it, or drop a sub-job on another job to move it there. Changes apply for everyone right away. Items keep their placements when you rename or move a sub-job. A sub-job that still holds items cannot be deleted; merge it into another instead.
      </Alert>
      {jobs.map((j) => (
        <Card key={j.id}>
          <Stack spacing={1} onDragOver={allow({ kind: "job", id: j.id, jobId: j.id })} onDrop={dropOn({ kind: "job", id: j.id, jobId: j.id })} sx={{ opacity: drag?.id === j.id ? 0.5 : 1, ...hot(j.id) }}>
            <Stack direction="row" spacing={1} alignItems="flex-start">
              <Grip label={`Move ${j.name}`} onDragStart={start({ kind: "job", id: j.id })} onDragEnd={end} />
              {editing?.kind === "job" && editing.id === j.id ? (
                <JobEditor
                  job={j}
                  onSave={(b) => {
                    setEditing(null);
                    act.call(() => staffApi.patch(`/jobs/${j.id}`, b));
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <>
                  <Stack sx={{ flex: 1 }} spacing={0.25}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="h4" bold>
                        {j.name}
                      </Typography>
                      {j.staffOnly ? <Chip size="small" label="staff only" /> : null}
                      {j.hidden ? <Chip size="small" color="warning" label="hidden" /> : null}
                    </Stack>
                    <Typography variant="bodySmall" lightened>
                      {j.description}
                    </Typography>
                  </Stack>
                  <Button size="small" onClick={() => setEditing({ kind: "job", id: j.id })}>
                    Edit
                  </Button>
                  <Button size="small" onClick={() => setNewSub({ jobId: j.id, key: `${j.key}.`, name: "" })}>
                    Add sub-job
                  </Button>
                  {j.subjobs.length === 0 ? (
                    <Button size="small" color="error" onClick={() => window.confirm(`Delete the job "${j.name}"?`) && act.call(() => staffApi.del(`/jobs/${j.id}`))}>
                      Delete
                    </Button>
                  ) : null}
                </>
              )}
            </Stack>
            <Stack spacing={0.5} sx={{ pl: 4 }}>
              {j.subjobs.map((s) => (
                <Stack
                  key={s.id}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  onDragOver={allow({ kind: "subjob", id: s.id, jobId: j.id })}
                  onDrop={dropOn({ kind: "subjob", id: s.id, jobId: j.id })}
                  sx={{ borderTop: 1, borderColor: "divider", pt: 0.5, opacity: drag?.id === s.id ? 0.5 : 1, ...hot(s.id) }}
                >
                  <Grip label={`Move ${s.name}`} onDragStart={start({ kind: "subjob", id: s.id, jobId: j.id })} onDragEnd={end} />
                  {editing?.kind === "subjob" && editing.id === s.id ? (
                    <SubjobEditor
                      sub={s}
                      jobs={jobs}
                      stages={map.stages}
                      onSave={(b) => {
                        setEditing(null);
                        act.call(() => staffApi.patch(`/subjobs/${s.id}`, b));
                      }}
                      onMerge={(into) => {
                        if (!window.confirm("Move every item into the chosen sub-job and delete this one?")) return;
                        setEditing(null);
                        act.call(() => staffApi.post(`/subjobs/${s.id}/merge-into/${into}`));
                      }}
                      onCancel={() => setEditing(null)}
                    />
                  ) : (
                    <>
                      <Box sx={{ flex: 1 }}>
                        <Link href={`/library/subjob/${encodeURIComponent(s.key)}`}>
                          <Typography variant="bodySmall">{s.name}</Typography>
                        </Link>
                        <Typography variant="bodySmall" lightened component="span">
                          {" "}
                          · {counts[s.id] ?? 0} items · {(s.stages || []).join(", ") || "no stages"}
                        </Typography>
                      </Box>
                      <Button size="small" onClick={() => setEditing({ kind: "subjob", id: s.id })}>
                        Edit
                      </Button>
                    </>
                  )}
                </Stack>
              ))}
              {newSub?.jobId === j.id ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <TextField size="small" label="Key (e.g. space.search)" value={newSub.key} onChange={(e) => setNewSub({ ...newSub, key: e.target.value })} />
                  <TextField size="small" label="Name" sx={{ flex: 1 }} value={newSub.name} onChange={(e) => setNewSub({ ...newSub, name: e.target.value })} />
                  <Button
                    size="small"
                    variant="contained"
                    disabled={!newSub.name.trim() || !newSub.key.trim()}
                    onClick={() => act.call(() => staffApi.post("/subjobs", newSub)).then((ok) => ok && setNewSub(null))}
                  >
                    Add
                  </Button>
                  <Button size="small" onClick={() => setNewSub(null)}>
                    Cancel
                  </Button>
                </Stack>
              ) : null}
            </Stack>
          </Stack>
        </Card>
      ))}
      <Card>
        <Stack spacing={1.5}>
          <Typography variant="h4" bold>
            Add a job
          </Typography>
          <Stack direction={{ xs: "column", md: "row" }} spacing={1}>
            <TextField size="small" label="Key (lowercase, no spaces)" value={newJob.key} error={!!newJob.key && !KEY_RE.test(newJob.key)} onChange={(e) => setNewJob({ ...newJob, key: e.target.value })} />
            <TextField size="small" label="Name" sx={{ flex: 1 }} value={newJob.name} onChange={(e) => setNewJob({ ...newJob, name: e.target.value })} />
            <Button
              variant="contained"
              disabled={!KEY_RE.test(newJob.key) || !newJob.name.trim()}
              onClick={() => act.call(() => staffApi.post("/jobs", newJob)).then((ok) => ok && setNewJob({ key: "", name: "" }))}
            >
              Add job
            </Button>
          </Stack>
        </Stack>
      </Card>
    </Stack>
  );
}

/** Resources in the chosen sub-job, each draggable onto another sub-job in the tree (or moved from its menu). */
function MoveResources({ m, act, ready }) {
  const { map, counts } = m;
  const [selected, setSelected] = useState("");
  const [copy, setCopy] = useState(false);
  const [over, setOver] = useState("");
  const [dragging, setDragging] = useState(null);
  const [rows, setRows] = useState(null);
  const [note, setNote] = useState("");
  const subs = map.jobs.flatMap((j) => j.subjobs.map((s) => ({ ...s, jobName: j.name })));
  const subName = (key) => subs.find((s) => s.key === key)?.name || key;
  const load = useCallback(() => {
    if (!selected) return Promise.resolve();
    setRows(null);
    return staffApi
      .get(`/items?q=&filter=&subjob=${encodeURIComponent(selected)}&page=0&size=200`)
      .then((r) => setRows(r.items))
      .catch((e) => act.setError(e.message));
  }, [selected]);
  useEffect(() => {
    if (ready) load();
  }, [ready, load]);
  const after = async (ok, message) => {
    if (!ok) return;
    setNote(message);
    await load();
  };
  const moveTo = (r, to) => {
    if (!to || to === selected) return;
    act.call(() => staffApi.post(`/items/${r.id}/move`, { from: selected, to, copy })).then((ok) => after(ok, `${copy ? "Copied" : "Moved"} "${r.title}" to ${subName(to)}.`));
  };
  const remove = (r) => {
    const others = r.placements.filter((p) => p.key !== selected);
    const where = others.length ? `It stays in ${others.map((p) => p.name).join(", ")}.` : "This is its only placement, so it will not appear anywhere on the map until it is placed again.";
    if (!window.confirm(`Remove "${r.title}" from ${subName(selected)}?\n\n${where}`)) return;
    act.call(() => staffApi.put(`/items/${r.id}/placements`, { placements: withoutSubjob(r.placements, selected) })).then((ok) => after(ok, `Removed "${r.title}" from ${subName(selected)}.`));
  };
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="bodySmall" lightened>
          Pick a sub-job, then drag a resource onto another sub-job in the list (or use its "Move to" menu).
        </Typography>
        <FormControlLabel control={<Checkbox size="small" checked={copy} onChange={(e) => setCopy(e.target.checked)} />} label={<Typography variant="bodySmall">Copy instead of moving (a resource can sit in several sub-jobs)</Typography>} />
      </Stack>
      {note ? (
        <Alert severity="success" onClose={() => setNote("")}>
          {note}
        </Alert>
      ) : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "300px minmax(0, 1fr)" }, alignItems: "start" }}>
        <Card size="small" sx={{ maxHeight: "75vh", overflow: "auto", p: 0 }}>
          <List dense disablePadding aria-label="Jobs and sub-jobs">
            {map.jobs.map((j) => (
              <li key={j.id}>
                <ul style={{ padding: 0 }}>
                  <ListSubheader sx={{ lineHeight: "32px" }}>
                    {j.name} ({j.subjobs.reduce((a, s) => a + (counts[s.id] ?? 0), 0)})
                  </ListSubheader>
                  {j.subjobs.map((s) => (
                    <ListItemButton
                      key={s.id}
                      selected={s.key === selected}
                      onClick={() => {
                        setSelected(s.key);
                        setNote("");
                      }}
                      onDragOver={(e) => {
                        if (dragging && s.key !== selected) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setOver(s.key);
                        }
                      }}
                      onDragLeave={() => setOver((k) => (k === s.key ? "" : k))}
                      onDrop={(e) => {
                        e.preventDefault();
                        setOver("");
                        const r = dragging;
                        setDragging(null);
                        if (r) moveTo(r, s.key);
                      }}
                      sx={{ pl: 3, outline: s.key === over ? "2px dashed" : "none", outlineColor: "primary.main" }}
                    >
                      <ListItemText primary={s.name} primaryTypographyProps={{ variant: "body2" }} />
                      <Typography variant="bodySmall" lightened>
                        {counts[s.id] ?? 0}
                      </Typography>
                    </ListItemButton>
                  ))}
                </ul>
              </li>
            ))}
          </List>
        </Card>
        <Stack spacing={1}>
          {!selected ? (
            <Typography variant="bodyRegular" lightened>
              Pick a sub-job. Its resources are listed here, ready to drag onto another sub-job.
            </Typography>
          ) : !rows ? (
            <Skeleton variant="rounded" height={200} />
          ) : !rows.length ? (
            <Typography variant="bodyRegular" lightened>
              Nothing in {subName(selected)} yet. Move resources here from another sub-job, or place them from Curation.
            </Typography>
          ) : (
            <>
              <Typography variant="bodySmall" lightened>
                {rows.length} in <b>{subName(selected)}</b>
                {rows.length === 200 ? " (first 200)" : ""}
              </Typography>
              {rows.map((r) => (
                <Stack
                  key={r.id}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  draggable
                  onDragStart={(e) => {
                    setDragging(r);
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData("text/plain", r.title);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver("");
                  }}
                  sx={{ p: 1, border: 1, borderColor: "divider", borderRadius: 1, cursor: "grab", opacity: dragging?.id === r.id ? 0.5 : 1, bgcolor: "background.paper" }}
                >
                  <Typography variant="bodySmall" lightened aria-hidden>
                    ⋮⋮
                  </Typography>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Link href={`/library/item/${r.id}`}>
                      <Typography variant="bodySmall">{r.title}</Typography>
                    </Link>{" "}
                    {r.hidden ? <Chip size="small" color="error" variant="outlined" label="hidden" /> : null}
                    {r.placements.length > 1 ? (
                      <Typography variant="bodySmall" lightened>
                        also in{" "}
                        {r.placements
                          .filter((p) => p.key !== selected)
                          .map((p) => p.name)
                          .join(", ")}
                      </Typography>
                    ) : null}
                  </Box>
                  <TextField size="small" select label={copy ? "Copy to" : "Move to"} value="" onChange={(e) => moveTo(r, e.target.value)} sx={{ minWidth: 140 }}>
                    {subs
                      .filter((s) => s.key !== selected)
                      .map((s) => (
                        <MenuItem key={s.key} value={s.key} dense>
                          {s.jobName} › {s.name}
                        </MenuItem>
                      ))}
                  </TextField>
                  <IconButton size="small" color="error" draggable={false} aria-label={`Remove ${r.title} from ${subName(selected)}`} onClick={() => remove(r)}>
                    <Icon type="close" size="small" />
                  </IconButton>
                </Stack>
              ))}
            </>
          )}
        </Stack>
      </Box>
    </Stack>
  );
}

const Organize = () => {
  const { ready } = useLibraryAccess();
  const m = useMap(ready);
  const a = useAction();
  const [view, setView] = useState("structure");
  // Every change reloads the map and the counts, so both views always agree.
  const act = {
    setError: a.setError,
    call: (fn) =>
      a.run(async () => {
        await fn();
        await m.reload();
        return true;
      }),
  };
  return (
    <StaffPage section="organize" title="Organize the map">
      <Tabs value={view} onChange={(_, v) => setView(v)} sx={{ "& .MuiTab-root": { textTransform: "none" } }}>
        <Tab value="structure" label="Jobs and sub-jobs" />
        <Tab value="resources" label="Move resources" />
      </Tabs>
      {a.error || m.error ? <Alert severity="error">{a.error || m.error}</Alert> : null}
      {!m.map ? <Skeleton variant="rounded" height={300} /> : view === "structure" ? <Structure m={m} act={act} /> : <MoveResources m={m} act={act} ready={ready} />}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default Organize;
