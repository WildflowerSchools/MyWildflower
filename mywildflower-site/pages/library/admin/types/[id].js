// Staff: one material type. Edit its guide, objectives and reviewer notes (each save is a new version),
// link Library resources to it, test the prompt on a sample draft, and see or restore old versions.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Alert, Skeleton, Button, TextField, MenuItem, Box, Tabs, Tab, Checkbox, FormControlLabel, Table, TableHead, TableBody, TableRow, TableCell } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import StaffPage from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet, useAction, ItemListBuilder, ReviewView } from "@components/library/StaffKit";
import { RubricEditor, useTypeJobs } from "@components/library/TypeEditor";
import Markdown from "@components/library/Markdown";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const MODELS = ["gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

function EditTab({ f, setF, original, jobs, onSaved }) {
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const dirty = JSON.stringify(f) !== JSON.stringify(original);
  const save = () =>
    act.run(async () => {
      await staffApi.patch(`/types/${f.id}`, {
        name: f.name,
        shortDescription: f.shortDescription,
        jobKey: f.jobKey,
        guideMd: f.guideMd,
        rubric: f.rubric.filter((r) => r.criterion),
        reviewerNotes: f.reviewerNotes,
        model: f.model,
        reasoningEffort: f.reasoningEffort,
        active: f.active,
        note,
      });
      setNote("");
      await onSaved();
      setSaved(true);
    });
  return (
    <Stack spacing={2}>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" } }}>
        <TextField size="small" label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextField size="small" label="Short description" value={f.shortDescription || ""} onChange={(e) => setF({ ...f, shortDescription: e.target.value })} />
        <TextField size="small" select label="Job" value={f.jobKey || ""} onChange={(e) => setF({ ...f, jobKey: e.target.value || null })}>
          <MenuItem value="">None</MenuItem>
          {jobs.map((j) => (
            <MenuItem key={j.key} value={j.key}>
              {j.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField size="small" select label="Model" value={f.model || ""} onChange={(e) => setF({ ...f, model: e.target.value || null })}>
          <MenuItem value="">Use the site default</MenuItem>
          {MODELS.map((m) => (
            <MenuItem key={m} value={m}>
              {m}
            </MenuItem>
          ))}
        </TextField>
        <TextField size="small" select label="Reasoning effort" value={f.reasoningEffort || ""} onChange={(e) => setF({ ...f, reasoningEffort: e.target.value || null })}>
          <MenuItem value="">Use the site default</MenuItem>
          {["low", "medium", "high"].map((m) => (
            <MenuItem key={m} value={m}>
              {m}
            </MenuItem>
          ))}
        </TextField>
      </Box>
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" } }}>
        <TextField label="What good looks like (Markdown; shown to teacher leaders and sent to the reviewer)" multiline minRows={20} value={f.guideMd} onChange={(e) => setF({ ...f, guideMd: e.target.value })} />
        <Card variant="lightened" sx={{ maxHeight: 560, overflow: "auto" }}>
          <Typography variant="bodySmall" lightened>
            Preview
          </Typography>
          <Markdown text={f.guideMd} />
        </Card>
      </Box>
      <RubricEditor rubric={f.rubric} onChange={(rubric) => setF({ ...f, rubric })} />
      <TextField label="Reviewer notes (sent to the model only: how to judge this type)" multiline minRows={3} value={f.reviewerNotes || ""} onChange={(e) => setF({ ...f, reviewerNotes: e.target.value })} />
      <TextField size="small" label="Change note (saved with the new version)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Tightened the tuition section after the September gathering" />
      {act.error ? <Alert severity="error">{act.error}</Alert> : saved && !dirty ? <Alert severity="success">Saved.</Alert> : null}
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button variant="outlined" disabled={!dirty} onClick={() => setF(original)}>
          Discard changes
        </Button>
        <Button variant="contained" disabled={!dirty || act.busy} onClick={save}>
          Save{dirty ? " as new version" : ""}
        </Button>
      </Stack>
    </Stack>
  );
}

function ResourcesTab({ typeId, current, onSaved }) {
  const [list, setList] = useState(current.map((r) => ({ id: r.id, title: r.title })));
  const [saved, setSaved] = useState(false);
  const act = useAction();
  return (
    <Card>
      <Stack spacing={1.5}>
        <Typography variant="bodySmall" lightened>
          These resources are shown with the guide and offered to the reviewer as places to point the writer.
        </Typography>
        <ItemListBuilder title="Linked resources, in order" ids={list} setIds={(v) => (setSaved(false), setList(v))} max={20} />
        {act.error ? <Alert severity="error">{act.error}</Alert> : saved ? <Alert severity="success">Saved.</Alert> : null}
        <Button
          variant="contained"
          sx={{ alignSelf: "flex-end" }}
          disabled={act.busy}
          onClick={() =>
            act.run(async () => {
              await staffApi.put(`/types/${typeId}/resources`, { itemIds: list.map((l) => l.id) });
              await onSaved();
              setSaved(true);
            })
          }
        >
          Save resources
        </Button>
      </Stack>
    </Card>
  );
}

function TestTab({ type }) {
  const [draft, setDraft] = useState("");
  const [useEdits, setUseEdits] = useState(true);
  const act = useAction();
  const [result, setResult] = useState(null);
  const test = () =>
    act.run(async () => {
      setResult(null);
      const r = await staffApi.post(`/types/${type.id}/test`, {
        draft,
        ...(useEdits ? { guideMd: type.guideMd, rubric: type.rubric.filter((x) => x.criterion), reviewerNotes: type.reviewerNotes } : {}),
        ...(type.model ? { model: type.model } : {}),
        ...(type.reasoningEffort ? { effort: type.reasoningEffort } : {}),
      });
      setResult(r);
    });
  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Runs the full review exactly as a teacher leader would get it, using the guide and objectives in the editor (unsaved edits too, when the box is ticked). Test runs show in the draft log as tests and count toward spend but not toward anyone's limit.
      </Alert>
      <TextField label="Sample draft" multiline minRows={10} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Paste a sample draft of this type" />
      <Stack direction="row" spacing={2} alignItems="center">
        <FormControlLabel control={<Checkbox checked={useEdits} onChange={(e) => setUseEdits(e.target.checked)} />} label="Use the unsaved edits in the editor" />
        <Button variant="contained" disabled={draft.length < 40 || act.busy} onClick={test}>
          {act.busy ? "Reviewing (about a minute)…" : "Run the review"}
        </Button>
      </Stack>
      {act.error ? <Alert severity="error">{act.error}</Alert> : null}
      {result ? (
        <Card>
          <Stack spacing={1.5}>
            <Typography variant="bodySmall" lightened>
              {result.model} / {result.effort} · {result.seconds.toFixed(0)}s · {result.usage.total_tokens.toLocaleString()} tokens · ${result.costUsd.toFixed(3)} · system prompt {result.systemPromptChars.toLocaleString()} characters
            </Typography>
            <ReviewView r={result.review} />
          </Stack>
        </Card>
      ) : null}
    </Stack>
  );
}

function HistoryTab({ ready, typeId, versions, current, onRestored }) {
  const [open, setOpen] = useState(null);
  const v = useStaffGet(ready && open !== null, open !== null ? `/types/${typeId}/versions/${open}` : null);
  const act = useAction();
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" } }}>
      <Stack spacing={1}>
        {act.error ? <Alert severity="error">{act.error}</Alert> : null}
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Version</TableCell>
              <TableCell>Note</TableCell>
              <TableCell>By</TableCell>
              <TableCell>When</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {versions.map((x) => (
              <TableRow key={x.version} selected={open === x.version}>
                <TableCell>
                  v{x.version}
                  {x.version === current ? " (current)" : ""}
                </TableCell>
                <TableCell>
                  <Typography variant="bodySmall">{x.note}</Typography>
                </TableCell>
                <TableCell>
                  <Typography variant="bodySmall">{x.createdBy}</Typography>
                </TableCell>
                <TableCell>
                  <Typography variant="bodySmall">{fullDate(x.createdAt)}</Typography>
                </TableCell>
                <TableCell>
                  <Stack direction="row">
                    <Button size="small" onClick={() => setOpen(x.version)}>
                      View
                    </Button>
                    {x.version !== current ? (
                      <Button
                        size="small"
                        disabled={act.busy}
                        onClick={() =>
                          window.confirm(`Restore version ${x.version} as a new version?`) &&
                          act.run(async () => {
                            await staffApi.post(`/types/${typeId}/restore/${x.version}`);
                            setOpen(null);
                            await onRestored();
                          })
                        }
                      >
                        Restore
                      </Button>
                    ) : null}
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Stack>
      <Card variant="lightened" sx={{ maxHeight: 640, overflow: "auto" }}>
        {open === null ? (
          <Typography variant="bodySmall" lightened>
            Pick a version to view it.
          </Typography>
        ) : !v.data ? (
          <Skeleton variant="rounded" height={200} />
        ) : (
          <Stack spacing={1.5}>
            <Typography variant="bodySmall" bold>
              Version {open}: {v.data.name}
            </Typography>
            <Markdown text={v.data.guideMd} />
            <Typography variant="bodyRegular" bold>
              Objectives
            </Typography>
            <Stack component="ul" sx={{ m: 0, pl: 2.5 }}>
              {v.data.rubric.map((r) => (
                <li key={r.criterion}>
                  <Typography variant="bodySmall">
                    <b>{r.criterion}.</b> {r.description}
                  </Typography>
                </li>
              ))}
            </Stack>
            <Typography variant="bodyRegular" bold>
              Reviewer notes
            </Typography>
            <Typography variant="bodySmall" lightened>
              {v.data.reviewerNotes}
            </Typography>
          </Stack>
        )}
      </Card>
    </Box>
  );
}

const TypePage = () => {
  const { ready } = useLibraryAccess();
  const { id } = useRouter().query;
  const q = useStaffGet(ready && !!id, id ? `/types/${id}` : null);
  const jobs = useTypeJobs(ready);
  const [f, setF] = useState(null);
  const [tab, setTab] = useState("edit");
  useEffect(() => {
    if (q.data) setF(q.data.type);
  }, [q.data]);
  const d = q.data;
  return (
    <StaffPage section="types" crumbs={[{ label: "Material types", href: "/library/admin/types" }, ...(d ? [{ label: d.type.name }] : [])]}>
      {q.error ? <Alert severity="error">{q.error}</Alert> : null}
      {!f && !q.error ? <Skeleton variant="rounded" height={320} /> : null}
      {f && d ? (
        <>
          <Stack spacing={0.5}>
            <Typography variant="h3" bold>
              {d.type.name}
            </Typography>
            <Typography variant="bodySmall" lightened>
              Version {d.type.version} · <Link href={`/library/materials/${d.type.key}`}>see it as a teacher leader does</Link>
            </Typography>
          </Stack>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" sx={{ "& .MuiTab-root": { textTransform: "none" } }}>
            <Tab value="edit" label="Guide and prompt" />
            <Tab value="resources" label={`Linked resources (${d.resources.length})`} />
            <Tab value="test" label="Test the prompt" />
            <Tab value="history" label={`Version history (${d.versions.length})`} />
          </Tabs>
          {tab === "edit" ? <EditTab f={f} setF={setF} original={d.type} jobs={jobs} onSaved={q.reload} /> : null}
          {tab === "resources" ? <ResourcesTab typeId={f.id} current={d.resources} onSaved={q.reload} /> : null}
          {tab === "test" ? <TestTab type={f} /> : null}
          {tab === "history" ? <HistoryTab ready={ready} typeId={f.id} versions={d.versions} current={f.version} onRestored={q.reload} /> : null}
        </>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default TypePage;
